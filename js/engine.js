/* 출결 대조 · 활동 문장 배정 · 자동 점검 */
(function(){
'use strict';
const { S, rng, termOf, fmtDate, periodLabel, neisBytes, endsNominal } = SGB;

/* 학급에서 쓰는 활동 목록 (학기·학년 필터). term 0 = 1·2학기 모두 */
function activitiesFor(group, term){
  const d = S.d, g = +d.settings.grade;
  const areas = group === 'career' ? ['진로'] : ['자율', '자치'];
  return d.activities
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
   학생별로 정한 값(s.per) → 없으면 반 기본값(settings.pickN) → 없으면 2 */
function pickNFor(s, group){
  const v = s && s.per && s.per[group];
  if(v === 0 || v) return +v;
  const n = (S.d.settings.pickN || {})[group];
  return n === 0 || n ? +n : 2;
}
function defaultPickN(group){
  const n = (S.d.settings.pickN || {})[group];
  return n === 0 || n ? +n : 2;
}

/* ── 배정 실행
   학생마다 그 학기 활동 전체에서 N개를 골라 활동마다 예시문 1개씩 넣어요.
   - 그 시간에 없었던 활동(출결)은 고르지 않아요.
   - 칸을 눌러 '넣음'으로 정한 활동은 꼭 넣고, '뺌'으로 정한 활동은 넣지 않아요.
   - 참가자·임원 명단이 있는 활동은 명단에 있는 학생에게만, 정한 개수와 별도로 늘 넣어요.
   - 이름이 같은 활동(성교육 3월·5월)은 한 학생에게 되도록 한 번만. 1학기에 넣은 활동·예시문은 2학기에 되도록 다시 고르지 않아요.
   - 덜 쓰인 활동·덜 쓰인 예시문부터 고르고, 앞 학생과 같은 조합은 되도록 피해요.
   반환: { acts, rows:[{student, cells:{actId:{state, why, picks:[sent], chosen}}, text, bytes, want}], months, usage } */
function assign(group, term){
  if(!+term) return assignYear(group);
  const d = S.d;
  const students = d.students.slice().sort((a, b) => a.num - b.num);
  const pinnedIn = a => students.some(s => (d.overrides[s.num] || {})[a.id] === 'in');
  const acts = activitiesFor(group, term).filter(a => a.sentences.length && (!a.only || pinnedIn(a) || students.some(s => isTarget(s, a))));
  const first = +term === 2 ? assign(group, 1) : null;
  const before = new Map(first ? first.rows.map(r => [r.student.num, new Set(r.parts)]) : []);
  const had = new Map(first ? first.rows.map(r => [r.student.num, first.acts.filter(a => r.cells[a.id].chosen)]) : []);   // 1학기에 넣은 활동
  const twin = (a, b) => a !== b && SGB_IO.similar(a.name, b.name) >= 0.9;
  const rand = rng((+d.settings.seed || 1) * 7919 + (group === 'career' ? 13 : 0) + +term);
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
  const rows = students.map(s => {
    const row = { student: s, cells: {}, parts: [] };
    const free = [], pinned = [], must = [];
    const own0 = ownText(group, s), avoid = new Set(before.get(s.num) || []);
    for(const a of acts){
      const abs = absenceFor(s, a);
      const ov = (d.overrides[s.num] || {})[a.id];
      const mine = isTarget(s, a), dup = mine && a.only && a.role && /학급\s*(정|부)?회장/.test(own0);
      const auto = !mine || dup ? 'off' : abs ? abs.state : 'in';
      let state = auto, manual = false;
      if(ov === 'in' || ov === 'out'){ manual = true; state = ov; }
      row.cells[a.id] = { state, auto, why: dup ? '개인 문장에 임원 문구가 이미 있어요' : !mine ? '참가자(임원) 명단에 없어요' : abs ? abs.why : '', manual, picks: [], chosen: false };
      if(state === 'in') (a.only ? must : manual ? pinned : free).push(a);
    }
    const want = pickNFor(s, group);
    row.want = want;
    const need = Math.max(0, want - pinned.length);
    // 덜 쓰인 활동부터, 같으면 무작위
    const order = free.map(a => ({ a, u: actUse[a.id] + rand() * 0.9 })).sort((x, y) => x.u - y.u).map(x => x.a);
    let pick = [];
    const prior = had.get(s.num) || [], again = a => prior.some(b => twin(a, b));
    for(const a of order) if(pick.length < need && !again(a) && !pinned.concat(pick).some(b => twin(a, b))) pick.push(a);
    for(const a of order) if(pick.length < need && !pick.includes(a) && !pinned.concat(pick).some(b => twin(a, b))) pick.push(a);   // 남은 활동이 모자랄 때만 1학기와 같은 활동
    for(const a of order) if(pick.length < need && !pick.includes(a)) pick.push(a);
    if(pick.length && seen.has(comboKey(pinned.concat(pick)))){
      const keep = pick.slice(0, -1);
      for(const a of order){
        if(pick.includes(a) || again(a) || pinned.concat(keep).some(b => twin(a, b))) continue;
        const alt = keep.concat(a);
        if(!seen.has(comboKey(pinned.concat(alt)))){ pick = alt; break; }
      }
    }
    const chosen = new Set(must.concat(pinned, pick).map(a => a.id));
    if(pinned.length + pick.length) seen.add(comboKey(pinned.concat(pick)));
    for(const a of acts){                       // 날짜 순서대로 넣어요
      if(!chosen.has(a.id)) continue;
      const cell = row.cells[a.id];
      cell.chosen = true;
      cell.picks = [pickSentence(a, avoid)];
      avoid.add(cell.picks[0].text);
      actUse[a.id]++;
      row.parts.push(cell.picks[0].text);
    }
    // 앞 학생과 문장이 통째로 같아지면 예시문 하나를 덜 쓰인 다른 것으로 바꿔요
    const inRow = acts.filter(a => chosen.has(a.id));
    if(row.parts.length && texts.has(row.parts.join(' '))){
      const alts = inRow.flatMap((a, i) => a.sentences.filter(x => !avoid.has(x.text)).map(x => ({ a, i, x })))
        .filter(o => !texts.has(row.parts.map((t, k) => k === o.i ? o.x.text : t).join(' ')))
        .sort((p, q) => usage[p.a.id][p.x.id] - usage[q.a.id][q.x.id]);
      if(alts.length){
        const { a, i, x } = alts[0], cell = row.cells[a.id];
        usage[a.id][cell.picks[0].id]--; usage[a.id][x.id]++;
        cell.picks = [x]; row.parts[i] = x.text;
      }
    }
    texts.add(row.parts.join(' '));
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
  return { acts, rows, months, usage };
}
/* 1·2학기 통합: 학기마다 배정한 결과를 학생별로 이어 붙여요 (특기사항은 학년 단위로 500자)
   row.commons = { 1: 1학기 예시문, 2: 2학기 예시문 } */
function assignYear(group){
  const A = assign(group, 1), B = assign(group, 2);
  const rows = A.rows.map((a, i) => {
    const b = B.rows[i], own = a.own, common = SGB.joinSentences([a.common, b.common]);
    const text = SGB.joinSentences(S.d.settings.ownFirst === false ? [common, own] : [own, common]);
    return { student: a.student, cells: Object.assign({}, a.cells, b.cells), parts: a.parts.concat(b.parts), want: a.want + b.want,
      commons: { 1: a.common, 2: b.common }, common, own, text, bytes: neisBytes(text), checks: a.checks + b.checks };
  });
  return { acts: A.acts.concat(B.acts), rows, months: A.months.concat(B.months), usage: Object.assign({}, A.usage, B.usage) };
}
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

window.SGB_ENGINE = { activitiesFor, isTarget, absenceFor, assign, coveredMonths, strayRecords, pickNFor, defaultPickN, perActFor: pickNFor, lint, todayISO, compactPeriods, sameStudent };
})();
