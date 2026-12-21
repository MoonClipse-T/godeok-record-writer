/* 내가 쓴 글 — 한눈에 보기 · 통째로 고치기 · 지우기 · 낱말 찾아 바꾸기 · 맞춤법 검사 */
(function(){
'use strict';
const { S, h, clear, toast, modal, confirmBox, copyText, neisBytes, highlight } = SGB;
const E = SGB_ENGINE, SP = SGB_SPELL;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

let undo = null;   // { msg, restore, at } — 방금 한 일 되돌리기 (이 탭에서만)
document.addEventListener('sgb:undo', () => { undo = null; });   // Ctrl+Z로 되돌렸으면 띠는 닫아요

/* 문장 수 세기 (마침표·물음표·느낌표 기준) */
const countSentences = t => String(t || '').split(/(?<=[.!?。])\s+/).filter(x => x.trim()).length;

/* 쓴 글 모으기 */
const blank = () => ({ fields:{}, subj:{}, officer:[], checks:{}, text:'', notes:'' });
/* term: 0 = 1·2학기 통합(기본), 1 · 2 = 그 학기 예시문만 */
function collect(term){
  const d = S.d, items = [];
  const commons = {};
  if(V.bankSync) V.bankSync();   // ② 학생별 고르기에서 만든 문장도 여기 모이게
  // 자율·자치 / 진로: [문장 배정]으로 들어간 공통 예시문 + 개인 문장을 학생별로 한 글로
  const ownFirst = d.settings.ownFirst !== false;
  for(const area of ['jayul', 'career']){
    let R = null;
    try{ R = E.assign(area, 0); }catch(e){}
    commons[area] = R;
    if(!R) continue;
    const bucket = d.drafts[area] || {};
    for(const row of R.rows){
      const key = String(row.student.num), dr = bucket[key];
      const own = dr ? String(dr.text || '') : '';
      const parts = [1, 2].filter(t => (!term || t === term) && row.commons[t]).map(t => ({ t, text: row.commons[t] }));
      const common = SGB.joinSentences(parts.map(x => x.text));
      if(!own.trim() && !common) continue;
      items.push({ id: area + '§' + key, area, key, dr: dr || blank(), unsaved: !dr, sid: key, num: row.student.num, cls: '', name: row.student.name, subj: '',
        lim: window.LIMITS[area].chars, common, parts, row, ownFirst });
    }
  }
  for(const area of Object.keys(window.AREAS)){
    const bucket = d.drafts[area] || {};
    for(const [key, dr] of Object.entries(bucket)){
      if(!dr || !String(dr.text || '').trim()) continue;
      if(items.some(it => it.area === area && it.key === key)) continue;   // 위에서 이미 모음
      const [sid, subj] = area === 'seteuk' ? key.split('|') : [key, ''];
      // sid: 우리 반은 "4", 다른 반은 "9-4"
      const other = sid.includes('-');
      const num = sid === '_' ? null : other ? +sid.split('-')[1] : +sid;
      const cls = other ? (+sid.split('-')[0] || '') : '';
      const st = num === null ? null : other ? (dr.who || null) : d.students.find(s => s.num === num);
      const lim = window.LIMITS[area].chars;
      items.push({ id: area + '§' + key, area, key, dr, sid, num, cls, name: st ? st.name : '', subj: subj || '', lim });
    }
  }
  // 다른 반 학생이 섞여 있으면 우리 반 학생에게도 반을 붙여 보여요
  if(items.some(it => it.cls)) items.forEach(it => { if(it.num !== null && !it.cls && !it.sid.includes('-') && d.settings.cls) it.cls = d.settings.cls; });
  // ② 학생별 고르기의 학생 묶음(1학년·2학년 등)별로 나눠 볼 수 있게
  const gmap = V.bankGroupsOf ? V.bankGroupsOf() : new Map();
  items.forEach(it => { it.grp = gmap.get(it.id) || ''; });
  const order = Object.keys(window.AREAS);
  items.sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area) || a.subj.localeCompare(b.subj, 'ko') || a.grp.localeCompare(b.grp, 'ko', { numeric: true }) || (a.num === null) - (b.num === null) || (+a.cls || 0) - (+b.cls || 0) || (a.num || 0) - (b.num || 0));
  return items;
}
const who = it => it.num === null ? '연습 (학생 없음)' : `${it.cls ? it.cls + '반 ' : ''}${SGB.numTxt(it.num) ? it.num + '번' : ''}${it.name ? ' ' + it.name : ''}`.replace(/\s+/g, ' ').trim();
/* 학생부에 들어갈 글 전체 (자율·자치 / 진로는 개인 문장 + 공통 예시문) */
const full = it => it.common ? SGB.joinSentences(it.ownFirst ? [it.dr.text, it.common] : [it.common, it.dr.text]) : String(it.dr.text || '');
const stopCount = it => E.lint(full(it), it.area, { limitChars: it.lim }).filter(x => x.level === 'stop').length;

V.mine = function(root, params){
  const d = S.d;
  const term = params.tm === '1' || params.tm === '2' ? +params.tm : 0;
  const items = collect(term);
  let area = params.a && (params.a === 'all' || window.AREAS[params.a]) ? params.a : 'all';
  let q = params.q || '';
  const grps = [...new Set(items.map(it => it.grp))].sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, 'ko', { numeric: true }));
  let grp = grps.length > 1 && grps.includes(params.g) ? params.g : null;   // null = 모든 묶음
  let sel = items.find(it => it.id === params.sel) || null;
  const keep = p => SGB.setParams(p);

  root.appendChild(V.pageHead('모아 보기', '내가 쓴 글',
    '영역마다 쓴 글을 한눈에 보고, 고치거나 지울 수 있어요. 여기서 고친 내용은 ④ 한 명씩 쓰기에도 그대로 반영돼요.'));

  // 되돌리기 띠
  if(undo && Date.now() - undo.at < 10 * 60 * 1000){
    root.appendChild(h('div.undo-bar', h('span', undo.msg), h('span.spacer'),
      h('button.btn.sm.on-dark', { onclick: () => { undo.restore(); undo = null; S.save(); toast('되돌렸어요'); V.rerender(true); } }, '되돌리기'),
      h('button.btn.ghost.sm', { 'aria-label':'닫기', onclick: e => { undo = null; e.currentTarget.parentNode.remove(); } }, '✕')));
  }

  if(!items.length){
    root.appendChild(h('div.empty', h('b', '아직 쓴 글이 없어요'), '작성 화면에서 문장을 쓰면 여기에 모여요.',
      h('div.row', { style:{ justifyContent:'center', marginTop:'16px' } }, h('a.btn.primary', { href:'#write-seteuk' }, '세특 쓰러 가기'))));
    return;
  }

  // 영역 탭
  const count = a => items.filter(it => a === 'all' || it.area === a).length;
  root.appendChild(h('div.tabs', [['all', '전체']].concat(Object.values(window.AREAS).map(A => [A.key, A.name])).filter(([k]) => k === 'all' || count(k))
    .map(([k, l]) => h('button' + (k === area ? '.on' : ''), { onclick: () => { keep({ a: k }); V.rerender(true); } }, l, h('span.tab-n', String(count(k)))))));

  // 자율·자치 / 진로: 학기 고르기 (특기사항은 학년 단위라 통합이 기본)
  if(['all', 'jayul', 'career'].includes(area) && ['jayul', 'career'].some(a => E.activitiesFor(a, 0).some(x => x.sentences.length)))
    root.appendChild(h('div.row', { style:{ gap:'8px', margin:'0 0 14px', alignItems:'center' } },
      h('span.bank-cap', area === 'all' ? '자율·진로 예시문' : '예시문'),
      V.termSeg(term, t => { keep({ tm: t === 'all' ? '' : String(t) }); V.rerender(true); }),
      term ? h('span', { style:{ fontSize:'12.5px', color:'var(--steel)' } }, `${term}학기 예시문만 보여요. 분량 한도는 1·2학기를 합쳐 500자예요.`) : null));

  // 학생 묶음 고르기 (1학년 · 2학년처럼 묶음이 둘 이상일 때)
  if(grps.length > 1){
    const inArea = g => items.filter(it => (area === 'all' || it.area === area) && (g === null || it.grp === g)).length;
    root.appendChild(h('div.row', { style:{ gap:'8px', margin:'0 0 14px', alignItems:'center' } },
      h('span.bank-cap', '학생 묶음'),
      h('div.seg', [[null, '모두']].concat(grps.map(g => [g, g || '묶음 없음'])).filter(([g]) => g === null || inArea(g)).map(([g, l]) =>
        h('button' + (g === grp ? '.on' : ''), { onclick: () => { keep({ g: g === null ? '*' : g }); V.rerender(true); } }, `${l} · ${inArea(g)}`)))));
  }

  // 찾아 바꾸기
  const findIn = h('input', { type:'text', value: q, placeholder:'찾을 낱말', 'aria-label':'찾을 낱말' });
  const repIn = h('input', { type:'text', placeholder:'바꿀 말 (비우면 지움)', 'aria-label':'바꿀 말' });
  const hits = h('span.find-n');
  root.appendChild(h('div.find-bar',
    h('div.find-f', h('span.find-lab', '찾기'), findIn),
    h('div.find-f', h('span.find-lab', '바꾸기'), repIn),
    h('button.btn.sm', { onclick: () => replaceAll() }, '보이는 글에서 모두 바꾸기'),
    hits,
    h('span.spacer'),
    h('button.btn.ghost.sm', { onclick: () => copyList() }, '보이는 글 모두 복사')));

  const listEl = h('div.mine-list');
  const editEl = h('div.mine-edit');
  root.appendChild(h('div.mine', listEl, editEl));

  const rows = new Map();
  function visible(){ return items.filter(it => (area === 'all' || it.area === area) && (grp === null || it.grp === grp) && (!q || full(it).includes(q))); }
  function occ(t){ if(!q) return 0; let n = 0, i = -1; while((i = t.indexOf(q, i + 1)) >= 0) n++; return n; }
  function drawList(){
    clear(listEl); rows.clear();
    const vis = visible();
    const total = vis.reduce((s, it) => s + occ(full(it)), 0);
    hits.textContent = q ? (total ? `${vis.length}개 글에서 ${total}곳` : '찾은 곳 없음') : '';
    if(!vis.length){ listEl.appendChild(h('div.empty', h('b', '조건에 맞는 글이 없어요'), q ? `‘${q}’이(가) 들어간 글이 없어요.` : '')); return; }
    let lastArea = '', lastGrp = null;
    for(const it of vis){
      if(area === 'all' && it.area !== lastArea){ lastArea = it.area; lastGrp = null; listEl.appendChild(h('div.mine-group', h('span.sq.' + window.AREAS[it.area].tint), window.AREAS[it.area].name)); }
      // 모든 묶음을 함께 볼 때는 묶음이 바뀌는 곳에 작은 제목
      if(grp === null && grps.length > 1 && it.grp !== lastGrp){ lastGrp = it.grp; listEl.appendChild(h('div.mine-group', { style:{ fontWeight:500, color:'var(--steel)', paddingLeft:'22px' } }, it.grp || '묶음 없음')); }
      const row = h('div.mine-item' + (sel && sel.id === it.id ? '.on' : ''), { tabindex: 0, role:'button', onclick: () => pick(it), onkeydown: e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); pick(it); } } });
      rows.set(it.id, () => fillRow(row, it));
      fillRow(row, it);
      listEl.appendChild(row);
    }
  }
  function fillRow(row, it){
    const t = full(it), b = neisBytes(t), L = it.lim * 3, stop = stopCount(it);
    clear(row).append(
      h('div.mine-meta',
        h('b', who(it)),
        it.subj ? h('span.tag.sky', it.subj) : null,
        it.common ? h('span.tag.gray', it.parts.map(x => x.t + '학기').join('·') + ' 예시문') : null,
        h('span.spacer'),
        stop ? h('span.tag.stop', `입력 불가 ${stop}`) : null,
        h('span.mine-bytes' + (b > L ? '.over' : ''), `${b.toLocaleString()} / ${L.toLocaleString()} B`)),
      h('p.mine-text', highlight(t, q)));
  }
  function pick(it){
    if(!sel || sel.id !== it.id) stack = [];
    sel = it; keep({ sel: it.id });
    drawList(); drawEditor();
    if(window.innerWidth < 1100) editEl.scrollIntoView({ behavior:'smooth', block:'start' });
  }

  /* ── 오른쪽: 고치기 창 */
  let stack = [];   // 이 글 안에서 되돌리기
  function drawEditor(){
    clear(editEl);
    if(!sel){
      editEl.appendChild(h('div.mine-placeholder', h('b', '고칠 글을 골라 주세요'), '왼쪽 목록에서 글을 누르면 여기서 고치고, 맞춤법을 검사하고, 지울 수 있어요.'));
      return;
    }
    const it = sel, dr = it.dr, A = window.AREAS[it.area];
    let tmr = null;
    const commit = (t, now) => {
      if(it.unsaved){ (d.drafts[it.area] = d.drafts[it.area] || {})[it.key] = dr; it.unsaved = false; }
      dr.text = t; dr.at = new Date().toISOString();
      clearTimeout(tmr);
      const go = () => { S.save(); meter(); const f = rows.get(it.id); if(f) f(); };
      if(now) go(); else tmr = setTimeout(go, 250);
    };
    const snap = () => { stack.push(dr.text); if(stack.length > 50) stack.shift(); undoBtn.disabled = false; };
    const undoBtn = h('button.btn.sm', { disabled: !stack.length || undefined, onclick: () => {
      if(!stack.length) return; commit(stack.pop(), true); drawBody(); undoBtn.disabled = !stack.length || undefined; } }, '되돌리기');
    const body = h('div.mine-body');
    const meterBar = h('i'), meterTxt = h('div.meter-txt'), lintSum = h('div.mine-lint');
    function meter(){
      const t = full(it), b = neisBytes(t), L = it.lim * 3, pct = L ? Math.min(100, b / L * 100) : 0;
      meterBar.style.width = pct + '%'; meterBar.className = b > L ? 'over' : pct > 90 ? 'near' : '';
      clear(meterTxt).append(h('span', { style:{ color: b > L ? 'var(--err)' : 'var(--ink)', fontWeight: 700 } }, `${it.common ? '전체 ' : ''}${b.toLocaleString()} / ${L.toLocaleString()} Byte`),
        h('span', `${t.length}자 (공백 포함) · 문장 ${countSentences(t)}개`));
      const ls = E.lint(t, it.area, { limitChars: it.lim });
      SGB.add(clear(lintSum), [ls.length
        ? ls.map(x => h('div.lint-item', h('span.tag.' + x.level, x.level === 'stop' ? '입력 불가' : '확인'), h('div', h('q', x.hit), h('small', x.why))))
        : h('div.lint-item', h('span.tag.ok', '통과'), h('div', '자동 점검에서 걸린 곳이 없어요.'))]);
    }
    function drawBody(){
      clear(body);
      const ta = h('textarea.result.mine-all' + (it.common ? '.mine-own' : ''), { value: dr.text, spellcheck:'true', lang:'ko', placeholder: it.common ? '개인 문장(임원·개인 특기사항)을 여기에 적어요. 비워 두면 공통 예시문만 들어가요.' : '' });
      let before = null;
      ta.addEventListener('focus', () => { before = dr.text; });
      ta.addEventListener('blur', () => { if(before !== null && before !== dr.text){ stack.push(before); undoBtn.disabled = false; } before = null; });
      ta.addEventListener('input', () => commit(ta.value));
      if(it.common){
        const cbox = h('div.mine-common',
          h('div.mine-common-h', h('b', '공통 예시문'), h('span', '② 문장 배정에서 넣은 문장이에요. ✕를 누르면 이 학생에게서만 빠져요'), h('span.spacer'),
            h('a', { href:'#write-' + it.area, onclick: e => { e.preventDefault(); SGB.go('write-' + it.area, { t:'assign', term: term || 'all' }); } }, '문장 배정 열기 →')),
          it.parts.map(x => h('p', V.itemList(it.area, it.row, { mark: true, term: x.t, paint: t => highlight(t, q) }))));
        const olab = h('div.mine-own-h', h('b', '개인 문장'), h('span', '임원·개인 특기사항 — 여기서 고치면 ③ 학생별 개인 문장에도 그대로 들어가요'));
        if(it.ownFirst) body.append(olab, ta, cbox); else body.append(cbox, olab, ta);
      }else body.appendChild(ta);
      meter();
    }
    const open = () => SGB.go('write-' + it.area, { t:'write', s: it.num === null ? '' : it.sid, subj: it.subj || undefined });
    editEl.appendChild(h('div.paper.mine-paper',
      h('div.paper-head', h('span.sq.' + A.tint), h('b', `${who(it)} · ${A.name}${it.subj ? ' · ' + it.subj : ''}`), h('span.spacer'), undoBtn),
      body,
      h('div.meter', h('div.meter-bar', meterBar), meterTxt),
      h('div.mine-actions',
        h('button.btn.primary.sm', { onclick: () => SP.open(() => dr.text, t => { snap(); commit(t, true); drawBody(); }) }, it.common ? '개인 문장 맞춤법 검사' : '맞춤법 검사'),
        h('button.btn.sm', { onclick: () => copyText(full(it)) }, it.common ? '전체 복사' : '복사'),
        h('button.btn.sm', { onclick: open }, '④ 한 명씩 쓰기에서 열기'),
        h('span.spacer'),
        h('button.btn.sm.danger', { onclick: () => del(it) }, '이 글 지우기')),
      h('details.mine-check', h('summary', '자동 점검 결과'), lintSum)));
    drawBody();
  }

  /* 지우기 */
  function del(it){
    if(it.common) return delCommon(it);
    const bucket = d.drafts[it.area];
    const label = `${who(it)} · ${window.AREAS[it.area].name}${it.subj ? ' · ' + it.subj : ''}`;
    const fromBank = !!(V.bankHas && V.bankHas(it.area, it.key));
    // 세특·동아리·행특에서 ②·④로 넣은 학생(세특은 우리 반 학생도)은 목록에서 통째로 뺄 수 있어요
    const canDrop = it.num !== null && ['seteuk', 'club', 'haengteuk'].includes(it.area) && (SGB.ownRoster(it.area) || it.sid.includes('-')) && !!V.bankRemovePerson;
    const inG = canDrop && V.bankGroupCount ? V.bankGroupCount(it.area, it.subj, it.sid) : 0;
    modal('이 글 지우기', h('div',
      h('p', { style:{ margin:'0 0 8px', color:'var(--slate)' } }, h('b', { style:{ color:'var(--ink)' } }, label), '의 글을 지워요.'),
      h('ul.must', h('li', h('b', '문장만 지우기'), ' — 완성 문장만 지우고, 작성 화면의 입력 칸 내용은 남겨요. 다시 AI로 쓸 수 있어요.'),
        h('li', h('b', '입력 칸까지 모두 지우기'), ' — 이 학생의 이 영역 기록을 통째로 지워요.'),
        canDrop ? h('li', h('b', '학생까지 목록에서 빼기'), ` — 잘못 넣은 학생이면, ④ 학생 목록${inG ? `과 ② 학생 묶음(${inG}개)` : ''}에서도 빼요.`) : null),
      fromBank ? h('p', { style:{ fontSize:'12.5px', color:'var(--slate)', margin:'0 0 6px' } }, '③ 완성 문장에서 만든 글이에요. 지우면 다시 자동으로 채워지지 않아요. 다시 넣으려면 ④에서 [넣기]를 누르면 돼요.') : null,
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, '지운 뒤 화면 위쪽의 [되돌리기]로 바로 살릴 수 있어요.')),
      [{ label:'취소' },
       { label:'문장만 지우기', run: () => {
          const old = { text: it.dr.text, checks: it.dr.checks, notes: it.dr.notes, bankOff: it.dr.bankOff };
          it.dr.text = ''; it.dr.checks = {}; it.dr.notes = '';
          if(fromBank) it.dr.bankOff = true;      // ②의 문장이 다시 채워지지 않게
          S.save();
          undo = { msg:`${label}의 문장을 지웠어요.`, at: Date.now(), restore: () => Object.assign(it.dr, old) };
          keep({ sel: '' }); V.rerender(true); } },
       { label:'입력 칸까지 모두 지우기', danger: true, run: () => {
          const old = JSON.parse(JSON.stringify(it.dr));
          if(fromBank) bucket[it.key] = Object.assign(V.bankBlank(), { bankOff: true, who: it.dr.who });   // 지웠다는 표시만 남김
          else delete bucket[it.key];
          S.save();
          undo = { msg:`${label}의 기록을 모두 지웠어요.`, at: Date.now(), restore: () => { (d.drafts[it.area] = d.drafts[it.area] || {})[it.key] = old; } };
          keep({ sel: '' }); V.rerender(true); } },
       canDrop ? { label:'학생까지 목록에서 빼기', danger: true, run: () => {
          const oldSets = JSON.parse(JSON.stringify(d.bank.sets)), oldDr = JSON.parse(JSON.stringify(d.drafts[it.area] || {}));
          V.bankRemovePerson(it.area, it.subj, it.sid);
          undo = { msg:`${label} 학생을 목록에서 뺐어요.`, at: Date.now(), restore: () => { d.bank.sets = oldSets; d.drafts[it.area] = oldDr; } };
          keep({ sel: '' }); V.rerender(true); } } : null].filter(Boolean));
  }

  /* 자율·자치 / 진로: 공통 예시문이 있는 글 지우기 */
  function delCommon(it){
    const A = window.AREAS[it.area], label = `${who(it)} · ${A.name}`;
    const st = d.students.find(s => s.num === it.num);
    const hasOwn = String(it.dr.text || '').trim();
    const acts = [{ label:'취소' }];
    if(hasOwn) acts.push({ label:'개인 문장만 지우기', run: () => {
      const old = it.dr.text; it.dr.text = ''; S.save();
      undo = { msg:`${label}의 개인 문장을 지웠어요.`, at: Date.now(), restore: () => { it.dr.text = old; } };
      keep({ sel: '' }); V.rerender(true); } });
    if(st) acts.push({ label:'예시문도 넣지 않기', danger: true, run: () => {
      const old = JSON.stringify([d.overrides[st.num] || {}, (d.counts || {})[st.num] || {}]), oldText = it.dr.text;
      E.clearRow(it.area, E.assign(it.area, 0).rows.find(r => r.student.num === st.num), 0); it.dr.text = ''; S.save();
      undo = { msg:`${label}의 글을 모두 지웠어요.`, at: Date.now(), restore: () => { const [o, c] = JSON.parse(old); d.overrides[st.num] = o; d.counts[st.num] = c; it.dr.text = oldText; } };
      keep({ sel: '' }); V.rerender(true); } });
    modal('이 글 지우기', h('div',
      h('p', { style:{ margin:'0 0 8px', color:'var(--slate)' } }, h('b', { style:{ color:'var(--ink)' } }, label), '의 글은 개인 문장과 공통 예시문으로 되어 있어요.'),
      h('ul.must',
        hasOwn ? h('li', h('b', '개인 문장만 지우기'), ' — 공통 예시문은 그대로 남아요.') : null,
        h('li', h('b', '예시문도 넣지 않기'), ' — 이 학생에게 들어간 1학기와 2학기 공통 예시문이 모두 빠져요. ② 문장 배정에서 [자동으로]를 누르면 다시 들어가요.')),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, '지운 뒤 화면 위쪽의 [되돌리기]로 바로 살릴 수 있어요.')), acts);
  }

  /* 모두 바꾸기 */
  async function replaceAll(){
    const f = findIn.value, r = repIn.value;
    if(!f){ toast('찾을 낱말을 먼저 적어 주세요'); findIn.focus(); return; }
    q = f;
    const vis = visible(), n = vis.reduce((s, it) => s + occ(it.dr.text), 0);
    if(!n){ toast(vis.some(it => occ(full(it))) ? `‘${f}’은(는) 공통 예시문에만 있어요. 예시문은 ① 예시문 넣기에서 고쳐 주세요` : `‘${f}’을(를) 찾지 못했어요`); drawList(); return; }
    const ok = await confirmBox('모두 바꾸기', r ? `‘${f}’을(를) ‘${r}’(으)로 바꿀까요? 보이는 글 ${vis.filter(it => occ(it.dr.text)).length}개에서 ${n}곳이 바뀌어요.` : `‘${f}’을(를) 지울까요? 보이는 글에서 ${n}곳이 지워져요.`, '바꾸기');
    if(!ok) return;
    const snapAll = vis.map(it => [it.dr, it.dr.text]);
    vis.forEach(it => { if(it.dr.text.includes(f)){ if(it.unsaved){ (d.drafts[it.area] = d.drafts[it.area] || {})[it.key] = it.dr; it.unsaved = false; } it.dr.text = it.dr.text.split(f).join(r); it.dr.at = new Date().toISOString(); } });
    S.save();
    undo = { msg:`‘${f}’ → ‘${r || '(지움)'}’ ${n}곳을 바꿨어요.`, at: Date.now(), restore: () => snapAll.forEach(([dr, t]) => dr.text = t) };
    keep({ q: r || '' }); V.rerender(true);
  }
  function copyList(){
    const vis = visible();
    const txt = vis.map(it => `${who(it)}\t${window.AREAS[it.area].name}${it.subj ? '(' + it.subj + ')' : ''}\t${full(it).replace(/\n/g, ' ')}`).join('\n');
    copyText(txt);
  }

  let ft = null;
  findIn.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(() => { q = findIn.value; keep({ q }); drawList(); }, 150); });
  drawList(); drawEditor();
};
})();
