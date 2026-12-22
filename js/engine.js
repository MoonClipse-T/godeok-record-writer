/* 출결 대조 · 활동 문장 배정 · 자동 점검 */
(function(){
'use strict';
const { S, rng, termOf, fmtDate, periodLabel, neisBytes, endsNominal } = SGB;

/* 학급에서 쓰는 활동 목록 (학기·학년 필터). term 0 = 1·2학기 모두 */
function activitiesFor(group, term){ return pickActs(S.d.activities, group, term); }
function pickActs(list, group, term){
  const g = +S.d.settings.grade;
  const areas = group === 'career' ? ['진로'] : ['자율', '자치'];
  return list
    .filter(a => areas.includes(a.area) && (!+term || termOf(a.date) === +term) && (!a.grades || !a.grades.length || a.grades.includes(g)))
    .sort((a, b) => a.date.localeCompare(b.date) || ((a.periods[0]||0) - (b.periods[0]||0)));
}

/* 이 학생이 그 활동 시간에 없었는지 판정
   반환: null(참석) | {state:'out'|'check', why, recs} */
function absenceFor(student, act){
  if(act.noDate || act.only) return null;      // 날짜 없는 임원 활동·참가자 명단이 있는 활동은 출결과 견주지 않아요
  const recs = S.d.attendance.records.filter(r => r.date === act.date && sameStudent(r, student));
  if(!recs.length) return null;
  const actP = (act.periods||[]).map(String);
  const hits = [], unclear = [];
  for(const r of recs){
    const ps = r.periods.map(String);
    if(!ps.length){
      if(/결석/.test(r.type)) hits.push(r); else unclear.push(r);
      continue;
    }
    if(!actP.length){ unclear.push(r); continue; }
    if(ps.some(p => actP.includes(p))) hits.push(r);
  }
  const desc = r => `${fmtDate(r.date, 'short')} ${r.type}${r.periods.length ? ' (' + compactPeriods(r.periods) + ')' : ''}`;
  if(hits.length) return { state:'out', why: hits.map(desc).join(', '), recs: hits };
  if(unclear.length) return { state:'check', why: unclear.map(desc).join(', ') + (actP.length ? ' — 결시교시 정보 없음' : ' — 활동 교시 미정'), recs: unclear };
  return null;
}
/* 참가자·임원 명단이 있는 활동: 이 학생이 명단에 있는지 */
function isTarget(s, act){
  if(!act.only) return true;
  const g = +S.d.settings.grade, c = +S.d.settings.cls;
  return act.only.some(p => +p.g === g && +p.c === c && (p.name && s.name ? p.name === s.name && (!p.n || p.n === s.num || S.d.students.filter(x => x.name === s.name).length === 1) : p.n === s.num));
}
function sameStudent(r, s){ return r.num ? (r.num === s.num && (!r.name || !s.name || r.name === s.name)) : r.name === s.name; }
function compactPeriods(ps){
  const L = ps.map(periodLabel);
  if(L.length <= 3) return L.join('·');
  return `${L[0]}~${L[L.length-1]}`;
}

/* 출결 파일이 들어온 달 */
function coveredMonths(){
  const set = new Set();
  for(const f of S.d.attendance.files) for(const m of (f.months||[])) set.add(m);
  for(const r of S.d.attendance.records) set.add(r.date.slice(0, 7));
  return set;
}
function todayISO(){ const t = new Date(); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

/* 출결 명단에는 있으나 명렬표에 없는 학생 (전출 등) */
function strayRecords(){
  const st = S.d.students;
  return S.d.attendance.records.filter(r => !st.some(s => sameStudent(r, s)));
}

/* 학생 한 명에게 넣을 예시문 수 (한 학기 전체 활동 통틀어서)
   학생별로 정한 값(s.per) → 없으면 그 학기의 반 기본값(pickN.jayul2) → 두 학기 공통 기본값(pickN.jayul) → 없으면 2 */
function pickNFor(s, group, term){
  const v = s && s.per && s.per[group];
  return v === 0 || v ? +v : defaultPickN(group, term);
}
function defaultPickN(group, term){
  const m = S.d.settings.pickN || {}, own = +term ? m[group + term] : undefined, n = own === 0 || own ? own : m[group];
  return n === 0 || n ? +n : 2;
}
/* 반 기본값 정하기. 학기를 주면 그 학기만 바뀌고, 다른 학기의 배정은 그대로예요 */
function setPickN(group, term, v){
  const m = S.d.settings.pickN = Object.assign({}, S.d.settings.pickN);
  if(+term){ if(+term === 1) freeze(group, 2); m[group + term] = v; }
  else{ m[group] = v; delete m[group + 1]; delete m[group + 2]; }
}

/* ── 배정 실행: 두 단계로 나눠서, 손으로 고친 것이 다른 칸·다른 학생을 흔들지 않게 해요
   [바탕] baseline: 학생마다 그 학기 활동 전체에서 N개를 골고루 골라요. 손으로 정한 것은 보지 않아요.
   - 그 시간에 없었던 활동(출결)은 고르지 않아요.
   - 참가자·임원 명단이 있는 활동은 명단에 있는 학생에게만, 정한 개수와 별도로 늘 넣어요.
   - 이름이 같은 활동(성교육 3월·5월)은 한 학생에게 되도록 한 번만. 다른 학기에 넣은 활동·예시문은 되도록 다시 고르지 않아요(priorOf).
   - 덜 쓰인 활동·덜 쓰인 예시문부터 고르고, 앞 학생과 같은 조합은 되도록 피해요.
   - ①에서 지운 활동·예시문도 자리를 지켜요(gone). 그래야 하나 지웠다고 모두의 배정이 다시 섞이지 않아요.
   [손질] assign: 바탕에서 뺀 칸(out)·지운 예시문은 빼기만 하고 다른 활동으로 채우지 않아요. 넣은 칸(in)은 더하고, 학생별 개수(counts)에 맞춰 줄이거나 늘려요. */
const twin = (a, b) => a.id !== b.id && SGB_IO.similar(a.name, b.name) >= 0.9;
const seedOf = (group, term) => { const m = S.d.settings.seeds || {}; return +(m[group + term] || S.d.settings.seed) || 1; };
/* 지운 것을 원래 자리에 되돌려 놓은 목록 (나중에 지운 것부터) */
const revive = (list, gone, get) => { const out = list.slice(); for(const g of (gone || []).slice().reverse()) out.splice(Math.min(g.at, out.length), 0, get(g)); return out; };
/* 되도록 겹치지 않게 할 다른 학기의 내용: 학생 번호 → { acts, texts }
   [2학기만 무작위 배정]을 누르면 그때 1학기에 실제로 들어 있던 내용(직접 고른 것 포함)을 적어 두고 그것을 피해요.
   누른 적이 없으면 2학기는 1학기의 자동 배정을 피해요. 적어 두기 때문에, 나중에 1학기 칸을 고쳐도 2학기가 저절로 바뀌지 않아요 */
function priorOf(group, term){
  const none = { acts: [], texts: [] }, snap = (S.d.prior || {})[group + term];
  if(snap) return num => snap[num] || none;
  if(+term !== 2) return () => none;
  const first = baseline(group, 1);
  return num => { const r = first.get(num); return r ? { acts: r.chosen, texts: r.parts } : none; };
}
const notePrior = (group, term, get) => { const m = {}; for(const s of S.d.students){ const p = get(s.num); m[s.num] = { acts: p.acts.map(a => ({ id: a.id, name: a.name })), texts: p.texts.slice() }; } (S.d.prior = S.d.prior || {})[group + term] = m; };
/* 1학기를 바꿔도 2학기가 흔들리지 않게, 지금 피하고 있는 내용을 적어 두기 */
function freeze(group, term){ if(!(S.d.prior || {})[group + term]) notePrior(group, term, priorOf(group, term)); }
/* 날짜를 고친 활동은 바탕에서는 고치기 전 날짜(was)로 자리를 지켜요. 그래야 날짜 하나 고쳤다고 모두의 배정이 다시 섞이지 않아요.
   출결은 손질(assign) 단계에서 고친 날짜로 견줘요. late = 학기를 옮겨 온 활동이라 바탕에는 아직 없음 */
const seat = a => a.was ? Object.assign({}, a, { date: a.was }) : a;
function baseline(group, term){
  const d = S.d;
  const students = d.students.slice().sort((a, b) => a.num - b.num);
  const acts = pickActs(revive(d.activities, d.goneActs, g => g.act).filter(a => !a.late).map(seat), group, term)
    .map(a => a.gone && a.gone.length ? Object.assign({}, a, { sentences: revive(a.sentences, a.gone, g => g) }) : a)
    .filter(a => a.sentences.length && (!a.only || students.some(s => isTarget(s, a))));
  const before = priorOf(group, term);
  const rand = rng(seedOf(group, term) * 7919 + (group === 'career' ? 13 : 0) + +term);
  const usage = {}, actUse = {};
  acts.forEach(a => { usage[a.id] = {}; actUse[a.id] = 0; a.sentences.forEach(x => usage[a.id][x.id] = 0); });
  const seen = new Set(), texts = new Set();
  const comboKey = list => list.map(a => a.id).sort().join('|');
  const pickSentence = (a, avoid) => {
    const fresh = a.sentences.filter(x => !avoid.has(x.text)), pool = fresh.length ? fresh : a.sentences;
    const min = Math.min(...pool.map(x => usage[a.id][x.id]));
    const cand = pool.filter(x => usage[a.id][x.id] === min);
    const x = cand[Math.floor(rand() * cand.length)];
    usage[a.id][x.id]++;
    return x;
  };
  const rows = new Map();
  for(const s of students){
    const free = [], must = [], prior = before(s.num).acts;
    const avoid = new Set(before(s.num).texts);
    for(const a of acts) if(autoState(group, s, a).state === 'in') (a.only ? must : free).push(a);
    const need = Math.max(0, pickNFor(s, group, term));
    // 덜 쓰인 활동부터, 같으면 무작위
    const order = free.map(a => ({ a, u: actUse[a.id] + rand() * 0.9 })).sort((x, y) => x.u - y.u).map(x => x.a);
    let pick = [];
    const again = a => prior.some(b => twin(a, b));
    for(const a of order) if(pick.length < need && !again(a) && !pick.some(b => twin(a, b))) pick.push(a);
    for(const a of order) if(pick.length < need && !pick.includes(a) && !pick.some(b => twin(a, b))) pick.push(a);   // 남은 활동이 모자랄 때만 다른 학기와 같은 활동
    for(const a of order) if(pick.length < need && !pick.includes(a)) pick.push(a);
    if(pick.length && seen.has(comboKey(pick))){
      const keep = pick.slice(0, -1);
      for(const a of order){
        if(pick.includes(a) || again(a) || keep.some(b => twin(a, b))) continue;
        const alt = keep.concat(a);
        if(!seen.has(comboKey(alt))){ pick = alt; break; }
      }
    }
    if(pick.length) seen.add(comboKey(pick));
    const chosen = acts.filter(a => must.includes(a) || pick.includes(a)), sent = new Map(), parts = [];
    for(const a of chosen){                       // 날짜 순서대로 넣어요
      const x = pickSentence(a, avoid);
      sent.set(a.id, x); avoid.add(x.text); actUse[a.id]++; parts.push(x.text);
    }
    // 앞 학생과 문장이 통째로 같아지면 예시문 하나를 덜 쓰인 다른 것으로 바꿔요
    if(parts.length && texts.has(parts.join(' '))){
      const alts = chosen.flatMap((a, i) => a.sentences.filter(x => !avoid.has(x.text)).map(x => ({ a, i, x })))
        .filter(o => !texts.has(parts.map((t, k) => k === o.i ? o.x.text : t).join(' ')))
        .sort((p, q) => usage[p.a.id][p.x.id] - usage[q.a.id][q.x.id]);
      if(alts.length){
        const { a, i, x } = alts[0];
        usage[a.id][sent.get(a.id).id]--; usage[a.id][x.id]++;
        sent.set(a.id, x); parts[i] = x.text;
      }
    }
    texts.add(parts.join(' '));
    rows.set(s.num, { chosen, pick, order, sent, parts });
  }
  return rows;
}
/* 손대지 않았을 때 이 칸의 상태 */
function autoState(group, s, a){
  if(!isTarget(s, a)) return { state: 'off', why: '참가자(임원) 명단에 없어요' };
  if(a.only && a.role && /학급\s*(정|부)?회장/.test(ownText(group, s))) return { state: 'off', why: '개인 문장에 임원 문구가 이미 있어요' };
  const abs = absenceFor(s, a);
  return abs ? { state: abs.state, why: abs.why } : { state: 'in', why: '' };
}
/* 학생마다 다른 예시문을 고르되, 다른 예시문을 지워도 바뀌지 않는 순서값 */
const mix = (num, seed, id) => { let v = 2166136261; for(const c of `${num}/${seed}/${id}/${num * 31}`) v = Math.imul(v ^ c.charCodeAt(0), 16777619); v ^= v >>> 15; v = Math.imul(v, 2246822519); return (v ^ v >>> 13) >>> 0; };
const countOf = (num, group, term) => { const v = ((S.d.counts || {})[num] || {})[group + term]; return v === 0 || v ? +v : null; };

/* 반환: { acts, rows:[{student, cells:{actId:{state, auto, why, manual, picks:[sent], chosen}}, items:[{act, term, text}], n:{학기:개수}, text, bytes, want, short, gap}], months } */
function assign(group, term){
  if(!+term) return assignYear(group);
  term = +term;
  const d = S.d, ovOf = num => d.overrides[num] || {};
  const students = d.students.slice().sort((a, b) => a.num - b.num);
  const acts = activitiesFor(group, term).filter(a => a.sentences.length && (!a.only || students.some(s => ovOf(s.num)[a.id] === 'in' || isTarget(s, a))));
  const byId = new Map(acts.map(a => [a.id, a]));
  const base = baseline(group, term), before = priorOf(group, term), seed = seedOf(group, term);
  const rows = students.map(s => {
    const row = { student: s, cells: {}, parts: [], items: [] }, B = base.get(s.num), ov = ovOf(s.num);
    for(const a of acts){
      const { state: auto, why } = autoState(group, s, a), o = ov[a.id], manual = o === 'in' || o === 'out';
      row.cells[a.id] = { state: manual ? o : auto, auto, why, manual, picks: [], chosen: false };
    }
    const alive = a => { const x = byId.get(a.id); return x && (!x.was || a.only || row.cells[x.id].state === 'in' || ov[x.id]) && x.sentences.some(y => y.id === B.sent.get(a.id).id) ? x : null; };
    const free = a => a && !ov[a.id];
    const more = acts.filter(a => !a.only && ov[a.id] === 'more'), pins = acts.filter(a => !a.only && ov[a.id] === 'in').concat(more);   // more = [+]로 늘린 자리
    const kept = B.pick.map(alive).filter(free);
    const gone = B.pick.filter(a => !alive(a) && !ov[a.id]).length;   // ①에서 지워서 비게 된 자리
    const set = countOf(s.num, group, term), want = pickNFor(s, group, term), touched = acts.some(a => !a.only && ov[a.id]);
    const target = set !== null ? set : Math.max(0, (touched ? want : Math.min(want, B.pick.length)) - gone);
    const need = Math.max(0, target - pins.length);
    const auto = kept.slice(0, need);
    row.ext = [];
    if(auto.length < need){                       // 개수를 늘렸을 때: 아직 안 넣은 활동에서 이어서
      const rest = acts.filter(a => !a.only && row.cells[a.id].state === 'in' && (free(a) || ov[a.id] === 'cut') && !auto.includes(a));
      const rank = a => { const i = B.order.findIndex(x => x.id === a.id); return (i < 0 ? 999 : i) + (B.pick.some(x => x.id === a.id) ? 500 : 0) + (ov[a.id] === 'cut' ? 2000 : 0); };
      rest.sort((x, y) => rank(x) - rank(y));
      const prior = before(s.num).acts, clash = a => pins.concat(auto).some(b => twin(a, b));
      for(const ok of [a => !clash(a) && !prior.some(b => twin(a, b)), a => !clash(a), () => true])
        for(const a of rest) if(auto.length < need && !auto.includes(a) && ok(a)){ auto.push(a); row.ext.push(a); }
    }
    const must = acts.filter(a => a.only && (ov[a.id] === 'in' || !ov[a.id] && B.sent.has(a.id) && alive(a)));
    const chosen = new Set(must.concat(pins, auto));
    const avoid = new Set(before(s.num).texts.concat(B.parts)), fix = (d.fixed || {})[s.num] || {};
    for(const a of acts){                         // 날짜 순서대로 넣어요
      if(!chosen.has(a)) continue;
      let x = fix[a.id] && a.sentences.find(y => y.id === fix[a.id]) || B.sent.has(a.id) && a.sentences.find(y => y.id === B.sent.get(a.id).id);
      if(!x){ const fresh = a.sentences.filter(y => !avoid.has(y.text)), pool = fresh.length ? fresh : a.sentences; x = pool.reduce((p, q) => mix(s.num, seed, q.id) > mix(s.num, seed, p.id) ? q : p); avoid.add(x.text); }
      const cell = row.cells[a.id];
      cell.chosen = true; cell.picks = [x];
      row.items.push({ act: a, term, text: x.text });
    }
    // 순서를 바꾼 학생: 정한 차례대로, 그 뒤에 새로 넣은 활동은 맨 끝에
    const ord = ((d.order || {})[s.num] || {})[group + term];
    if(ord){
      const byDate = row.items.slice(), at = x => { const i = ord.indexOf(x.act.id); return i < 0 ? 999 : i; };
      row.items.sort((x, y) => at(x) - at(y) || byDate.indexOf(x) - byDate.indexOf(y));
      row.moved = row.items.some((x, i) => x !== byDate[i]);
    }
    row.parts = row.items.map(x => x.text);
    row.want = target; row.short = set === null ? Math.max(0, want - gone - pins.length - auto.length) : need - auto.length;
    row.n = { [term]: pins.length + auto.length };
    row.gap = set === null ? gone : 0;
    row.manual = set !== null && set !== want || acts.some(a => ov[a.id]);
    return row;
  });
  for(const row of rows){
    // 문장 끝마다 온점, 다음 문장 앞에 한 칸
    row.common = SGB.joinSentences(row.parts);
    const own = ownText(group, row.student);
    row.own = own;
    const order = d.settings.ownFirst === false ? [row.common, own] : [own, row.common];
    row.text = SGB.joinSentences(order);
    row.bytes = neisBytes(row.text);
    row.checks = Object.values(row.cells).filter(c => c.state === 'check').length;
  }
  // 출결 파일 확인
  const covered = coveredMonths(), today = todayISO();
  const needMonths = Array.from(new Set(acts.filter(a => !a.noDate && !a.only).map(a => a.date.slice(0, 7)))).sort();
  const months = needMonths.map(m => {
    const future = acts.filter(a => a.date.startsWith(m)).every(a => a.date > today);
    return { m, have: covered.has(m), future };
  });
  return { acts, rows, months };
}
/* 1·2학기 통합: 학기마다 배정한 결과를 학생별로 이어 붙여요 (특기사항은 학년 단위로 500자)
   row.commons = { 1: 1학기 예시문, 2: 2학기 예시문 } */
function assignYear(group){
  const A = assign(group, 1), B = assign(group, 2);
  const rows = A.rows.map((a, i) => {
    const b = B.rows[i], own = a.own, common = SGB.joinSentences([a.common, b.common]);
    const text = SGB.joinSentences(S.d.settings.ownFirst === false ? [common, own] : [own, common]);
    return { student: a.student, cells: Object.assign({}, a.cells, b.cells), parts: a.parts.concat(b.parts), items: a.items.concat(b.items),
      n: Object.assign({}, a.n, b.n), want: a.want + b.want, short: a.short + b.short, gap: a.gap + b.gap, ext: a.ext.concat(b.ext), manual: a.manual || b.manual, moved: a.moved || b.moved,
      commons: { 1: a.common, 2: b.common }, common, own, text, bytes: neisBytes(text), checks: a.checks + b.checks };
  });
  return { acts: A.acts.concat(B.acts), rows, months: A.months.concat(B.months) };
}

/* ───────── 손질하기 (저장은 부르는 쪽에서) ───────── */
const groupOf = a => a.area === '진로' ? 'career' : 'jayul';
const terms = t => +t ? [+t] : [1, 2];
function setCount(num, group, term, n){ const c = S.d.counts = S.d.counts || {}; (c[num] = c[num] || {})[group + term] = Math.max(0, n); }
function dropCount(num, group, term){ const c = (S.d.counts || {})[num]; if(c){ delete c[group + term]; if(!Object.keys(c).length) delete S.d.counts[num]; } }
/* 바탕에 없이 채워진 자리(ext)를 지금 고른 활동으로 굳히기. 그래야 다음 손질 때 이 자리가 다른 활동으로 바뀌지 않아요 */
function settle(row, group, term){
  const num = row.student.num, o = S.d.overrides[num] = S.d.overrides[num] || {};
  for(const a of row.ext) if(termOf(a.date) === term) o[a.id] = 'more';
  setCount(num, group, term, row.n[term]);
}
/* 이 학생에게 이 활동을 넣기·빼기. 다른 칸은 그대로 두고 개수만 하나 늘거나 줄어요 */
function setCell(row, a, on){
  const num = row.student.num, t = termOf(a.date), g = groupOf(a), o = S.d.overrides[num] = S.d.overrides[num] || {};
  if(!a.only){ settle(row, g, t); setCount(num, g, t, row.n[t] + (on ? 1 : -1)); }
  delete o[a.id]; o[a.id] = on ? 'in' : 'out'; unfix(num, id => id === a.id);
}
/* 이 학생의 예시문 개수를 하나 늘리거나 줄이기. 줄일 때는 [+]로 늘린 것 → 자동으로 넣은 것 → 직접 넣은 것 차례로. 반환: 바뀌었는지 */
function bump(group, row, term, by){
  const num = row.student.num, n = row.n[term] + by, o = S.d.overrides[num] = S.d.overrides[num] || {};
  if(n < 0) return false;
  settle(row, group, term);
  if(by < 0){
    const mine = row.items.filter(x => x.term === term && !x.act.only).map(x => x.act.id), last = v => Object.keys(o).filter(id => o[id] === v && mine.includes(id)).pop();
    if(last('more')) delete o[last('more')];
    else if(mine.every(id => o[id] === 'in')) o[last('in')] = 'out';
    setCount(num, group, term, n);
    return true;
  }
  setCount(num, group, term, n);
  const now = assign(group, term).rows.find(r => r.student.num === num);
  settle(now, group, term);
  return now.n[term] === n;
}
/* 이 학생에게 들어간 예시문 모두 빼기 (명단이 있는 활동까지) */
function clearRow(group, row, term){
  const num = row.student.num, o = S.d.overrides[num] = S.d.overrides[num] || {};
  for(const t of terms(term)) setCount(num, group, t, 0);
  for(const x of row.items) if(terms(term).includes(x.term)){ if(x.act.only) o[x.act.id] = 'out'; else if(o[x.act.id] !== 'out') delete o[x.act.id]; }
}
/* 예시문을 잇는 순서. 학기 안에서만 바꿔요 (통합에서도 1학기 다음에 2학기) */
function setOrder(num, group, term, ids){ const o = S.d.order = S.d.order || {}; (o[num] = o[num] || {})[group + term] = ids; }
function clearOrder(group, term){ for(const o of Object.values(S.d.order || {})) for(const t of terms(term)) delete o[group + t]; }
/* 이 예시문을 바로 앞 예시문과 바꾸기 */
function swapPrev(row, x){
  const ids = row.items.filter(y => y.term === x.term).map(y => y.act.id), i = ids.indexOf(x.act.id);
  if(i < 1) return;
  [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]];
  setOrder(row.student.num, groupOf(x.act), x.term, ids);
}
/* 학생마다 순서 섞기. 예시문이 두 개 이상인 학생 수를 돌려줘요 */
function shuffleOrder(group, term){
  const who = new Set();
  for(const t of terms(term)) for(const r of assign(group, t).rows){
    const ids = r.items.map(x => x.act.id);
    if(ids.length < 2) continue;
    for(let i = ids.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    setOrder(r.student.num, group, t, ids); who.add(r.student.num);
  }
  return who.size;
}
function unfix(num, is){ const f = (S.d.fixed || {})[num]; if(f) for(const id of Object.keys(f)) if(is(id)) delete f[id]; }
/* 손으로 정한 것(칸·개수)을 지우고 자동 배정으로. num이 없으면 반 전체 */
function resetManual(group, term, num){
  const ids = new Set(activitiesFor(group, term).map(a => a.id));
  for(const s of S.d.students) if(num === undefined || s.num === num){
    const o = S.d.overrides[s.num] || {};
    for(const id of Object.keys(o)) if(ids.has(id)) delete o[id];
    unfix(s.num, id => ids.has(id));
    for(const t of terms(term)) dropCount(s.num, group, t);
  }
}
/* ①에서 예시문·활동 지우기. 들어 있던 학생은 그만큼 줄기만 하고 다른 예시문으로 채워지지 않아요. 반환: 줄어든 학생 수 */
function removeFrom(a, list, whole){
  const d = S.d, g = groupOf(a), t = termOf(a.date), dead = new Set(list.map(x => x.id));
  let hit = 0;
  if(d.students.length) for(const r of assign(g, t).rows){
    const num = r.student.num, c = r.cells[a.id], gone = c && c.chosen && dead.has(c.picks[0].id);
    if(r.manual || r.ext.length || countOf(num, g, t) !== null){ settle(r, g, t); if(gone && !a.only) setCount(num, g, t, r.n[t] - 1); }
    if(!gone) continue;
    hit++;
    const o = d.overrides[num];
    if(o && o[a.id]) delete o[a.id];
  }
  if(whole){
    (d.goneActs = d.goneActs || []).push({ at: d.activities.indexOf(a), act: Object.assign({}, a) });
    d.activities = d.activities.filter(x => x !== a);
    for(const o of Object.values(d.overrides)) delete o[a.id];
  }else for(const x of list){
    const at = a.sentences.indexOf(x); if(at < 0) continue;
    (a.gone = a.gone || []).push({ id: x.id, text: x.text, at });
    a.sentences.splice(at, 1);
  }
  if(!d.students.length) forgetGone(g);
  return hit;
}
/* 활동 날짜를 date로 고치면 누가 달라지는지 (고치기 전에 보여 주기)
   drop: 그날 출결 때문에 빠질 학생 · back: 이제 그 시간에 있었던 것이 되는 학생(again = 날짜를 고쳐 빠졌던 예시문이 돌아옴) · check: 결시교시 정보가 모자란 학생 */
function dateEffect(a, date){
  const next = Object.assign({}, a, { date }), res = { drop: [], back: [], check: [], have: coveredMonths().has(date.slice(0, 7)) };
  delete next.noDate;
  if(a.only) return res;
  const g = groupOf(a), t = termOf(a.date), read = () => new Map(assign(g, t).rows.map(r => [r.student.num, r]));
  const rows = t ? read() : new Map(), own = r => r.manual || r.ext.length || countOf(r.student.num, g, t) !== null;
  let after = null;
  if(t && t === termOf(date)){ const old = [a.date, a.was]; if(!a.was) a.was = a.date; a.date = date; try{ after = read(); }finally{ a.date = old[0]; if(old[1]) a.was = old[1]; else delete a.was; } }
  for(const s of S.d.students){
    const was = absenceFor(s, a), now = absenceFor(s, next), c = rows.has(s.num) ? rows.get(s.num).cells[a.id] : null;
    if(now && now.state === 'check') res.check.push({ s, why: now.why, kept: !!(c && c.chosen && c.manual) });
    if(now && c && c.chosen && !(now.state === 'check' && c.manual)) res.drop.push({ s, why: now.why });
    const again = !!(after && c && !c.chosen && !own(rows.get(s.num)) && after.get(s.num).cells[a.id].chosen);
    if(was && !now || again) res.back.push({ s, why: was ? was.why : '', again });
  }
  return res;
}
/* 활동 날짜 고치기. 고친 날짜의 출결과 맞지 않는 학생에게서만 빼고(직접 넣은 칸도), 다른 칸과 다른 학생은 그대로 둬요.
   뺀 자리는 다른 예시문으로 채우지 않아요. 자동으로 배정된 학생은 날짜를 되돌리면 그 예시문이 돌아오고, 손본 학생('cut')은 돌아오지 않아요. 반환: { drop: [번호], moved: 학기가 바뀌었는지 } */
function setDate(a, date){
  const d = S.d, g = groupOf(a), t = termOf(a.date), to = termOf(date);
  if(!to || a.date === date) return { drop: [], moved: false };
  const from = a.date, drop = new Set(dateEffect(a, date).drop.map(x => x.s.num));
  if(!a.dateFrom) a.dateFrom = from;
  if(a.dateFrom === date) delete a.dateFrom;
  if(to !== t){                                   // 학기가 바뀌면 지금 배정에서는 빠지고, 새 학기의 고를 수 있는 활동이 돼요
    const at = d.activities.indexOf(a);
    removeFrom(a, a.sentences, true);
    delete a.was; a.date = date; a.late = true;
    d.activities.splice(at, 0, a);
    return { drop: [], moved: true };
  }
  if(d.students.length) for(const r of assign(g, t).rows){
    const num = r.student.num, c = r.cells[a.id], out = !!(c && c.chosen) && drop.has(num);
    if(!(r.manual || r.ext.length || countOf(num, g, t) !== null)) continue;
    settle(r, g, t);
    if(out) setCount(num, g, t, r.n[t] - 1);
    if(out || c && !c.chosen && c.auto !== 'in' && !d.overrides[num][a.id]) d.overrides[num][a.id] = 'cut';
  }
  if(!a.was) a.was = from;
  if(a.was === date) delete a.was;
  a.date = date;
  return { drop: Array.from(drop), moved: false };
}
const removeSentence = (a, x) => removeFrom(a, [x]);
const clearSentences = a => removeFrom(a, a.sentences.slice());
const removeActivity = a => removeFrom(a, a.sentences, true);
/* 지운 자리 표시 없애기: 새 예시문을 넣거나 다시 섞을 때 처음부터 고르게 */
function forgetGone(group, term){
  const d = S.d, mine = a => (!group || groupOf(a) === group) && (!+term || termOf(a.date) === +term);
  d.goneActs = (d.goneActs || []).filter(g => !mine(g.act));
  d.activities.forEach(a => { if(mine(a)){ delete a.gone; delete a.was; delete a.late; } });
}
/* 고른 학기만 무작위로 새로 배정. 다른 학기는 건드리지 않고, 다른 학기에 지금 실제로 넣은 내용과 되도록 겹치지 않게 골라요.
   term 0 = 1학기를 새로 고른 뒤 2학기를 이어서. keep = 직접 넣거나 뺀 칸(그 예시문까지)과 학생별 개수는 그대로 두기
   반환: 활동이 모자라 다른 학기와 같은 활동·예시문이 들어간 학생 번호 */
function randomize(group, term, keep){
  if(!+term){ randomize(group, 1, keep); return randomize(group, 2, keep); }
  const d = S.d, t = +term, other = 3 - t, st = d.settings;
  if(t === 1) freeze(group, 2);
  if(keep) for(const r of assign(group, t).rows) for(const x of r.items) if((d.overrides[r.student.num] || {})[x.act.id] === 'in'){
    const f = d.fixed = d.fixed || {}, num = r.student.num;
    (f[num] = f[num] || {})[x.act.id] = r.cells[x.act.id].picks[0].id;
  }
  const now = new Map(assign(group, other).rows.map(r => [r.student.num, { acts: r.items.map(x => x.act), texts: r.items.map(x => x.text) }]));
  if(keep) dropMore(group, t); else{ resetManual(group, t); clearOrder(group, t); }
  notePrior(group, t, num => now.get(num) || { acts: [], texts: [] });
  st.seeds = st.seeds || {}; st.seeds[group + t] = seedOf(group, t) + 1;
  forgetGone(group, t);
  return overlaps(group, t);
}
/* 두 학기에 같은 활동(이름이 거의 같은 활동)이나 같은 예시문이 들어간 학생 */
function overlaps(group, term){
  const A = assign(group, term).rows, B = assign(group, 3 - term).rows;
  return A.filter((a, i) => a.items.some(x => B[i].items.some(y => x.text === y.text || twin(x.act, y.act)))).map(a => a.student.num);
}
/* [+]로 늘린 자리는 다시 고르게 (개수는 그대로) */
function dropMore(group, term){
  const ids = new Set(activitiesFor(group, term).map(a => a.id));
  for(const o of Object.values(S.d.overrides)) for(const id of Object.keys(o)) if((o[id] === 'more' || o[id] === 'cut') && ids.has(id)) delete o[id];
}
/* 학생당 개수를 새로 정할 때: 학생마다 따로 정한 개수 지우기 */
function clearCounts(group, term){ S.d.students.forEach(s => { for(const t of terms(term)) dropCount(s.num, group, t); }); dropMore(group, term); }
/* 지워서 비게 된 자리만 다른 활동으로 채우기 */
function fillGaps(group, term){ for(const t of terms(term)) for(const r of assign(group, t).rows) if(r.gap){
    setCount(r.student.num, group, t, r.n[t] + r.gap);
    settle(assign(group, t).rows.find(x => x.student.num === r.student.num), group, t);
  } }

/* 작성기에서 쓴 개별 문장 (임원 + 개인 특기사항) */
function ownText(group, s){
  const dr = ((S.d.drafts[group] || {})[s.num]) || null;
  return dr && dr.text ? dr.text.trim() : '';
}

/* ───────── 자동 점검 ───────── */
function lint(text, area, opts){
  opts = opts || {};
  const out = [];
  const t = String(text || '');
  if(!t.trim()) return out;
  for(const r of window.LINT_RULES){
    const re = new RegExp(r.re.source, r.re.flags.includes('g') ? r.re.flags : r.re.flags + 'g');
    const found = new Set(); let m;
    while((m = re.exec(t))){ found.add(m[0].trim()); if(m[0].length === 0) re.lastIndex++; }
    if(found.size) out.push({ level: r.level, hit: Array.from(found).slice(0, 4).join(', '), why: r.why });
  }
  if(['club', 'jayul', 'career'].includes(area)){
    const r = window.LINT_CHANG_DATE; const re = new RegExp(r.re.source, 'g'); const f = t.match(re);
    if(f) out.push({ level: r.level, hit: f.slice(0, 3).join(', '), why: r.why });
  }
  // 행특: 단점을 그대로 적은 표현
  if(area === 'haengteuk'){
    const f = t.match(/[가-힣]*(부족|미흡|아쉬|아쉽|산만|게으|지각|무단|욱하|지적을)[가-힣]*|(보완|개선|노력|지도|집중력?|관심)이?\s?(필요|요구|요망)[가-힣]*|[가-힣]+\s필요가\s?있[가-힣]*|[가-힣]*[은는ㄴ한인운]\s편이(?:나|지만)|다만|경향이\s?있[가-힣]*|(?:더해|기른|갖춘|보완한|노력한)[가-힣]*(?:다면|지면|하면)/g);
    if(f) out.push({ level:'check', hit: Array.from(new Set(f.map(x => x.trim()))).slice(0, 4).join(', '), why:'단점을 그대로 적거나 돌려 말한 표현일 수 있어요("~한 편이나"는 단점을 부각해요). 가급적 부정적 내용은 지양하고, 꼭 써야 하면 변화 가능성을 함께 적어요 (연수자료 28쪽).' });
  }
  // 영문
  const en = (t.match(/[A-Za-z][A-Za-z\-]+/g) || []).filter(w => !window.ALLOWED_EN.includes(w.toUpperCase()) && !(opts.allowEn || []).includes(w));
  if(en.length) out.push({ level:'check', hit: Array.from(new Set(en)).slice(0, 4).join(', '), why:'문자는 한글로 입력. 영문은 일반화된 명사(CEO, PD, UCC, IT, POP, CF, TV, PAPS, SNS, PPT, AI 등)·고유 명사(도서명·저자명)·단위 등 부득이한 경우만 (기재요령 28쪽).' });
  // 명사형 종결
  const sents = t.split(/(?<=[.])\s+/).map(x => x.trim()).filter(x => x.length > 4);
  const bad = sents.filter(x => !endsNominal(x));
  if(bad.length) out.push({ level:'check', hit: bad.slice(0, 2).map(x => '…' + x.slice(-12)).join(' / '), why:'문장은 명사형 어미(~함, ~임, ~보임 등)로 끝내는 것이 원칙 (기재요령 30쪽 · 연수자료 21쪽).' });
  // 마침표 없는 끝
  if(!/[.)]\s*$/.test(t.trim())) out.push({ level:'check', hit:'문장 끝', why:'마지막 문장 끝에 마침표(.)가 있는지 확인해 주세요.' });
  // 학생 이름
  const names = (S.d.students || []).map(s => s.name).filter(n => n && n.length >= 2);
  const nm = names.filter(n => t.includes(n));
  if(nm.length) out.push({ level:'check', hit: nm.slice(0, 3).join(', '), why:'특기사항에 학생 이름을 넣지 않는 것이 일반적이에요. 본인·다른 학생 이름이 들어갔는지 확인해 주세요.' });
  // 분량
  if(opts.limitChars){
    const b = neisBytes(t), L = opts.limitChars * 3;
    if(b > L) out.push({ level:'stop', hit: `${b.toLocaleString()} / ${L.toLocaleString()} Byte`, why:`NEIS 입력 한도(${opts.limitChars}자 = ${L.toLocaleString()} Byte)를 넘었어요. 한글 1자 3Byte, 영문·숫자·공백 1Byte, 엔터 1Byte로 계산돼요.` });
  }
  return out;
}

window.SGB_ENGINE = { activitiesFor, isTarget, absenceFor, assign, countOf, setCount, dropCount, setCell, bump, clearCounts, clearRow, resetManual, removeSentence, clearSentences, removeActivity, dateEffect, setDate, forgetGone, randomize, overlaps, swapPrev, shuffleOrder, clearOrder, setPickN, fillGaps, coveredMonths, strayRecords, pickNFor, defaultPickN, perActFor: pickNFor, lint, todayISO, compactPeriods, sameStudent };
})();
