/* 문장 은행 — 같은 활동을 여러 표현(A~P)으로 써 두고 학생마다 다르게 골라 넣기
   학교에서 쓰던 엑셀 입력 양식(성취기준 시트의 A~P 표현 + 반별 시트의 글자 고르기 + 앞·뒤 개인기록)과 같은 방식 */
(function(){
'use strict';
const { S, h, add, clear, toast, modal, confirmBox, copyText, download, neisBytes, uid, pickFile } = SGB;
const E = SGB_ENGINE, AI = SGB_AI, IO = SGB_IO;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

const LETTERS = 'ABCDEFGHIJKLMNOP'.split('');
const MAXV = 16;
const AREAS_OK = ['seteuk', 'club', 'haengteuk'];
const letter = i => LETTERS[i] || String(i + 1);

const sets = () => S.d.bank.sets;
const findSet = id => sets().find(s => s.id === id) || null;
const areaName = a => (window.AREAS[a] || {}).name || a;
const setLabel = st => st.name || `${areaName(st.area)}${st.subj ? ' · ' + st.subj : ''}`;
const filled = it => it.vars.filter(v => String(v.text || '').trim());
const limitOf = st => window.LIMITS[st.area].chars;
/* AI 작업은 다른 화면으로 가도 계속돼요. 결과는 기기에 저장해 두고, 돌아오면 다시 보여 줘요 */
const JOBS = new Map();   // 열쇠 → { conv, running } (이 탭이 열려 있는 동안)
const LIVE = new Map();   // 열쇠 → 가장 최근에 그린 칸
let saveT;
const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(() => S.save(), 300); };

/* 문장 은행은 각 영역 작성 화면(교과 세특·동아리·행특) 안의 ①~③ 탭으로 열려요.
   EMB = 지금 열린 영역. 화면 이동은 모두 그 영역 주소로. */
let EMB = null;
const setsOf = area => sets().filter(s => s.area === area);
function go(p){
  const st = findSet(p.set);
  const area = EMB || (st ? st.area : 'seteuk');
  SGB.go('write-' + area, Object.assign({ t:'items' }, p, { subj: st && st.subj ? st.subj : p.subj }));
}

/* 학생마다: 어떤 활동은 일부러 빼기(SKIP), 활동을 잇는 순서 바꾸기(stu.order = 활동 id 순서) */
const SKIP = 'x';
/* 학생 묶음마다 넣을 활동 고르기: grp.off = 이 묶음에서 통째로 빼는 활동 id (예: 1학년용 활동을 2학년 묶음에서 빼기) */
const itemsFor = (st, grp) => st.items.filter(it => filled(it).length && !((grp && grp.off) || []).includes(it.id));
const offOf = (st, stu) => new Set(((st.groups || []).find(g => g.students.includes(stu)) || {}).off || []);
function ordered(st, stu){
  const o = stu.order;
  if(!o || !o.length) return st.items;
  const at = id => { const i = o.indexOf(id); return i < 0 ? 1e6 : i; };
  return st.items.slice().sort((a, b) => at(a.id) - at(b.id) || st.items.indexOf(a) - st.items.indexOf(b));
}
const orderText = (st, stu) => { const off = offOf(st, stu); return ordered(st, stu).filter(it => filled(it).length && !off.has(it.id)).map(it => st.items.indexOf(it) + 1); };
const isMoved = (st, stu) => orderText(st, stu).some((n, i, a) => i && a[i - 1] > n);
function shuffle(a, rand){ a = a.slice(); for(let i = a.length - 1; i > 0; i--){ const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
/* 묶음 전체: 학생마다 활동 순서를 다르게 섞기 (가능한 순서를 골고루 돌려 써요) */
function shuffleOrders(st, grp){
  const ids = itemsFor(st, grp).map(it => it.id);
  const rand = SGB.rng((Date.now() & 0xffffff) + 11);
  let prev = '';
  for(const s of grp.students){
    let o = shuffle(ids, rand);
    for(let k = 0; k < 6 && o.join() === prev; k++) o = shuffle(ids, rand);   // 바로 앞 학생과 같은 순서는 피하기
    s.order = o; prev = o.join();
  }
}
/* 묶음 전체: 고른 활동들(pool) 가운데 학생마다 n개만 무작위로 넣기. 나머지는 ✕, 고르지 않은 활동은 그대로.
   활동마다 들어가는 학생 수가 비슷하게, 넣는 표현도 골고루(이미 고른 표현은 그대로) */
function randomPick(st, grp, pool, n){
  const rand = SGB.rng((Date.now() & 0xffffff) + 13);
  const cnt = new Map(pool.map(it => [it.id, 0]));
  const used = new Map(pool.map(it => [it.id, new Map(filled(it).map(v => [v.id, 0]))]));
  for(const s of grp.students){
    s.picks = s.picks || {};
    const pick = new Set(shuffle(pool, rand).sort((a, b) => cnt.get(a.id) - cnt.get(b.id)).slice(0, n));
    for(const it of pool){
      const p = s.picks[it.id] = s.picks[it.id] || { v:'', add:'' }, u = used.get(it.id);
      if(!pick.has(it)){ p.v = SKIP; continue; }
      cnt.set(it.id, cnt.get(it.id) + 1);
      if(!u.has(p.v)) p.v = (filled(it).slice().sort((x, y) => u.get(x.id) - u.get(y.id))[0] || { id:'' }).id;
      if(u.has(p.v)) u.set(p.v, u.get(p.v) + 1);
    }
  }
}

/* ── 문장 조립: 앞쪽 개인 → (활동 표현 → 추가기록) × n → 뒤쪽 개인 */
function parts(st, stu){
  const out = [];
  const push = (t, own) => { t = SGB.tidySentences(SGB.endDot(t)); if(t) out.push({ t, own }); };   // 조각마다 끝에 온점
  push(stu.pre, true);
  const off = offOf(st, stu);
  for(const it of ordered(st, stu)){
    if(off.has(it.id)) continue;   // 이 묶음에서 통째로 뺀 활동
    const p = (stu.picks || {})[it.id] || {};
    const v = it.vars.find(x => x.id === p.v);   // 일부러 뺀 활동(SKIP)은 맞는 표현이 없어 저절로 빠져요
    if(v) push(v.text, false);
    push(p.add, true);
  }
  push(stu.post, true);
  return out;
}
const compose = (st, stu) => SGB.joinSentences(parts(st, stu).map(x => x.t));

/* ── 두 문장이 얼마나 비슷한가 (글자 두 개씩 겹치는 비율) */
const sim = AI.sim;
const SIM_WARN = 0.72;

/* ── 명렬표와 이어진 학생인지 (작성 화면으로 보낼 수 있는지) */
function rosterOf(stu){
  const d = S.d;
  if(stu.cls && +stu.cls !== +d.settings.cls) return null;
  return d.students.find(r => r.num === +stu.num && (!stu.name || r.name === stu.name)) || null;
}
/* 학생 표시(sid): 우리 반 명렬표 학생은 번호 그대로("4"), 다른 반 학생은 "반-번호"("9-4"), 반이 없으면 "0-번호" */
function sidOf(stu){ const r = rosterOf(stu); return r ? String(r.num) : `${stu.cls || 0}-${+stu.num}`; }
function draftKey(st, stu){ const sid = sidOf(stu); return st.area === 'seteuk' ? `${sid}|${st.subj}` : sid; }
const blankDraft = () => ({ fields:{}, subj:{}, officer:[], checks:{}, text:'', notes:'' });

/* ── 골고루 배정: 표현을 고르게 쓰고, 같은 조합이 생기지 않게 */
function autoAssign(st, grp, onlyEmpty){
  const items = itemsFor(st, grp);
  const rand = SGB.rng((Date.now() & 0xffffff) + 7);
  const studs = grp.students;
  items.forEach((it, j) => {
    const vs = filled(it), n = vs.length;
    const used = new Map(vs.map(v => [v.id, 0]));
    if(onlyEmpty) studs.forEach(s => { const p = (s.picks || {})[it.id]; if(p && used.has(p.v)) used.set(p.v, used.get(p.v) + 1); });
    const off = Math.floor(rand() * n);
    studs.forEach((s, i) => {
      s.picks = s.picks || {};
      const p = s.picks[it.id] = s.picks[it.id] || { v:'', add:'' };
      if(p.v === SKIP) return;   // 일부러 뺀 칸은 그대로
      if(onlyEmpty && p.v && used.has(p.v)) return;
      const pref = (i + off + j * Math.floor(i / n)) % n;
      let best = vs[pref], score = Infinity;
      for(let k = 0; k < n; k++){ const v = vs[(pref + k) % n]; const sc = used.get(v.id) * 100 + k; if(sc < score){ score = sc; best = v; } }
      p.v = best.id; used.set(best.id, used.get(best.id) + 1);
    });
  });
  // 완전히 같은 조합 풀기
  const keyOf = (s, over) => items.map((it, j) => over && over[0] === j ? over[1] : ((s.picks || {})[it.id] || {}).v || '').join('|');
  for(let round = 0; round < 4; round++){
    const seen = new Set(); let changed = false;
    for(const s of studs){
      let key = keyOf(s);
      if(key.replace(/\|/g, '') && seen.has(key)){
        outer: for(let j = items.length - 1; j >= 0; j--){
          const vs = filled(items[j]); if(vs.length < 2 || ((s.picks || {})[items[j].id] || {}).v === SKIP) continue;
          const cur = vs.findIndex(v => v.id === ((s.picks || {})[items[j].id] || {}).v);
          for(let k = 1; k < vs.length; k++){
            const cand = vs[(cur + k + vs.length) % vs.length].id;
            const k2 = keyOf(s, [j, cand]);
            if(!seen.has(k2)){ s.picks[items[j].id].v = cand; key = k2; changed = true; break outer; }
          }
        }
      }
      seen.add(key);
    }
    if(!changed) break;
  }
}

/* ── 같은 문장이 되는 학생 묶기 */
function dupMap(st, grp){
  const by = new Map();
  for(const s of grp.students){ const t = compose(st, s); if(!t) continue; if(!by.has(t)) by.set(t, []); by.get(t).push(s); }
  const res = new Map();
  for(const list of by.values()) if(list.length > 1) for(const s of list) res.set(s.id, list.filter(x => x !== s));
  return res;
}
const numTxt = SGB.numTxt, B = SGB.byteTxt;
const who = s => `${s.cls ? s.cls + '반 ' : ''}${numTxt(s.num) ? numTxt(s.num) + '번' : ''}`.trim();
const whoName = s => numTxt(s.num) ? who(s) : `${who(s)} ${s.name}`.trim();   // 번호 없는 학생은 이름으로 가려요

function newStudent(s){ return { id: uid('bs'), cls: s.cls || '', num: +s.num, name: s.name || '', pre:'', post:'', picks:{} }; }
function rosterGroup(){
  const d = S.d;
  return { id: uid('bg'), name: `${d.settings.grade}학년 ${d.settings.cls}반`, students: d.students.slice().sort((a, b) => a.num - b.num).map(s => newStudent({ cls: d.settings.cls, num: s.num, name: s.name })) };
}
function newItem(title){ return { id: uid('bi'), title: title || '', facts:'', vars: [{ id: uid('bv'), text:'' }, { id: uid('bv'), text:'' }] }; }

/* ── 엑셀 입력 양식 읽기 */
async function readForm(file){
  const sheets = await IO.readXlsx(file);
  let items = [];
  for(const sh of sheets){
    const R = sh.rows, found = [];
    for(let r = 0; r < R.length; r++) for(let c = 0; c < (R[r] || []).length; c++){
      if(R[r][c] !== 'A' || (R[r + 1] || [])[c] !== 'B' || (R[r + 2] || [])[c] !== 'C') continue;
      const texts = [];
      for(let k = 0; k < MAXV; k++){ const row = R[r + k] || []; if(row[c] !== letter(k)) break; texts.push(String(row[c + 1] || '').trim()); }
      let last = texts.length - 1; while(last >= 0 && !texts[last]) last--;
      let title = String((R[r - 1] || [])[c + 1] || '').trim();
      const label = String((R[r - 2] || [])[c + 1] || '').trim();
      if(!title || title === '제목입력') title = label || '';
      const generic = !title || /^\d+차$/.test(title);
      found.push({ c, generic: generic && last < 0, it: { id: uid('bi'), title, facts:'', vars: texts.slice(0, Math.max(last + 1, 1)).map(t => ({ id: uid('bv'), text: t })) } });
    }
    if(found.length){ found.sort((a, b) => a.c - b.c); items = found.map(x => x.it); items.forEach((it, k) => it._empty = found[k].generic); break; }
  }
  // 반별 학생 시트: 머리줄에 반·번호·이름
  const groups = [];
  for(const sh of sheets){
    const R = sh.rows;
    const hr = R.findIndex(row => (row || []).includes('번호') && (row || []).includes('이름'));
    if(hr < 0) continue;
    const H = R[hr], H2 = R[hr + 1] || [];
    const ci = H.indexOf('반'), ni = H.indexOf('번호'), mi = H.indexOf('이름');
    const pre = H.findIndex(x => /앞쪽/.test(x || '')), post = H.findIndex(x => /뒤쪽/.test(x || ''));
    const from = pre >= 0 ? pre + 1 : mi + 1, to = post >= 0 ? post : H2.length;
    const cols = [];
    for(let c = from; c < to; c++){
      const t = String(H2[c] || H[c] || '').trim();
      if(!t || t === '추가기록') continue;
      cols.push({ c, add: String(H2[c + 1] || '').trim() === '추가기록' ? c + 1 : -1 });
    }
    const studs = [];
    for(let r = hr + 2; r < R.length; r++){
      const row = R[r] || [];
      const name = String(row[mi] || '').trim(), num = +row[ni];
      const cls = ci >= 0 ? +row[ci] || '' : '';
      if(!name || !num && (!cls || !/^[가-힣A-Za-z\s]{2,12}$/.test(name)) || /^홍길동\d*$/.test(name)) continue;   // 번호는 비어 있어도 돼요
      const s = newStudent({ cls, num: num || 0, name });
      if(pre >= 0) s.pre = String(row[pre] || '').trim();
      if(post >= 0) s.post = String(row[post] || '').trim();
      cols.forEach((col, k) => {
        const it = items[k]; if(!it) return;
        const L = String(row[col.c] || '').trim().toUpperCase();
        const v = it.vars[LETTERS.indexOf(L)];
        const addT = col.add >= 0 ? String(row[col.add] || '').trim() : '';
        if(v || addT) s.picks[it.id] = { v: v ? v.id : '', add: addT };
      });
      studs.push(s);
    }
    if(studs.length) groups.push({ id: uid('bg'), name: sh.name, students: studs });
  }
  // 열 위치를 맞춘 뒤에야 빈 칸(제목도 표현도 고른 학생도 없는 n차)을 뺌
  const used = id => groups.some(g => g.students.some(s => s.picks[id]));
  items = items.filter(it => !(it._empty && !used(it.id)));
  items.forEach(it => delete it._empty);
  return { items, groups };
}

/* ── 묶음 만들기·고치기 */
function editSet(st, preset){
  const d = S.d, isNew = !st;
  const name = h('input', { type:'text', value: st ? st.name : (preset && preset.name) || '', placeholder:'예: 1학기 과학 세특 (첨단 바이오 1기)' });
  let area = st ? st.area : (EMB || 'seteuk');
  let subj = st ? st.subj : (d.settings.lastSubject || '과학');
  const subjRow = h('div.f', { style:{ marginBottom:'14px' } }, h('div.lab', h('b', '과목')),
    h('div.chips', Object.keys(window.SUBJECTS).map(k => { const c = h('span.chip' + (k === subj ? '.on' : ''), k); c.onclick = () => { subj = k; Array.from(c.parentNode.children).forEach(x => x.classList.toggle('on', x === c)); }; return c; })));
  const areaSeg = h('div.seg', AREAS_OK.map(a => h('button' + (a === area ? '.on' : ''), { onclick: e => { area = a; Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); subjRow.style.display = a === 'seteuk' ? '' : 'none'; } }, areaName(a))));
  subjRow.style.display = area === 'seteuk' ? '' : 'none';
  const useRoster = h('input', { type:'checkbox', checked: !!d.students.length });
  const summary = preset ? h('div.callout.info', h('div', h('p', h('b', `활동 ${preset.items.length}개 · 표현 ${preset.items.reduce((n, it) => n + filled(it).length, 0)}개`),
    preset.groups.length ? ` · 학생 묶음 ${preset.groups.length}개 (${preset.groups.reduce((n, g) => n + g.students.length, 0)}명)` : ' · 학생 명단은 없어요'))) : null;
  modal(isNew ? (preset ? '엑셀 양식에서 만들기' : `새 문장 묶음 · ${areaName(area)}`) : (EMB ? '묶음 이름 바꾸기' : '묶음 이름·영역 바꾸기'), h('div',
    summary,
    h('label.f', { style:{ marginBottom:'14px' } }, h('div.lab', h('b', '묶음 이름'), h('span.ask', '한 수업·한 학기·한 동아리처럼 같은 활동을 한 학생들 단위')), name),
    EMB ? null : h('div.f', { style:{ marginBottom:'14px' } }, h('div.lab', h('b', '영역')), areaSeg),
    subjRow,
    isNew && !(preset && preset.groups.length) && d.students.length && !SGB.ownRoster(area) ? h('label', { style:{ display:'flex', gap:'8px', alignItems:'center', fontSize:'14px' } }, useRoster, `우리 반 명렬표 학생 ${d.students.length}명을 바로 넣기`) : null),
  [{ label:'취소' }, { label: isNew ? '만들기' : '저장', primary: true, run: () => {
    const nm = name.value.trim();
    if(isNew){
      const ns = { id: uid('bset'), name: nm, area, subj: area === 'seteuk' ? subj : '', items: preset ? preset.items : [newItem()], groups: preset ? preset.groups : [] };
      if(!ns.items.length) ns.items = [newItem()];
      if(ns.groups.length) SGB.autoNum(ns.area, ns.groups.flatMap(g => g.students));   // 번호 칸이 빈 학생
      if(!ns.groups.length && useRoster.checked && d.students.length && !SGB.ownRoster(ns.area)) ns.groups.push(rosterGroup());   // 교과 세특·동아리는 반 명렬표를 쓰지 않아요
      sets().push(ns); S.save();
      go({ set: ns.id, t: preset && preset.groups.length ? 'students' : 'items' });
    }else{
      const moved = st.area !== area;
      st.name = nm; st.area = area; st.subj = area === 'seteuk' ? subj : ''; S.save();
      if(moved){ EMB = null; go({ set: st.id, t:'items' }); } else V.rerender(true);
    }
  } }]);
}
async function importFlow(){
  const f = await pickFile('.xlsx'); if(!f.length) return;
  try{
    const r = await readForm(f[0]);
    if(!r.items.length) throw new Error('A, B, C… 로 표현이 나열된 칸을 찾지 못했어요. 입력 양식의 [성취기준] 시트처럼 글자 옆 칸에 표현이 있어야 해요.');
    editSet(null, { name: f[0].name.replace(/\.xlsx$/i, ''), items: r.items, groups: r.groups });
  }catch(e){ modal('엑셀을 읽지 못했어요', h('p', e.message || String(e))); }
}

/* 글(영역§열쇠) → 그 학생이 들어 있는 학생 묶음 이름. [내가 쓴 글]에서 학년·반 묶음별로 나눠 보는 데 써요 */
V.bankGroupsOf = () => { const m = new Map(); for(const st of sets()) for(const g of st.groups || []) for(const s of g.students || []){ const id = st.area + '§' + draftKey(st, s); if(!m.has(id)) m.set(id, g.name || ''); } return m; };

/* ════════ 화면 ════════ */
V.bank = function(root, params){
  const d = S.d;
  EMB = params.embed in window.AREAS ? params.embed : null;
  if(!EMB){ go({ set: params.set, t: params.t, g: params.g }); return; }
  const all = setsOf(EMB);
  const st = all.find(s => s.id === params.set) || (EMB === 'seteuk' && all.find(s => s.subj === params.subj)) || all[0] || null;
  const tab = ['items', 'students', 'result'].includes(params.t) ? params.t : 'items';
  if(!st){ root.appendChild(intro()); return; }
  const grp = st.groups.find(g => g.id === params.g) || st.groups[0] || null;
  const nav = p => go(Object.assign({ set: st.id, t: tab, g: grp ? grp.id : '' }, p));
  const LIM = limitOf(st);

  /* 묶음 고르기 */
  root.appendChild(h('div.bank-bar',
    h('div.bank-pick', h('span.bank-cap', '문장 묶음'),
      h('select', { onchange: e => go({ set: e.target.value, t: tab }) }, all.map(s => h('option', { value: s.id, selected: s === st || undefined }, setLabel(s))))),
    st.subj ? h('span.tag.' + window.AREAS[st.area].tint, st.subj) : null,
    h('span.spacer'),
    h('button.btn.sm', { onclick: () => editSet(st) }, '이름 바꾸기'),
    h('button.btn.sm', { onclick: () => editSet(null) }, '+ 새 묶음'),
    h('button.btn.sm', { onclick: importFlow }, '엑셀 양식 불러오기'),
    h('button.btn.ghost.sm', { onclick: async () => {
      if(!(await confirmBox('묶음 지우기', `"${setLabel(st)}"의 활동 ${st.items.length}개와 학생별 선택을 모두 지울까요? ④ 한 명씩 쓰기와 [내가 쓴 글]에 들어간 문장은 그대로 남아요.`, '지우기'))) return;
      S.d.bank.sets = sets().filter(s => s !== st); S.save(); go({ t:'items' });
    } }, '묶음 지우기')));

  const LEAD = {
    items: '같은 활동을 한 학생이 여럿이면, 활동마다 같은 사실을 다른 말로 쓴 표현을 A, B, C… 여러 개 만들어 둬요. 활동을 여러 개 만들면 ②에서 차례대로 이어 붙여요.',
    students: '학생마다 활동별 표현 글자(A~P)를 골라요. 고른 표현이 활동 순서대로 이어 붙고, [개인 문장]으로 그 학생만의 내용을 앞·뒤·활동 사이에 넣어요.',
    result: '학생별 완성 문장을 확인하고, ④ 한 명씩 쓰기로 보내거나 표로 복사해 NEIS에 넣어요.'
  };
  root.appendChild(h('p.tab-lead', LEAD[tab]));

  if(tab === 'items') itemsTab();
  else if(tab === 'students') studentsTab();
  else resultTab();

  /* ── 1. 활동과 표현 */
  function itemsTab(){
    root.appendChild(aiPlanBox());
    root.appendChild(h('div.bank-tip',
      h('b', '표현은 "같은 사실, 다른 말"로'),
      h('p', '한 활동의 표현은 그 활동을 한 학생 누구에게 넣어도 사실인 문장이어야 해요. 서술 순서, 강조점(이해·과정·태도·협력), 동사를 바꿔 쓰면 서로 달라 보여요. 너무 비슷한 표현은 자동으로 표시돼요.')));
    st.items.forEach((it, j) => root.appendChild(itemCard(it, j)));
    root.appendChild(h('div.row', { style:{ marginTop:'16px' } },
      h('button.btn', { onclick: () => { st.items.push(newItem()); S.save(); V.rerender(true); } }, '+ 활동 추가'),
      h('span', { style:{ fontSize:'13px', color:'var(--steel)' } }, '수업 활동, 실험, 수업 태도처럼 문장 한 덩어리가 되는 단위로 나눠요.'),
      h('span.spacer'),
      h('button.btn.primary', { onclick: () => nav({ t:'students' }) }, '다음: ② 학생별 고르기 →')));
  }
  /* AI 결과에 이어서 말로 고쳐 달라고 하는 칸 (대화가 이어져요) */
  function askBox(key, store, base){
    // store: 기기에 저장되는 곳 { txt, asks } · base(): 새로고침 뒤 대화를 다시 이을 때 쓸 처음 프롬프트
    const job = JOBS.get(key) || {}; JOBS.set(key, job);
    const t = { show: null, sync: null };
    const input = h('textarea', { rows: 1, placeholder:'예) 손으로 만드는 기능은 빼고, 모형과 실제를 대응시켜 결론을 추론한 능력이 더 드러나게 써 줘' });
    if(!(window.CSS && CSS.supports('field-sizing', 'content'))) input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = input.scrollHeight + 2 + 'px'; });   // 길게 쓰면 줄이 내려오며 칸이 늘어나요 (최신 브라우저는 CSS만으로)
    t.btn = h('button.btn', '이대로 고쳐 쓰기');
    const log = h('ol.ask-log');
    t.el = h('div.ask-talk', { style:{ display:'none' } },
      h('div.lab', h('b', 'AI에게 이어서 고쳐 달라고 하기'), h('span.ask', ' · 앞의 대화를 기억하고 다시 써요')),
      log, h('div.ask-ai', input, t.btn));
    // 저장된 결과와 진행 상태를 화면에 그리기
    t.paint = () => {
      clear(log); (store.asks || []).forEach(x => log.appendChild(h('li', x)));
      if(store.txt){ try{ t.show(store.txt); t.el.style.display = ''; }catch(e){} }
      else t.el.style.display = 'none';
      t.btn.disabled = !!job.running;
      clear(t.btn).append(...(job.running === 'ask' ? [h('span.spin'), ' 쓰는 중…'] : ['이대로 고쳐 쓰기']));
      if(t.sync) t.sync(job.running);
    };
    const run = async (kind, prompt, asks) => {
      if(job.running) return;
      job.running = kind; LIVE.get(key).paint();
      let ok = false;
      try{
        const txt = await AI.run(prompt);
        t.show(txt);   // 읽지 못하는 답이면 여기서 멈춰요
        store.txt = txt; store.asks = asks; job.conv = prompt; S.save(); ok = true;
        if(kind === 'ask') input.value = '';
      }catch(e){ if(!e.cancel && e.name !== 'AbortError') toast(e.message || 'AI 작성에 실패했어요'); }
      finally{
        job.running = null;
        const cur = LIVE.get(key); cur.paint();
        if(ok && !cur.el.isConnected) toast('AI가 표현을 다 썼어요. ① 활동과 표현에 저장해 뒀어요');
      }
    };
    t.go = prompt => run('go', prompt, []);
    const send = () => {
      const ask = input.value.trim();
      if(!ask) return toast('어떻게 고칠지 적어 주세요');
      if(!store.txt) return;
      AI.learnAsk(ask, st.area, st.subj);   // 다음부터는 처음부터 반영
      run('ask', AI.askAgain(job.conv || base(), store.txt, ask, !!store.from, job.conv ? null : store.asks), (store.asks || []).concat(ask));   // 아래에서 다시 올린 활동은 요청한 부분만 고쳐요
    };
    t.btn.onclick = send;
    input.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); send(); } });   // Enter 보내기 · Shift+Enter 줄 바꿈
    t.clear = () => { delete store.txt; delete store.asks; job.conv = null; };
    LIVE.set(key, t);
    return t;
  }
  /* 대충 적으면 AI가 활동으로 나누고 활동마다 표현을 써 줘요 */
  function aiPlanBox(){
    const empty = st.items.every(it => !String(it.title || '').trim() && !filled(it).length);
    const memo = h('textarea.ai-plan-memo', { rows: 4, placeholder: st.area === 'seteuk'
      ? '예) 1학기에 광합성 실험을 모둠별로 했고, 빛 세기 바꿔 가며 기포 수 세서 그래프로 정리함. 단원 끝나고 식물 관련 주제로 모둠 발표도 했음. 수업 시간엔 대체로 질문 많이 하고 실험 도구 정리도 잘함.'
      : st.area === 'haengteuk' ? '예) 1년 동안 학급 텃밭을 돌아가며 가꾸고 상추를 키워 나눠 먹음. 책임감이랑 나누는 마음이 드러나게 써 줘.\n예) 조용하지만 맡은 일은 끝까지 하는 학생에게 넣을 표현'
      : '예) 동아리에서 1학기엔 천체 관측 계획 세우고 망원경 다루는 법 배움. 2학기엔 학교 축제 부스 운영함. 관측 일지는 매번 씀.' });
    memo.value = st.planMemo || '';
    memo.addEventListener('input', () => { st.planMemo = memo.value; saveSoon(); });
    st.materials = st.materials || [];
    const mats = SGB.materialsBox(st.materials, () => S.save(), { hint: '지도안·활동지·슬라이드·보고서 등 (PDF · 한글 · 워드 · 파워포인트 · 엑셀 · 웹 문서 html)' });
    const P = st.plan = st.plan || {};   // AI 결과·고른 설정 (기기에 저장)
    let count = P.count || 5, style = P.style || 'same', target = P.target || 60;
    const seg = (opts, cur, set) => h('div.seg', opts.map(([v, l]) => h('button' + (v === cur ? '.on' : ''), { type:'button', onclick: e => { set(v); Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); } }, l)));
    const out = h('div.ai-plan-out');
    const go = h('button.btn.primary', '활동 하나로 표현 쓰기');
    const put = h('button.btn.dark', { style:{ display:'none' } }, '이 활동 넣기');
    const putNew = h('button.btn', { style:{ display:'none' } }, '새 활동으로 넣기');
    const undoUp = h('button.btn.ghost', { style:{ display:'none' }, title:'다듬던 것을 버리고, 아래 활동은 그대로 둬요' }, '올린 것 취소');
    const pulled = () => (P.from && st.items.find(x => x.id === P.from)) || null;   // 아래에서 다시 올려 다듬는 활동
    let made = [];
    // again: 다시 올린 활동을 이어서 다듬을 때 — 그 활동을 만들 때의 이야기와 지금 표현 개수를 그대로 써요 (위 칸에 적힌 다른 활동 이야기와 섞이지 않게)
    const planOf = again => AI.planPrompt({ area: st.area, subj: st.subj, memo: again && P.from ? P.memo || '' : memo.value, count: again && P.from && made.length ? made[0].vars.length : count, skip: again && P.from && made.length ? made[0].vars : [], targetChars: target, style, have: st.items.filter(it => filled(it).length).map(it => String(it.title || '').trim()).filter(Boolean), refs: SGB.materialsText(st.materials) });
    const talk = askBox('plan:' + st.id, P, () => planOf(true));
    const show = txt => {
        made = AI.splitPlan(txt);
        if(!made.length) throw new Error('활동을 읽지 못했어요. 다시 만들어 주세요.');
        // 한 번 누르면 활동은 반드시 하나: AI가 나눠 보내도 하나로 합쳐요
        if(made.length > 1) made = [{ title: made[0].title, facts: made.map(a => a.facts).filter(Boolean).join(' '), vars: made.flatMap(a => a.vars).filter((v, i, all) => all.indexOf(v) === i).slice(0, MAXV) }];
        clear(out);
        made.forEach((a, k) => {
          out.appendChild(h('div.ai-plan-act',
            h('label.ai-plan-h', h('input', { type:'checkbox', checked: true, 'data-k': k }), h('b', a.title), h('span.tag.gray', `표현 ${a.vars.length}`)),
            a.facts ? h('p.ai-plan-facts', a.facts) : null,
            h('ol.ai-plan-vars', a.vars.map((t, q) => {
              const ls = E.lint(t, st.area).filter(x => x.level === 'stop');
              return h('li', h('span.var-l', letter(q)), h('span', t), ls.length ? h('span.tag.stop', { title: ls.map(x => x.why).join('\n') }, '입력 불가') : null);
            }))));
        });
        put.style.display = '';
        put.textContent = pulled() ? '이 활동에 다시 넣기' : '이 활동 넣기';
        putNew.style.display = undoUp.style.display = pulled() ? '' : 'none';
    };
    talk.show = show;
    // 다시 올린 활동을 다듬는 동안에는 [다시 만들기]를 숨겨요 (누르면 통째로 새로 써서 다듬던 글이 사라지니까)
    talk.sync = running => { go.disabled = !!running; go.style.display = pulled() ? 'none' : ''; clear(go).append(...(running === 'go' ? [h('span.spin'), ' 쓰는 중…'] : [made.length ? '다시 만들기' : '활동 하나로 표현 쓰기'])); };
    talk.paint();
    undoUp.onclick = () => { if(JOBS.get('plan:' + st.id).running) return toast('AI가 쓰는 중이에요. 끝난 뒤에 눌러 주세요'); talk.clear(); delete P.from; delete P.memo; S.save(); V.rerender(true); };
    go.onclick = () => {
      if(memo.value.trim().length < 10 && !SGB.materialsText(st.materials)) return toast('어떤 활동을 했는지 한두 줄 적거나 수업 자료를 올려 주세요');
      talk.go(planOf(false));
    };
    const insert = asNew => {
      const pick = Array.from(out.querySelectorAll('input[type=checkbox]')).filter(x => x.checked).map(x => made[+x.dataset.k]);
      if(!pick.length) return toast('넣을 활동을 골라 주세요');
      const src = { memo: (P.from ? P.memo : st.planMemo) || '', asks: (P.asks || []).slice() };   // 나중에 다시 올려 이어서 다듬을 때 써요
      const old = asNew ? null : pulled();
      if(old){
        // 다시 올렸던 활동은 그 자리에 고쳐 넣어요 (표현 자리를 지켜서 학생별로 고른 것이 남아요)
        const a = pick[0];
        old.title = a.title; old.facts = a.facts; old.src = src;
        old.vars = a.vars.slice(0, MAXV).map((t, k) => ({ id: (old.vars[k] || {}).id || uid('bv'), text: t }));
      }else{
        st.items = st.items.filter(it => String(it.title || '').trim() || filled(it).length);   // 비어 있는 활동 칸은 정리
        pick.forEach(a => st.items.push({ id: uid('bi'), title: a.title, facts: a.facts, src, vars: a.vars.slice(0, MAXV).map(t => ({ id: uid('bv'), text: t })) }));
      }
      talk.clear(); delete P.from; delete P.memo; S.save();
      toast(old ? '다듬은 내용을 그 활동에 다시 넣었어요' : `활동 ${pick.length}개와 표현을 넣었어요. 더 다듬으려면 [↑ AI와 이어서 다듬기]를 눌러요`); V.rerender(true);
    };
    put.onclick = () => insert(false);
    putNew.onclick = () => insert(true);
    const box = h('details.ai-plan' + (empty ? '' : ''), { open: empty || !!P.txt || !!JOBS.get('plan:' + st.id).running || undefined },
      h('summary', h('b', '대충 적으면 AI가 활동과 표현을 써 줘요'), h('span', empty ? '' : ' — 활동을 더 넣을 때')),
      h('div.ai-plan-body',
        st.area === 'haengteuk' ? h('div.callout.info', { style:{ marginBottom:'12px' } }, h('span.ic', 'ⓘ'), h('div', h('p', h('b', '한 학생의 행특은 '), h('a', { href:'#write-haengteuk', onclick: e => { e.preventDefault(); SGB.go('write-haengteuk', { t:'write' }); } }, '④ 한 명씩 쓰기'), h('b', '에서 써요. '), '여기는 여러 학생에게 나눠 넣을 짧은 표현을 만드는 곳이에요.'))) : null,
        h('p.ai-plan-lead', '활동 하나를 생각나는 대로 적거나 그 활동의 자료를 올려 주세요. "이 활동의 핵심은 ~야", "~가 드러나게 써 줘"처럼 말하듯 적어도 그대로 따라요. 한 번 누르면 활동 하나로 종합해서, 학생마다 다르게 넣을 표현을 여러 개 써 줘요. 나온 뒤에는 아래 칸에 이어서 고쳐 달라고 할 수 있어요. 적은 사실과 자료에 있는 내용만 쓰고, 학생 이름은 보내지 않아요.'),
        memo,
        h('div.f', { style:{ marginTop:'10px' } }, h('div.lab', h('b', '수업·활동 자료'), h('span.ask', '선택 · 올리면 AI가 읽고 활동 내용을 더 정확히 써요')), mats),
        h('div.f', { style:{ marginTop:'10px' } }, h('div.lab', h('b', '예시 글'), h('span.ask', '선택 · 이런 느낌으로 써 달라고 보여 주는 글')), V.sampleBox(st.area)),
        h('div.ai-var-opts', { style:{ marginTop:'12px' } },
          h('div', h('span.bank-cap', '활동마다 표현'), seg([[3, '3개'], [5, '5개'], [8, '8개']], count, v => { count = P.count = v; saveSoon(); })),
          h('div', h('span.bank-cap', '분량 (표현 하나당)'), SGB.lenPick({ presets: [[40, '짧게'], [60, '보통'], [90, '길게']], value: target, min: 15, max: limitOf(st), step: 5, onChange: v => { target = P.target = v; saveSoon(); } })),
          h('div', h('span.bank-cap', '갈래'), seg([['same', '표현만 다르게'], ['level', '수준별 (잘함→노력)']], style, v => { style = P.style = v; saveSoon(); }))),
        h('div.row', { style:{ marginTop:'14px', gap:'8px' } }, go, put, putNew, undoUp),
        out, talk.el));
    return box;
  }
  function itemCard(it, j){
    const list = h('ol.var-list');
    const cnt = h('span.tag.gray');
    const rows = [];
    function marks(){
      cnt.textContent = `표현 ${filled(it).length}`;
      rows.forEach(({ v, flag, n }) => {
        const t = String(v.text || '').trim();
        n.textContent = t ? B(neisBytes(t)) : '';
        clear(flag);
        if(!t) return;
        let best = 0, who = -1;
        it.vars.forEach((o, k) => { if(o === v || !String(o.text || '').trim()) return; const s = sim(t, o.text); if(s > best){ best = s; who = k; } });
        if(best >= SIM_WARN) flag.appendChild(h('span.tag.check', { title:'두 표현이 거의 같아요. 학생 기록이 비슷해 보일 수 있어요.' }, `${letter(who)}와 ${Math.round(best * 100)}% 비슷`));
        const ls = E.lint(t, st.area).filter(x => x.level === 'stop');
        if(ls.length) flag.appendChild(h('span.tag.stop', { title: ls.map(x => x.why).join('\n') }, `입력 불가 · ${ls[0].hit}`));
      });
    }
    function draw(){
      clear(list); rows.length = 0;
      it.vars.forEach((v, k) => {
        const ta = h('textarea.var-ta', { rows: 1, placeholder: k === 0 ? '기준이 되는 표현. 예) 광합성 실험에서 빛의 세기를 바꿔 가며 기포 수를 세고 결과를 표로 정리함.' : '같은 활동을 다른 말로' });
        ta.value = v.text || '';
        const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
        const flag = h('span.var-flags'), n = h('span.var-n');
        ta.addEventListener('input', () => { v.text = ta.value.replace(/\n+/g, ' '); grow(); saveSoon(); marks(); });
        rows.push({ v, flag, n });
        list.appendChild(h('li.var-row',
          h('span.var-l', letter(k)),
          h('div.var-body', ta, h('div.var-meta', n, flag)),
          h('button.btn.ghost.sm.var-x', { title:`${letter(k)} 표현 지우기 (뒤 글자가 하나씩 당겨져요)`, onclick: () => {
            if(it.vars.length <= 1){ v.text = ''; ta.value = ''; S.save(); marks(); return; }
            it.vars.splice(k, 1); S.save(); draw(); } }, '✕')));
        setTimeout(grow, 0);
      });
      marks();
    }
    const title = h('input.item-title', { type:'text', value: it.title || '', placeholder:'활동 이름 (예: 광합성 실험)' });
    title.addEventListener('input', () => { it.title = title.value; saveSoon(); });
    // 아래로 내려보낸 활동을 다시 위 AI 칸으로 올려 이어서 다듬기 (활동은 그 자리에 남고, 다시 넣으면 그 자리에 고쳐져요)
    const up = async () => {
      const job = JOBS.get('plan:' + st.id) || {};
      if(job.running) return toast('AI가 쓰는 중이에요. 끝난 뒤에 올려 주세요');
      if(!filled(it).length) return toast('표현이 있는 활동만 올릴 수 있어요');
      const P = st.plan = st.plan || {};
      if(P.txt && P.from !== it.id && !(await confirmBox('위로 올리기', '위 AI 칸에 아직 넣지 않은 결과가 있어요. 그 결과를 지우고 이 활동을 올릴까요?', '올리기'))) return;
      P.txt = `## ${String(it.title || '').trim() || '활동'}\n${it.facts ? '설명: ' + it.facts + '\n' : ''}${filled(it).map(v => '- ' + v.text.trim()).join('\n')}`;
      P.asks = ((it.src || {}).asks || []).slice(); P.from = it.id;
      P.memo = (it.src && it.src.memo) || [it.title, it.facts].filter(Boolean).join('. ');   // 이 활동을 만들 때 적었던 이야기 (없으면 활동 이름과 설명)
      job.conv = null;
      S.save(); V.rerender(false); toast('위로 올렸어요. 이어서 고쳐 달라고 해 보세요');
    };
    const move = dir => { const k = j + dir; if(k < 0 || k >= st.items.length) return; [st.items[j], st.items[k]] = [st.items[k], st.items[j]]; S.save(); V.rerender(true); };
    draw();
    return h('section.item-card',
      h('div.item-head',
        h('span.item-no', String(j + 1)), title, cnt, (st.plan || {}).from === it.id ? h('span.tag.sky', '위에서 다듬는 중') : null,
        h('button.btn.ghost.sm', { title:'위로', disabled: j === 0 || undefined, onclick: () => move(-1) }, '↑'),
        h('button.btn.ghost.sm', { title:'아래로', disabled: j === st.items.length - 1 || undefined, onclick: () => move(1) }, '↓'),
        h('button.btn.ghost.sm', { title:'이 활동 지우기', onclick: async () => {
          if(filled(it).length && !(await confirmBox('활동 지우기', `"${it.title || (j + 1) + '번 활동'}"과 표현 ${filled(it).length}개를 지울까요? 학생별로 고른 것도 함께 빠져요.`, '지우기'))) return;
          st.items.splice(j, 1); if(!st.items.length) st.items.push(newItem()); S.save(); V.rerender(true);
        } }, '✕')),
      list,
      h('div.item-foot',
        h('button.btn.sm', { disabled: it.vars.length >= MAXV || undefined, onclick: () => { it.vars.push({ id: uid('bv'), text:'' }); S.save(); draw(); const t = list.querySelectorAll('.var-ta'); t[t.length - 1].focus(); } }, '+ 표현 추가'),
        h('button.btn.sm', { onclick: () => pasteMany(it, draw) }, '여러 줄 붙여넣기'),
        h('button.btn.sm', { title:'이 활동을 위 AI 칸으로 다시 올려, 이어서 고쳐 달라고 할 수 있어요', onclick: up }, '↑ AI와 이어서 다듬기'),
        h('span.spacer'),
        h('button.btn.dark.sm', { onclick: () => aiVariants(it, draw) }, filled(it).length ? 'AI로 다른 표현 만들기' : 'AI로 표현 쓰기')));
  }
  function pasteMany(it, draw){
    const ta = h('textarea', { rows: 8, placeholder:'한 줄에 표현 하나씩 붙여넣어 주세요. 엑셀 열을 그대로 복사해도 돼요.' });
    modal('여러 표현 한꺼번에 넣기', h('div', h('p', { style:{ marginTop:0, color:'var(--slate)', fontSize:'14px' } }, `빈 칸부터 채우고, 남으면 뒤에 붙여요. 한 활동에 ${MAXV}개(A~P)까지 넣을 수 있어요.`), ta),
      [{ label:'취소' }, { label:'넣기', primary: true, run: () => { const n = addVars(it, ta.value.split(/\r?\n/).map(x => x.trim()).filter(x => x.length > 3)); S.save(); draw(); toast(`${n}개 넣었어요`); } }]);
  }
  function addVars(it, texts){
    let n = 0;
    for(const t of texts){
      const empty = it.vars.find(v => !String(v.text || '').trim());
      if(empty){ empty.text = t; n++; }
      else if(it.vars.length < MAXV){ it.vars.push({ id: uid('bv'), text: t }); n++; }
    }
    return n;
  }
  function aiVariants(it, draw){
    const have = filled(it).map(v => v.text.trim());
    const room = MAXV - have.length;
    if(room <= 0) return toast(`표현이 이미 ${MAXV}개예요`);
    const facts = h('textarea', { rows: 3, placeholder:'예) 잎의 기공을 현미경으로 관찰하고 증산 작용과 연결해 설명함. 모둠별로 관찰 기록지를 완성함.' });
    facts.value = it.facts || '';
    let count = Math.min(5, room), style = 'same', target = 60;
    const seg = (opts, cur, set) => h('div.seg', opts.map(([v, l]) => h('button' + (v === cur ? '.on' : ''), { onclick: e => { set(v); Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); } }, l)));
    const out = h('div.ai-var-out');
    const go = h('button.btn.primary', '만들기');
    const put = h('button.btn.dark', { style:{ display:'none' } }, '고른 표현 넣기');
    let made = [];
    const varOf = () => AI.variantPrompt({ area: st.area, subj: st.subj, title: it.title, facts: it.facts, base: have.slice(0, 2), have, count, targetChars: target, style, refs: SGB.materialsText(st.materials) });
    const talk = askBox('var:' + it.id, it.ai = it.ai || {}, varOf);
    talk.show = txt => {
        made = AI.splitLines(txt).slice(0, room);
        if(!made.length) throw new Error('표현을 읽지 못했어요. 다시 시도해 주세요.');
        clear(out);
        made.forEach((t, k) => {
          const near = Math.max(0, ...have.map(x => sim(t, x)), ...made.filter((_, q) => q !== k).map(x => sim(t, x)));
          const ls = E.lint(t, st.area).filter(x => x.level === 'stop');
          out.appendChild(h('label.ai-var', h('input', { type:'checkbox', checked: !ls.length && near < SIM_WARN, 'data-k': k }),
            h('span', t), h('span.ai-var-meta', B(neisBytes(t)), near >= SIM_WARN ? h('span.tag.check', '비슷한 표현 있음') : null, ls.length ? h('span.tag.stop', { title: ls.map(x => x.why).join('\n') }, '입력 불가') : null)));
        });
        put.style.display = '';
    };
    talk.sync = running => { go.disabled = !!running; clear(go).append(...(running === 'go' ? [h('span.spin'), ' 쓰는 중…'] : [made.length ? '다시 만들기' : '만들기'])); };
    talk.paint();
    go.onclick = () => {
      if(!have.length && !facts.value.trim() && !String(it.title || '').trim()) return toast('활동 이름이나 설명을 먼저 적어 주세요');
      it.facts = facts.value.trim(); S.save();
      talk.go(varOf());
    };
    const m = modal('AI로 다른 표현 만들기', h('div.ai-var-box',
      h('p.ai-var-lead', `「${it.title || '이 활동'}」을 서로 다른 표현으로 써요. 입력한 사실만 쓰고, 이미 있는 표현 ${have.length}개와 겹치지 않게 해요. 학생 이름은 보내지 않아요.`),
      h('label.f', { style:{ marginBottom:'14px' } }, h('div.lab', h('b', '활동 설명'), h('span.ask', (have.length ? '비워 두면 기준 표현만 보고 써요' : '어떤 활동이었는지 한두 줄') + ' · "핵심은 ~야"처럼 강조할 점을 적어도 돼요')), facts),
      (() => { st.materials = st.materials || []; return h('div.f', { style:{ marginBottom:'14px' } }, h('div.lab', h('b', '수업·활동 자료'), h('span.ask', '이 묶음에 올린 자료를 함께 읽어요 · 여기서 더 올려도 돼요')), SGB.materialsBox(st.materials, () => S.save())); })(),
      h('div.ai-var-opts',
        h('div', h('span.bank-cap', '개수'), seg([3, 5, 8].filter(n => n <= room).concat(room < 3 ? [room] : []).map(n => [n, n + '개']), count, v => count = v)),
        h('div', h('span.bank-cap', '분량 (표현 하나당)'), SGB.lenPick({ presets: [[40, '짧게'], [60, '보통'], [90, '길게']], value: target, min: 15, max: limitOf(st), step: 5, onChange: v => target = v })),
        h('div', h('span.bank-cap', '갈래'), seg([['same', '표현만 다르게'], ['level', '수준별 (잘함→노력)']], style, v => style = v))),
      h('div.row', { style:{ marginTop:'14px' } }, go),
      out, talk.el),
      [{ label:'닫기' }]);
    put.onclick = () => {
      const pick = Array.from(out.querySelectorAll('input[type=checkbox]')).filter(x => x.checked).map(x => made[+x.dataset.k]);
      if(!pick.length) return toast('넣을 표현을 골라 주세요');
      const n = addVars(it, pick); talk.clear(); S.save(); draw(); toast(`${n}개 넣었어요`); m.close();
    };
    m.box.querySelector('.modal-foot').prepend(put);
  }

  /* ── 2. 학생별로 고르기 */
  function groupBar(){
    return h('div.row.group-bar',
      st.groups.length > 1 || grp ? h('div.seg', st.groups.map(g => h('button' + (g === grp ? '.on' : ''), { onclick: () => nav({ g: g.id }) }, `${g.name} · ${g.students.length}명`))) : null,
      h('span.spacer'),
      h('button.btn.sm', { onclick: () => addGroup() }, '+ 학생 묶음'),
      grp ? h('button.btn.sm', { onclick: () => addStudents(grp) }, '학생 더 넣기') : null,
      grp ? h('button.btn.ghost.sm', { onclick: () => groupMenu(grp) }, '묶음 이름·지우기') : null);
  }
  const PEOPLE_HINT = '반과 이름만 적으면 돼요 (9 김○○ · 9반 김○○). 번호가 있는 명단(반 번호 이름, 학번 이름)도 읽어요. 순서는 반·번호 오름차순으로 맞춰요.';
  function addGroup(){
    const box = SGB.peopleBox({ needCls: true, noNum: true });
    const nm = h('input', { type:'text', placeholder: st.area === 'club' ? '비워 두면 반 이름으로 (예: 1학년)' : '비워 두면 반 이름으로 (예: 9·10반)' });
    const d = S.d;
    modal('학생 묶음 추가', h('div',
      d.students.length && !SGB.ownRoster(st.area) ? h('div.callout', h('div', h('p', h('b', '우리 반 명렬표에서 가져오기 '), `${d.settings.grade}학년 ${d.settings.cls}반 ${d.students.length}명을 바로 넣어요.`))) : null,
      h('label.f', { style:{ marginBottom:'12px' } }, h('div.lab', h('b', '묶음 이름')), nm),
      h('div.f', h('div.lab', h('b', '명단 붙여넣기'), h('span.ask', PEOPLE_HINT)), box.el)),
      [d.students.length && !SGB.ownRoster(st.area) ? { label:'명렬표에서 가져오기', run: () => { const g = rosterGroup(); st.groups.push(g); S.save(); nav({ t:'students', g: g.id }); } } : null,
       { spacer: true }, { label:'취소' },
       { label:'이 명단으로 만들기', primary: true, run: () => {
         const { list, bad } = box.get(); if(!list.length){ toast('반·이름을 찾지 못했어요. 아래 미리보기를 확인해 주세요'); return false; }
         SGB.autoNum(st.area, list);
         const cls = [...new Set(list.map(s => s.cls).filter(c => c !== ''))].sort((a, b) => a - b);
         const g = { id: uid('bg'), name: nm.value.trim() || (cls.length ? cls.join('·') + '반' : `묶음 ${st.groups.length + 1}`), students: list.map(newStudent) };
         st.groups.push(g); S.save(); nav({ t:'students', g: g.id });
         toast(bad.length ? `${list.length}명 넣었어요 · 못 읽은 ${bad.length}줄은 뺐어요` : `${list.length}명 넣었어요`); } }].filter(Boolean));
  }
  function addStudents(g){
    const box = SGB.peopleBox({ rows: 6, needCls: g.students.some(s => s.cls), noNum: true });
    modal(`${g.name}에 학생 더 넣기`, h('div.f', h('div.lab', h('span.ask', PEOPLE_HINT)), box.el), [{ label:'취소' }, { label:'넣기', primary: true, run: () => {
      const list = SGB.autoNum(st.area, box.get().list).filter(s => !g.students.some(x => x.num === s.num && String(x.cls) === String(s.cls)));
      if(!list.length){ toast('새로 넣을 학생이 없어요'); return false; }
      g.students.push(...list.map(newStudent)); S.save(); V.rerender(true); toast(`${list.length}명 넣었어요`); } }]);
  }
  function groupMenu(g){
    const nm = h('input', { type:'text', value: g.name });
    modal('학생 묶음', h('label.f', h('div.lab', h('b', '묶음 이름')), nm), [
      { label:'묶음 지우기', danger: true, run: async () => {
        if(!(await confirmBox('묶음 지우기', `"${g.name}" 학생 ${g.students.length}명과 고른 표현을 지울까요?`, '지우기'))) return false;
        st.groups = st.groups.filter(x => x !== g); S.save(); nav({ g: '' }); } },
      { spacer: true }, { label:'취소' },
      { label:'저장', primary: true, run: () => { g.name = nm.value.trim() || g.name; S.save(); V.rerender(true); } }]);
  }
  function studentsTab(){
    root.appendChild(groupBar());
    if(!grp){
      root.appendChild(h('div.empty', h('b', '표현을 골라 줄 학생이 없어요'),
        h('p', st.area === 'seteuk' ? '수업 듣는 학생 중 세특을 써 줄 학생을 "반 이름"으로 한 줄에 한 명씩 넣어 주세요. 번호는 없어도 돼요.' : st.area === 'club' ? '동아리 학생을 "반 이름"으로 한 줄에 한 명씩 넣어 주세요. 번호는 없어도 돼요.' : '우리 반 명렬표에서 가져오거나, 수업 듣는 학생 명단을 붙여넣어 주세요.'),
        h('button.btn.primary', { onclick: addGroup }, '+ 학생 묶음 추가')));
      return;
    }
    const all = st.items.filter(it => filled(it).length);
    if(!all.length){ root.appendChild(h('div.empty', h('b', '먼저 활동마다 표현을 적어 주세요'), h('button.btn.primary', { onclick: () => nav({ t:'items' }) }, '① 활동과 표현으로'))); return; }
    // 이 묶음에 넣을 활동: 눌러서 켜고 끄기 (끈 활동은 이 묶음 학생 모두에게서 빠지고, 표에서도 칸이 사라져요)
    const items = itemsFor(st, grp);
    if(all.length > 1){
      const offN = all.length - items.length;
      const setOff = ids => { grp.off = ids; if(!ids.length) delete grp.off; S.save(); V.rerender(true); };
      root.appendChild(h('div.bank-tools', { style:{ alignItems:'flex-start' } },
        h('span.bank-cap', { style:{ paddingTop:'6px' }, title:'학년·반마다 한 활동이 다를 때, 이 묶음 학생들에게 넣을 활동만 켜 두세요' }, `「${grp.name}」에 넣을 활동`),
        h('div.chips.sm', { style:{ flex:1 } }, all.map(it => { const on = items.includes(it); return h('span.chip' + (on ? '.on' : ''), {
          title: on ? '누르면 이 묶음 학생 모두에게서 이 활동을 빼요' : '누르면 이 묶음에 다시 넣어요',
          onclick: () => { const cur = new Set(grp.off || []); on ? cur.add(it.id) : cur.delete(it.id); if(cur.size >= all.length){ toast('활동을 하나는 남겨 주세요'); return; } setOff(all.filter(x => cur.has(x.id)).map(x => x.id)); toast(on ? `「${it.title || '활동'}」을 이 묶음에서 뺐어요` : `「${it.title || '활동'}」을 이 묶음에 다시 넣었어요`); } },
          `${st.items.indexOf(it) + 1}. ${it.title || '활동'}`); })),
        offN ? h('button.btn.ghost.sm', { onclick: () => setOff([]) }, '모두 넣기') : null));
    }

    root.appendChild(h('div.bank-tools',
      h('button.btn.primary.sm', { onclick: () => { autoAssign(st, grp, true); S.save(); V.rerender(true); toast('빈 칸을 골고루 채웠어요'); } }, '빈 칸 골고루 채우기'),
      h('button.btn.sm', { onclick: async () => { if(!(await confirmBox('모두 다시 섞기', '이미 고른 표현까지 모두 새로 골라요. 추가기록과 앞·뒤 개인 문장은 그대로 남아요.', '다시 섞기'))) return; autoAssign(st, grp, false); S.save(); V.rerender(true); } }, '모두 다시 섞기'),
      h('button.btn.ghost.sm', { onclick: async () => { if(!(await confirmBox('고른 표현 비우기', '이 묶음 학생들의 표현 선택(A~P)을 모두 비울까요? 개인 문장과 추가기록은 남아요.', '비우기'))) return; grp.students.forEach(s => Object.values(s.picks || {}).forEach(p => p.v = '')); S.save(); V.rerender(true); } }, '고른 것 비우기'),
      h('span.spacer'),
      h('span.bank-legend', h('i.lg-dup'), '같은 문장이 되는 학생', h('i.lg-over'), '글자 수 초과')));
    root.appendChild(h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:'-6px 0 10px' } }, '표 위쪽의 활동 이름을 누르면 그 활동을 넣을 학생만 한꺼번에 고를 수 있어요 (몇 명만 넣기 · 전원 빼기).'));
    // 학생마다 다르게 보이게: 활동을 잇는 순서 섞기 · 활동 일부 빼기
    const anyMoved = grp.students.some(s => isMoved(st, s)), anySkip = grp.students.some(s => Object.values(s.picks || {}).some(p => p.v === SKIP));
    root.appendChild(h('div.bank-tools',
      h('span.bank-cap', '학생마다 다르게'),
      h('button.btn.sm', { disabled: items.length < 2 || undefined, title:'활동을 이어 붙이는 순서를 학생마다 다르게 섞어요. 고른 표현은 그대로예요.', onclick: () => { shuffleOrders(st, grp); S.save(); V.rerender(true); toast('학생마다 활동 순서를 섞었어요. 누를 때마다 다시 섞여요'); } }, '활동 순서 섞기'),
      anyMoved ? h('button.btn.ghost.sm', { onclick: () => { grp.students.forEach(s => delete s.order); S.save(); V.rerender(true); toast('활동 순서를 원래대로 돌렸어요'); } }, '순서 원래대로') : null,
      h('button.btn.sm', { disabled: items.length < 2 || undefined, title:'활동 몇 개를 고르고, 그중에서 학생마다 몇 개씩만 무작위로 넣어요. 안 뽑힌 칸은 ✕가 돼요.', onclick: () => {
        const on = new Set(items);
        const nIn = h('input', { type:'number', min: 1, value: 1, style:{ width:'84px' } });
        const sum = h('p', { style:{ fontSize:'13px', color:'var(--steel)', margin:'10px 0 0' } });
        const chips = h('div.chips.sm', items.map(it => { const c = h('span.chip.on', `${st.items.indexOf(it) + 1}. ${it.title || '활동'}`); c.onclick = () => { on.has(it) ? on.delete(it) : on.add(it); c.classList.toggle('on', on.has(it)); upd(); }; return c; }));
        const upd = () => {
          nIn.max = Math.max(1, on.size);
          const n = Math.round(+nIn.value), ok = on.size >= 1 && n >= 1 && n <= on.size;
          sum.textContent = !on.size ? '활동을 하나 이상 골라 주세요.' : !ok ? `1~${on.size} 사이로 적어 주세요.` : n === on.size ? `고른 활동 ${on.size}개를 모든 학생에게 넣어요.` : `고른 활동 ${on.size}개 중에서 학생마다 ${n}개씩 넣어요. 활동 하나에 약 ${Math.round(grp.students.length * n / on.size)}명씩 들어가요. 고르지 않은 활동은 그대로 둬요.`;
        };
        nIn.addEventListener('input', upd); upd();
        modal('활동 N개씩 무작위 배정', h('div',
          h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, '예: 1~5번 활동 중 2개씩을 모든 학생에게 무작위로. 뽑을 대상인 활동만 켜 두고(눌러서 켜고 끄기), 학생마다 몇 개씩 넣을지 적어 주세요. 학생마다 서로 다른 활동이 뽑히고, 뽑힌 활동은 표현(A, B, C…)도 골고루 들어가요. 안 뽑힌 활동은 그 학생에게서 빠져요(✕).'),
          chips,
          h('label', { style:{ display:'flex', gap:'10px', alignItems:'center', fontSize:'14px', marginTop:'14px' } }, '켜 둔 활동 중에서 모든 학생에게', nIn, '개씩'),
          sum),
          [{ label:'취소' }, { label:'무작위로 배정', primary: true, run: () => {
            const n = Math.round(+nIn.value);
            if(!on.size || !(n >= 1 && n <= on.size)){ toast('활동과 개수를 확인해 주세요'); return false; }
            randomPick(st, grp, items.filter(it => on.has(it)), n); S.save(); V.rerender(true); toast(`활동 ${on.size}개 중 ${n}개씩 무작위로 넣었어요. 다시 누르면 다르게 뽑아요`);
          } }]);
      } }, '활동 N개씩 무작위 배정'),
      anySkip ? h('button.btn.ghost.sm', { onclick: () => { grp.students.forEach(s => Object.values(s.picks || {}).forEach(p => { if(p.v === SKIP) p.v = ''; })); S.save(); V.rerender(true); toast('뺀 칸을 되돌렸어요. [빈 칸 골고루 채우기]로 채워요'); } }, '뺀 것 되돌리기') : null));

    // 표현 한눈에 보기
    root.appendChild(h('details.var-ref', { open: true }, h('summary', '표현 한눈에 보기', h('span', ' · 칸에서 글자를 고르면 그 표현이 들어가요')),
      h('div.var-ref-grid', items.map(it => h('div.var-ref-item',
        h('b', `${st.items.indexOf(it) + 1}. ${it.title || '제목 없음'}`),
        h('ol', it.vars.map((v, k) => String(v.text || '').trim() ? h('li', h('span.var-l.sm', letter(k)), h('span', v.text)) : null)))))));

    const dups = dupMap(st, grp);
    const hasCls = grp.students.some(s => s.cls);
    const hasNum = grp.students.some(s => numTxt(s.num));   // 번호 없이 넣은 묶음이면 번호 칸을 숨겨요
    const rowsUpd = new Map();
    const tbody = h('tbody');
    const refreshAll = () => { const dm = dupMap(st, grp); for(const [id, fn] of rowsUpd) fn(dm); };
    grp.students.forEach((s, no) => {
      const len = h('td.len'), stat = h('td.stat');
      const tr = h('tr',
        h('td.num.seq', no + 1), hasCls ? h('td.num', s.cls || '') : null, hasNum ? h('td.num', numTxt(s.num)) : null, h('td.nm', s.name),
        items.map(it => {
          const p = (s.picks || {})[it.id] || {};
          const sel = h('select.pick', { 'aria-label': `${s.name} ${it.title || ''} 표현` },
            h('option', { value:'' }, '—'),
            it.vars.map((v, k) => String(v.text || '').trim() ? h('option', { value: v.id, selected: v.id === p.v || undefined }, letter(k)) : null),
            h('option', { value: SKIP, selected: p.v === SKIP || undefined }, '✕'));
          const tip = () => { const v = it.vars.find(x => x.id === sel.value); sel.title = v ? v.text : sel.value === SKIP ? '이 활동은 넣지 않음 (골고루 채우기를 눌러도 비워 둬요)' : '고르지 않음'; sel.classList.toggle('empty', !sel.value); sel.classList.toggle('skip', sel.value === SKIP); };
          tip();
          sel.addEventListener('change', () => { s.picks = s.picks || {}; (s.picks[it.id] = s.picks[it.id] || { v:'', add:'' }).v = sel.value; tip(); S.save(); refreshAll(); });
          const extra = p.add && p.add.trim();
          return h('td.c', sel, extra ? h('span.add-dot', { title:'추가기록: ' + p.add }, '+') : null);
        }),
        h('td', { style:{ whiteSpace:'nowrap' } }, h('button.btn.sm.own-btn', { onclick: () => personal(s, items, () => { refreshAll(); }) }, ownCount(s) ? `개인 문장 ${ownCount(s)}` : '+ 개인 문장'),
          // 이 학생만: 들어가 있는 활동을 잇는 순서 섞기 (누를 때마다 다시 섞여요)
          h('button.btn.ghost.sm', { title:'이 학생만 활동을 잇는 순서를 섞어요. 누를 때마다 다시 섞여요.', style:{ marginLeft:'4px' }, onclick: () => {
            const has = items.filter(it => it.vars.some(v => v.id === ((s.picks || {})[it.id] || {}).v)).map(it => it.id);
            if(has.length < 2) return toast('활동이 두 개 이상 들어가 있어야 순서를 섞을 수 있어요');
            const now = ordered(st, s).map(it => it.id).filter(id => has.includes(id)).join();
            let o = shuffle(has, Math.random);
            for(let k = 0; k < 8 && o.join() === now; k++) o = shuffle(has, Math.random);
            s.order = o; S.save(); refreshAll();
          } }, '⇄ 순서')),
        len, stat);
      const upd = dm => {
        const t = compose(st, s), b = neisBytes(t), over = b > LIM * 3;
        len.textContent = t ? b.toLocaleString() : '';
        len.classList.toggle('over', over);
        clear(stat);
        const same = dm.get(s.id);
        if(same) stat.appendChild(h('span.tag.stop', { title: '완성 문장이 똑같아요. 표현을 하나 바꾸거나 개인 문장을 넣어 주세요.' }, same.map(whoName).join(', ') + '과 같음'));
        const seq = orderText(st, s).filter(n => { const it = st.items[n - 1]; return it.vars.some(v => v.id === ((s.picks || {})[it.id] || {}).v); });   // 이 학생에게 실제로 들어간 활동의 순서
        if(seq.some((n, i) => i && seq[i - 1] > n)) stat.appendChild(h('button.tag.gray', { type:'button', style:{ border:0, cursor:'pointer' }, title:'이 학생은 활동을 이 순서로 이어 붙여요. 누르면 이 학생만 원래 순서로 돌아가요.', onclick: () => { delete s.order; S.save(); refreshAll(); } }, '순서 ' + seq.join('·') + ' ✕'));
        tr.classList.toggle('dup', !!same); tr.classList.toggle('over', over);
      };
      rowsUpd.set(s.id, upd); upd(dups);
      tbody.appendChild(tr);
    });
    root.appendChild(h('div.tbl-wrap.bank-wrap', h('table.tbl.bank-grid',
      h('thead', h('tr', h('th', '순'), hasCls ? h('th', '반') : null, hasNum ? h('th', '번호') : null, h('th', '이름'),
        items.map(it => h('th.c.th-pick', { title: `${it.title || '활동'} — 누르면 이 활동을 넣을 학생을 한꺼번에 골라요`, tabindex: 0, role:'button', onclick: () => colPick(it), onkeydown: e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); colPick(it); } } }, h('span.th-no', String(st.items.indexOf(it) + 1)), h('span.th-t', it.title || '활동'), h('span.th-n', nIn(it)))),
        h('th', '개인 문장'), h('th', { title:`NEIS 한도 ${B(LIM * 3)}` }, 'Byte'), h('th', ''))),
      tbody)));
    root.appendChild(h('div.row', { style:{ marginTop:'16px' } }, h('span.spacer'), h('button.btn.primary', { onclick: () => nav({ t:'result' }) }, '다음: ③ 완성 문장 →')));
  }
  /* 활동 하나를 넣을 학생만 한꺼번에 고르기 (표의 활동 이름을 누르면 열려요)
     예: 5번 활동은 다섯 명만 → [모두 빼기]를 누르고 그 다섯 명만 체크. 체크한 학생은 표현을 골고루 받고(이미 고른 표현은 그대로), 나머지는 ✕ */
  function nIn(it){ const n = grp.students.filter(s => ((s.picks || {})[it.id] || {}).v !== SKIP).length; return n === grp.students.length ? '' : `${n}명`; }
  function colPick(it){
    const vs = filled(it);
    const boxes = grp.students.map(s => ({ s, cb: h('input', { type:'checkbox', checked: ((s.picks || {})[it.id] || {}).v !== SKIP || undefined }) }));
    const count = h('b');
    // 학생마다: 지금 들어가 있는 활동(번호+표현 글자)과, 체크한 대로 넣었을 때의 분량
    const others = itemsFor(st, grp);
    const longest = Math.max(0, ...vs.map(v => neisBytes(SGB.endDot(v.text)) + 1));
    const paintInfo = b => {
      if(!b.info) return;
      const tags = others.map(o => {
        const p = (b.s.picks || {})[o.id] || {}, k = o.vars.findIndex(v => v.id === p.v), me = o === it;
        const on = me ? b.cb.checked : k >= 0;
        if(!on) return null;
        return h('span' + (me ? '.me' : ''), `${st.items.indexOf(o) + 1}${k >= 0 ? letter(k) : ''}`);
      }).filter(Boolean);
      const had = vs.some(v => v.id === ((b.s.picks || {})[it.id] || {}).v);
      let bytes = neisBytes(compose(st, b.s));
      if(b.cb.checked && !had) bytes += longest;                                    // 새로 넣으면 늘어날 만큼(가장 긴 표현 기준)
      if(!b.cb.checked && had) bytes -= neisBytes(SGB.endDot(vs.find(v => v.id === b.s.picks[it.id].v).text)) + 1;
      clear(b.info).append(...(tags.length ? tags : [h('span', '없음')]), h('i' + (bytes > LIM * 3 ? '.over' : ''), `${b.cb.checked && !had ? '약 ' : ''}${Math.max(0, bytes).toLocaleString()} B`));
    };
    const upd = () => { count.textContent = `${boxes.filter(b => b.cb.checked).length} / ${boxes.length}명에게 넣기`; boxes.forEach(paintInfo); };
    boxes.forEach(b => b.cb.addEventListener('change', upd));
    const all = on => { boxes.forEach(b => b.cb.checked = on); upd(); };
    upd();
    const no = st.items.indexOf(it) + 1, hasCls = grp.students.some(s => s.cls);
    modal(`${no}. ${it.title || '활동'} — 넣을 학생 고르기`, h('div',
      h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, '이 활동을 넣을 학생만 체크해 주세요. 체크한 학생은 표현을 골고루 받고(이미 고른 표현은 그대로), 체크를 뺀 학생은 이 활동이 빠져요(✕).'),
      h('div.row', { style:{ gap:'8px', marginBottom:'8px' } }, count, h('span.spacer'),
        h('button.btn.sm', { type:'button', onclick: () => all(true) }, '모두 넣기'),
        h('button.btn.sm', { type:'button', onclick: () => all(false) }, '모두 빼기')),
      h('div', { style:{ maxHeight:'44vh', overflow:'auto', borderTop:'1px solid var(--hair)', display:'grid', gridTemplateColumns:'repeat(auto-fill, minmax(210px, 1fr))' } },
        boxes.map(b => h('label', { style:{ display:'flex', gap:'8px', alignItems:'flex-start', padding:'7px 6px', borderBottom:'1px solid var(--hair-soft)', cursor:'pointer', fontSize:'14px' } }, b.cb,
          h('span', { style:{ minWidth:0 } }, `${hasCls && b.s.cls ? b.s.cls + '반 ' : ''}${numTxt(b.s.num) ? numTxt(b.s.num) + '번 ' : ''}${b.s.name}`, b.info = h('span.col-have'))))),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:'8px 0 0' } }, '이름 아래는 그 학생에게 지금 들어가 있는 활동이에요 (활동 번호와 고른 표현). 굵은 것이 지금 고르는 활동, 숫자는 체크한 대로 넣었을 때의 분량이에요.')),
      [{ label:'이 묶음에서 칸 숨기기', run: () => { const all2 = st.items.filter(x => filled(x).length); if(itemsFor(st, grp).length <= 1){ toast('활동을 하나는 남겨 주세요'); return false; } grp.off = all2.filter(x => (grp.off || []).includes(x.id) || x === it).map(x => x.id); S.save(); V.rerender(true); toast(`「${it.title || '활동'}」을 이 묶음에서 뺐어요`); } },
       { spacer: true }, { label:'취소' },
       { label:'적용', primary: true, run: () => {
         const used = new Map(vs.map(v => [v.id, 0]));
         boxes.forEach(b => { const p = (b.s.picks || {})[it.id]; if(b.cb.checked && p && used.has(p.v)) used.set(p.v, used.get(p.v) + 1); });
         let nOn = 0;
         for(const b of boxes){
           b.s.picks = b.s.picks || {};
           const p = b.s.picks[it.id] = b.s.picks[it.id] || { v:'', add:'' };
           if(!b.cb.checked){ p.v = SKIP; continue; }
           nOn++;
           if(used.has(p.v)) continue;   // 이미 고른 표현은 그대로
           const best = vs.slice().sort((x, y) => used.get(x.id) - used.get(y.id))[0];
           p.v = best ? best.id : ''; if(best) used.set(best.id, used.get(best.id) + 1);
         }
         S.save(); V.rerender(true); toast(`${no}번 활동을 ${nOn}명에게 넣었어요`);
       } }]);
    upd();   // 창이 만들어진 뒤 학생별 현황 그리기
  }
  function ownCount(s){ return [s.pre, s.post].concat(Object.values(s.picks || {}).map(p => p.add)).filter(x => String(x || '').trim()).length; }

  /* 학생 한 명: 앞·뒤 개인 문장, 활동별 추가기록 */
  function personal(s, items, after){
    const prev = h('p.own-prev'), meter = h('div.meter-txt'), lint = h('div.lint', { style:{ padding:'0' } });
    const ordTxt = h('span', { style:{ fontSize:'12.5px', color:'var(--steel)' } });
    const orderedIds = () => ordered(st, s).filter(x => items.includes(x)).map(x => x.id);
    const show = () => {
      ordTxt.textContent = isMoved(st, s) ? '지금 순서: ' + orderText(st, s).join(' → ') : '';
      clear(prev);
      const ps = parts(st, s);
      ps.forEach((x, i) => { if(i) prev.appendChild(document.createTextNode(' ')); prev.appendChild(x.own ? h('mark.own', x.t) : h('span', x.t)); });
      if(!ps.length) prev.appendChild(h('span.muted', '표현을 고르거나 개인 문장을 적으면 여기 모여요.'));
      const t = compose(st, s), b = neisBytes(t);
      clear(meter).append(h('span', { style:{ color: b > LIM * 3 ? 'var(--err)' : 'var(--ink)', fontWeight: 700 } }, `${b.toLocaleString()} / ${(LIM * 3).toLocaleString()} Byte`), h('span', `한글 약 ${Math.ceil(b / 3)}자`));
      clear(lint);
      SGB.add(lint, [E.lint(t, st.area, { limitChars: LIM }).filter(x => x.level === 'stop').map(x => h('div.lint-item', h('span.tag.stop', '입력 불가'), h('div', h('q', x.hit), h('small', x.why))))]);
      after && after();
    };
    const area = (v, ph, on) => { const ta = h('textarea', { rows: 2, placeholder: ph }); ta.value = v || ''; ta.addEventListener('input', () => { on(ta.value); saveSoon(); show(); }); return ta; };
    // 반·번호·이름 고치기 (잘못 읽힌 명단 바로잡기)
    const oldKey = draftKey(st, s);
    const clsIn = h('input', { type:'number', min: 1, max: 40, value: s.cls, placeholder:'반', 'aria-label':'반' });
    const numIn = h('input', { type:'number', min: 1, max: 99, value: numTxt(s.num), placeholder:'없음', 'aria-label':'번호' });
    const nameIn = h('input', { type:'text', value: s.name, 'aria-label':'이름' });
    const idRow = h('div.own-id',
      h('label', h('span', '반'), clsIn), h('label', h('span', '번호'), numIn), h('label.grow', h('span', '이름'), nameIn),
      h('button.btn.ghost.sm', { type:'button', onclick: async () => {
        if(!(await confirmBox('학생 빼기', `${who(s)} ${s.name}을 이 묶음에서 뺄까요? 고른 표현과 개인 문장도 함께 지워져요. ④에 들어간 글은 남아요.`, '빼기'))) return;
        grp.students = grp.students.filter(x => x !== s); S.save(); m.close(); V.rerender(true);
      } }, '이 학생 빼기'));
    const applyId = () => {
      const c = clsIn.value === '' ? '' : Math.round(+clsIn.value), nmv = nameIn.value.replace(/\s/g, '');
      // 번호를 비워 두면 번호 없는 학생 (안에서 쓰는 임시 번호는 그대로)
      const n = numIn.value.trim() === '' ? (numTxt(s.num) ? SGB.autoNum(st.area, [{ cls: c, num: 0, name: nmv }])[0].num : s.num) : Math.round(+numIn.value);
      if(!(n >= 1) || (numIn.value.trim() !== '' && n > 99) || !nmv || (c !== '' && !(c >= 1 && c <= 40))){ toast('반(1~40)·이름을 확인해 주세요 (번호는 1~99, 없으면 비워 두기)'); return false; }
      s.cls = c; s.num = n; s.name = nmv;
      const nk = draftKey(st, s), b = S.d.drafts[st.area] || {};
      if(nk !== oldKey && b[oldKey] && !b[nk]){ b[nk] = b[oldKey]; delete b[oldKey]; if(b[nk].who) b[nk].who = { cls: c, num: n, name: nmv }; }
      return true;
    };
    const body = h('div.own-box',
      idRow,
      h('label.f', h('div.lab', h('b', '앞쪽 개인 문장'), h('span.ask', '모든 표현 앞에 들어가요')), area(s.pre, '예) 실험 도구를 미리 점검하고 모둠원에게 역할을 제안함.', v => s.pre = v)),
      items.length > 1 ? h('div.row', { style:{ gap:'8px', margin:'4px 0 10px' } }, h('span.bank-cap', '활동을 잇는 순서'),
        h('button.btn.sm', { type:'button', onclick: () => { const ids = items.map(x => x.id); let o = shuffle(ids, Math.random); for(let k = 0; k < 6 && o.join() === orderedIds().join(); k++) o = shuffle(ids, Math.random); s.order = o; S.save(); show(); } }, '이 학생만 섞기'),
        h('button.btn.ghost.sm', { type:'button', onclick: () => { delete s.order; S.save(); show(); } }, '원래대로'),
        ordTxt) : null,
      h('div.own-items', items.map(it => {
        s.picks = s.picks || {};
        const p = s.picks[it.id] = s.picks[it.id] || { v:'', add:'' };
        const txt = h('div.own-var');
        const draw = () => { const v = it.vars.find(x => x.id === p.v); clear(txt).append(v ? v.text : p.v === SKIP ? '✕ 이 활동은 넣지 않음' : '— 아직 고르지 않음'); txt.classList.toggle('muted', !v); };
        const sel = h('select.pick', { onchange: e => { p.v = e.target.value; S.save(); draw(); show(); } }, h('option', { value:'' }, '—'),
          it.vars.map((v, k) => String(v.text || '').trim() ? h('option', { value: v.id, selected: v.id === p.v || undefined }, letter(k)) : null),
          h('option', { value: SKIP, selected: p.v === SKIP || undefined }, '✕'));
        draw();
        const addIn = h('input', { type:'text', value: p.add || '', placeholder:'이 활동 뒤에 덧붙일 내용 (추가기록)' });
        addIn.addEventListener('input', () => { p.add = addIn.value; saveSoon(); show(); });
        return h('div.own-item', h('div.own-item-h', h('b', `${st.items.indexOf(it) + 1}. ${it.title || '활동'}`), sel), txt, addIn);
      })),
      h('label.f', { style:{ marginTop:'14px' } }, h('div.lab', h('b', '뒤쪽 개인 문장'), h('span.ask', '모든 표현 뒤에 들어가요')), area(s.post, '예) 실험 결과가 예상과 다르자 원인을 끝까지 찾아 보고서를 보완함.', v => s.post = v)),
      h('div.own-paper', h('div.own-paper-h', h('b', '완성 문장 미리보기'), h('span', h('mark.own', '개인 문장'), ' 표시')), prev, meter, lint));
    show();
    const m = modal(`${who(s)} ${s.name}`, body, [{ label:'완료', primary: true, run: () => { if(!applyId()) return false; S.save(); V.rerender(true); } }]);
  }

  /* ── 3. 완성 문장 */
  function resultTab(){
    root.appendChild(groupBar());
    if(!grp){ root.appendChild(h('div.empty', h('b', '학생 묶음이 없어요'), h('button.btn.primary', { onclick: addGroup }, '+ 학생 묶음 추가'))); return; }
    V.bankSync();
    const all = bankTexts(), bucket = S.d.drafts[st.area] || {};
    const rows = grp.students.map(s => {
      const t = compose(st, s), key = draftKey(st, s), e = all.get(st.area + '§' + key), dr = bucket[key];
      const cur = dr ? String(dr.text || '') : '';
      const state = !t ? '' : dr && dr.bankOff ? 'off' : cur && e && cur === e.text ? 'in' : cur.trim() ? 'edited' : '';
      return { s, t, b: neisBytes(t), key, full: e ? e.text : t, state };
    });
    const dm = dupMap(st, grp);
    const done = rows.filter(r => r.t).length, over = rows.filter(r => r.b > LIM * 3).length;
    const edited = rows.filter(r => r.state === 'edited' || r.state === 'off');
    const stat = (v, l, c) => h('div.card.stat-card', h('div.stat', h('b', { style: c ? { color: c } : null }, v), h('span', l)));
    root.appendChild(h('div.grid.g4', { style:{ marginBottom:'18px' } },
      stat(grp.students.length, '학생'), stat(done, '문장이 생긴 학생'),
      stat(dm.size, '같은 문장인 학생', dm.size ? 'var(--err)' : null), stat(over, `${B(LIM * 3)} 넘은 학생`, over ? 'var(--err)' : null)));
    if(dm.size) root.appendChild(h('div.callout.warn', h('div', h('p', h('b', '완성 문장이 똑같은 학생이 있어요. '), '같은 내용을 여러 학생에게 그대로 넣으면 개별적 특성이 드러나지 않아요. [② 학생별 고르기]에서 표현을 바꾸거나 개인 문장을 넣어 주세요.'))));
    root.appendChild(h('div.callout.info', h('span.ic', 'ⓘ'), h('div', h('p',
      h('b', '여기 문장은 ④ 한 명씩 쓰기와 [내가 쓴 글]에 자동으로 들어가요. '),
      '②에서 표현을 바꾸면 함께 바뀌어요. ④에서 선생님이 직접 고친 학생은 고친 글을 그대로 둬요.'))));
    root.appendChild(h('div.bank-tools',
      edited.length ? h('button.btn.primary.sm', { onclick: () => overwrite(edited) }, `④에서 고치거나 지운 ${edited.length}명도 이 문장으로…`) : null,
      h('button.btn.sm', { onclick: () => copyText(rows.map(r => [r.s.cls, numTxt(r.s.num), r.s.name, r.t].join('\t')).join('\n')) }, '표 전체 복사 (엑셀에 붙여넣기)'),
      h('button.btn.sm', { onclick: () => exportCsv(rows) }, '엑셀용 내려받기'),
      h('span.spacer'),
      h('span.bank-legend', h('mark.own', '개인 문장'), ' = 앞·뒤 개인 문장과 추가기록')));
    const hasCls = rows.some(r => r.s.cls !== '' && r.s.cls != null), hasNum = rows.some(r => numTxt(r.s.num));
    root.appendChild(h('div.tbl-wrap', { style:{ maxHeight:'none' } }, h('table.tbl.result-tbl',
      h('thead', h('tr', h('th', '순'), hasCls ? h('th', '반') : null, hasNum ? h('th', '번호') : null, h('th', '이름'), h('th', '완성 문장'), h('th', '분량'), h('th', '④'), h('th', ''))),
      h('tbody', rows.map((r, no) => {
        const ps = parts(st, r.s);
        const same = dm.get(r.s.id);
        const ls = r.t ? E.lint(r.t, st.area, { limitChars: LIM }).filter(x => x.level === 'stop') : [];
        return h('tr' + (same ? '.dup' : ''),
          h('td.num.seq', no + 1), hasCls ? h('td.num', r.s.cls) : null, hasNum ? h('td.num', numTxt(r.s.num)) : null, h('td.nm', r.s.name),
          h('td.txt', ps.length ? ps.map((x, i) => [i ? ' ' : null, x.own ? h('mark.own', x.t) : h('span', x.t)]) : h('span.muted', '(아직 고른 표현이 없어요)'),
            r.full !== r.t && r.t ? h('div.res-flags', h('span.tag.gray', { title: r.full }, '다른 묶음 문장과 이어져 ④에 들어가요')) : null,
            same || ls.length ? h('div.res-flags', same ? h('span.tag.stop', same.map(whoName).join(', ') + '과 같음') : null, ls.map(x => h('span.tag.stop', { title: x.why }, '입력 불가 · ' + x.hit))) : null),
          h('td.len' + (r.b > LIM * 3 ? '.over' : ''), r.t ? `${r.b.toLocaleString()} / ${(LIM * 3).toLocaleString()}` : ''),
          h('td.state', r.state === 'in' ? h('span.tag.ok', '들어감') : r.state === 'edited' ? h('span.tag.check', { title:'④에서 선생님이 고친 글이 있어서 그대로 뒀어요' }, '④에서 고침') : r.state === 'off' ? h('span.tag.gray', { title:'④나 [내가 쓴 글]에서 지워서 넣지 않아요' }, '지움') : ''),
          h('td.acts', r.t ? h('button.btn.sm', { onclick: () => copyText(r.t) }, '복사') : null,
            h('button.btn.ghost.sm', { onclick: () => SGB.go('write-' + st.area, { t:'write', s: sidOf(r.s), subj: st.subj || undefined }) }, '④ 열기')));
      })))));
  }
  /* ④에서 고친 학생에게도 이 문장 넣기 */
  function overwrite(rows){
    const bucket = S.d.drafts[st.area] = S.d.drafts[st.area] || {};
    let how = 'replace';
    const seg = h('div.seg', [['replace', '이 문장으로 바꾸기'], ['append', '고친 글 뒤에 붙이기']].map(([k, l]) => h('button' + (k === how ? '.on' : ''), { onclick: e => { how = k; Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); } }, l)));
    modal(`④에서 고치거나 지운 ${rows.length}명`, h('div',
      h('p', { style:{ marginTop:0, color:'var(--slate)' } }, '이 학생들은 ④ 한 명씩 쓰기에서 선생님이 글을 고치거나 지워서 자동으로 바꾸지 않았어요.'),
      h('p', { style:{ fontSize:'13.5px' } }, rows.map(r => `${who(r.s)} ${r.s.name}`).join(', ')),
      seg),
      [{ label:'취소' }, { label:'넣기', primary: true, run: () => {
        const at = new Date().toISOString();
        for(const r of rows){
          const dr = bucket[r.key] = bucket[r.key] || blankDraft();
          delete dr.bankOff;
          if(how === 'replace'){ dr.text = r.full; dr.fromBank = r.full; }
          else dr.text = SGB.joinSentences([dr.text, r.full]);
          dr.at = at; dr.checks = {};
        }
        S.save(); toast(`${rows.length}명의 ④ 완성 문장에 넣었어요`); V.rerender(true);
      } }]);
  }
  function exportCsv(rows){
    const q = s => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const lines = [['순', '반', '번호', '이름', '문장', 'Byte', '글자수(한글 환산)'].map(q).join(',')];
    for(const [i, r] of rows.entries()) lines.push([i + 1, r.s.cls, numTxt(r.s.num), r.s.name, r.t, r.b, Math.ceil(r.b / 3)].map(q).join(','));
    download(`문장은행_${setLabel(st).replace(/[\\/:*?"<>|\s]+/g, '_')}_${grp.name.replace(/[\\/:*?"<>|\s]+/g, '_')}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
  }
};

/* 처음 안내 */
function intro(){
  return h('div.bank-intro',
    h('div.how3',
      h('div.how', h('span.how-n', '1'), h('b', '활동마다 표현을 여러 개'), h('p', '한 활동을 A, B, C… 처럼 서로 다른 말로 써 둬요. AI가 다른 표현을 만들어 주고, 너무 비슷한 표현은 표시해 줘요.')),
      h('div.how', h('span.how-n', '2'), h('b', '학생마다 다르게 고르기'), h('p', '학생 칸에서 글자만 고르면 돼요. [골고루 채우기]를 누르면 같은 조합이 생기지 않게 나눠 줘요.')),
      h('div.how', h('span.how-n', '3'), h('b', '그 학생만의 문장 붙이기'), h('p', '앞·뒤 개인 문장과 활동별 추가기록을 붙여 완성해요. 똑같은 문장인 학생은 빨갛게 알려 줘요.'))),
    h('div.form-pic', { 'aria-hidden':'true' },
      h('div.fp-row.fp-h', h('span', '번호'), h('span', '앞쪽 개인'), h('span', '1. 광합성 실험'), h('span', '추가기록'), h('span', '2. 수업 태도'), h('span', '뒤쪽 개인')),
      h('div.fp-row', h('span', '1'), h('span', '…'), h('span.fp-l', 'A'), h('span', ''), h('span.fp-l', 'C'), h('span', '…')),
      h('div.fp-row', h('span', '2'), h('span', ''), h('span.fp-l', 'B'), h('span', '…'), h('span.fp-l', 'A'), h('span', '')),
      h('div.fp-row', h('span', '3'), h('span', '…'), h('span.fp-l', 'D'), h('span', ''), h('span.fp-l', 'B'), h('span', '…'))),
    h('p.bank-note', '학교에서 쓰던 엑셀 입력 양식(성취기준 시트의 A~P 표현, 반별 시트의 글자 고르기)을 그대로 불러올 수도 있어요.'),
    h('div.row', { style:{ marginTop:'18px', gap:'10px' } },
      h('button.btn.primary', { onclick: () => editSet(null) }, `+ ${areaName(EMB || 'seteuk')} 문장 묶음 만들기`),
      h('button.btn', { onclick: importFlow }, '엑셀 입력 양식 불러오기'),
      h('span.spacer'),
      h('a', { href:'#write-' + (EMB || 'seteuk'), onclick: e => { e.preventDefault(); SGB.go('write-' + (EMB || 'seteuk'), { t:'write' }); } }, '같은 활동이 없으면 ④ 한 명씩 쓰기 →')));
}

/* ── ②에서 만든 문장 → ④ 한 명씩 쓰기 · 내가 쓴 글 (자동으로 이어짐)
   학생 한 명(영역·과목별)의 문장 = 그 학생이 들어 있는 묶음들의 완성 문장을 차례로 이은 것.
   ④에서 손대지 않은 글(비어 있거나 지난번에 넣은 그대로)만 새 문장으로 바꾸고, 선생님이 고친 글은 그대로 둬요. */
function bankTexts(){
  const m = new Map();
  for(const st of sets()) for(const g of st.groups) for(const s of g.students){
    const key = draftKey(st, s), id = st.area + '§' + key;
    let e = m.get(id);
    if(!e){ e = { area: st.area, key, parts: [], who: rosterOf(s) ? null : { cls: s.cls === '' ? '' : +s.cls, num: +s.num, name: s.name } }; m.set(id, e); }
    const t = compose(st, s);
    if(t && !e.parts.includes(t)) e.parts.push(t);
  }
  for(const e of m.values()) e.text = SGB.joinSentences(e.parts);
  return m;
}
V.bankSync = function(){
  const d = S.d; let n = 0;
  // 학생은 늘 반·번호 오름차순으로
  for(const st of sets()) for(const g of st.groups || []) if((g.students || []).some((s, i, L) => i && SGB.byNum(L[i - 1], s) > 0)){ g.students.sort(SGB.byNum); n++; }
  for(const e of bankTexts().values()){
    const b = d.drafts[e.area] = d.drafts[e.area] || {};
    let dr = b[e.key];
    if(!dr){ if(!e.text) continue; dr = b[e.key] = blankDraft(); n++; }
    if(e.who && JSON.stringify(dr.who) !== JSON.stringify(e.who)){ dr.who = e.who; n++; }
    if(dr.bankOff) continue;   // ④나 [내가 쓴 글]에서 지운 글은 다시 채우지 않아요
    const cur = String(dr.text || '');
    if(e.text && cur === e.text && dr.fromBank !== e.text){ dr.fromBank = e.text; n++; }   // 예전에 [보내기]로 넣은 그대로인 글도 ②를 따라가게
    const untouched = !cur.trim() || cur === dr.fromBank;
    if(untouched && cur !== e.text){ dr.text = e.text; dr.at = new Date().toISOString(); n++; }
    if(untouched && dr.fromBank !== e.text){ dr.fromBank = e.text; n++; }
  }
  if(n) S.save();
  return n;
};
/* ④에서 쓰는 도우미: 이 학생(sid)의 ② 문장 */
V.bankFor = function(area, sid, subj){
  const out = [];
  for(const st of sets()){
    if(st.area !== area || (area === 'seteuk' && st.subj !== subj)) continue;
    for(const g of st.groups) for(const s of g.students){
      if(sidOf(s) !== String(sid)) continue;
      const t = compose(st, s); if(t) out.push({ set: st, group: g, student: s, text: t });
    }
  }
  return out;
};
/* ④ 학생 목록에 넣을 ② 학생. all이면 우리 반 명렬표와 겹치는 학생도 (교과 세특·동아리는 명렬표를 쓰지 않아서) */
V.bankPeople = function(area, subj, all){
  const out = new Map();
  for(const st of sets()){
    if(st.area !== area || (area === 'seteuk' && st.subj !== subj)) continue;
    for(const g of st.groups) for(const s of g.students){
      const r = rosterOf(s);
      if(r && !all) continue;
      const sid = sidOf(s);
      if(!out.has(sid)) out.set(sid, r ? { sid, cls: S.d.settings.cls, num: r.num, name: r.name, home: true } : { sid, cls: s.cls === '' ? '' : +s.cls, num: +s.num, name: s.name });
    }
  }
  return [...out.values()];
};
/* 이 학생이 들어 있는 ② 묶음 수 */
V.bankGroupCount = function(area, subj, sid){
  let n = 0;
  for(const st of sets()){
    if(st.area !== area || (area === 'seteuk' && st.subj !== subj)) continue;
    for(const g of st.groups) if(g.students.some(s => sidOf(s) === String(sid))) n++;
  }
  return n;
};
/* 학생을 이 영역(세특은 과목)에서 통째로 빼기: ② 묶음에서 빼고 ④ 글도 지움 */
V.bankRemovePerson = function(area, subj, sid){
  for(const st of sets()){
    if(st.area !== area || (area === 'seteuk' && st.subj !== subj)) continue;
    for(const g of st.groups) g.students = g.students.filter(s => sidOf(s) !== String(sid));
  }
  const b = S.d.drafts[area] || {};
  delete b[area === 'seteuk' ? `${sid}|${subj}` : String(sid)];
  S.save();
};
V.bankSid = sidOf;
/* 이 글이 ②에서 오는 글인지 (지울 때 다시 채워지지 않게 표시하려고) */
V.bankHas = (area, key) => { const e = bankTexts().get(area + '§' + key); return !!(e && e.text); };
V.bankBlank = blankDraft;
V.bankSetLabel = setLabel;
V.bankSets = (area, subj) => setsOf(area).filter(s => area !== 'seteuk' || !subj || s.subj === subj);
V.bankReadForm = readForm;
})();
