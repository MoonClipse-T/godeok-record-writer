/* 내가 쓴 글 — 한눈에 보기 · 문장별로 고치기 · 지우기 · 낱말 찾아 바꾸기 · 맞춤법 검사 */
(function(){
'use strict';
const { S, h, clear, toast, modal, confirmBox, copyText, neisBytes, highlight } = SGB;
const E = SGB_ENGINE, SP = SGB_SPELL;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

let undo = null;   // { msg, restore, at } — 방금 한 일 되돌리기 (이 탭에서만)

/* 문장 나누기: 마침표·물음표·느낌표 뒤 빈칸 기준. 줄바꿈은 기억해 둠 */
function split(t){
  const parts = String(t || '').split(/(?<=[.!?。])(\s+)/);
  const out = [];
  for(let i = 0; i < parts.length; i += 2){
    const s = (parts[i] || '').trim(), sep = parts[i + 1] || '';
    if(s) out.push({ t: s, br: /\n/.test(sep) });
    else if(out.length && /\n/.test(sep)) out[out.length - 1].br = true;
  }
  return out;
}
function join(list){
  const l = list.filter(s => s.t.trim());
  return l.map((s, i) => s.t.trim() + (i < l.length - 1 ? (s.br ? '\n' : ' ') : '')).join('');
}

/* 쓴 글 모으기 */
function collect(){
  const d = S.d, items = [];
  const commons = {};
  if(V.bankSync) V.bankSync();   // ② 학생별 고르기에서 만든 문장도 여기 모이게
  for(const area of Object.keys(window.AREAS)){
    const bucket = d.drafts[area] || {};
    for(const [key, dr] of Object.entries(bucket)){
      if(!dr || !String(dr.text || '').trim()) continue;
      const [sid, subj] = area === 'seteuk' ? key.split('|') : [key, ''];
      // sid: 우리 반은 "4", 다른 반은 "9-4"
      const other = sid.includes('-');
      const num = sid === '_' ? null : other ? +sid.split('-')[1] : +sid;
      const cls = other ? (+sid.split('-')[0] || '') : '';
      const st = num === null ? null : other ? (dr.who || null) : d.students.find(s => s.num === num);
      let lim = window.LIMITS[area].chars;
      if((area === 'jayul' || area === 'career') && num !== null && !other){
        try{
          if(!commons[area]) commons[area] = E.assign(area, d.settings.term);
          const row = commons[area].rows.find(r => r.student.num === num);
          if(row && row.common) lim = Math.max(0, lim - Math.ceil(neisBytes(row.common) / 3) - 1);
        }catch(e){}
      }
      items.push({ id: area + '§' + key, area, key, dr, sid, num, cls, name: st ? st.name : '', subj: subj || '', lim });
    }
  }
  // 다른 반 학생이 섞여 있으면 우리 반 학생에게도 반을 붙여 보여요
  if(items.some(it => it.cls)) items.forEach(it => { if(it.num !== null && !it.cls && d.settings.cls) it.cls = d.settings.cls; });
  const order = Object.keys(window.AREAS);
  items.sort((a, b) => order.indexOf(a.area) - order.indexOf(b.area) || a.subj.localeCompare(b.subj, 'ko') || (a.num === null) - (b.num === null) || (+a.cls || 0) - (+b.cls || 0) || (a.num || 0) - (b.num || 0));
  return items;
}
const who = it => it.num === null ? '연습 (학생 없음)' : `${it.cls ? it.cls + '반 ' : ''}${it.num}번${it.name ? ' ' + it.name : ''}`;
const stopCount = it => E.lint(it.dr.text, it.area, { limitChars: it.lim }).filter(x => x.level === 'stop').length;

V.mine = function(root, params){
  const d = S.d;
  const items = collect();
  let area = params.a && (params.a === 'all' || window.AREAS[params.a]) ? params.a : 'all';
  let q = params.q || '';
  let sel = items.find(it => it.id === params.sel) || null;
  const keep = p => SGB.setParams(p);

  root.appendChild(V.pageHead('모아 보기', '내가 쓴 글',
    '영역마다 쓴 문장을 한눈에 보고, 문장 하나·낱말 하나씩 고치거나 지울 수 있어요. 여기서 고친 내용은 작성 화면에도 그대로 반영돼요.'));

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
  function visible(){ return items.filter(it => (area === 'all' || it.area === area) && (!q || it.dr.text.includes(q))); }
  function occ(t){ if(!q) return 0; let n = 0, i = -1; while((i = t.indexOf(q, i + 1)) >= 0) n++; return n; }
  function drawList(){
    clear(listEl); rows.clear();
    const vis = visible();
    const total = vis.reduce((s, it) => s + occ(it.dr.text), 0);
    hits.textContent = q ? (total ? `${vis.length}개 글에서 ${total}곳` : '찾은 곳 없음') : '';
    if(!vis.length){ listEl.appendChild(h('div.empty', h('b', '조건에 맞는 글이 없어요'), q ? `‘${q}’이(가) 들어간 글이 없어요.` : '')); return; }
    let lastArea = '';
    for(const it of vis){
      if(area === 'all' && it.area !== lastArea){ lastArea = it.area; listEl.appendChild(h('div.mine-group', h('span.sq.' + window.AREAS[it.area].tint), window.AREAS[it.area].name)); }
      const row = h('div.mine-item' + (sel && sel.id === it.id ? '.on' : ''), { tabindex: 0, role:'button', onclick: () => pick(it), onkeydown: e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); pick(it); } } });
      rows.set(it.id, () => fillRow(row, it));
      fillRow(row, it);
      listEl.appendChild(row);
    }
  }
  function fillRow(row, it){
    const b = neisBytes(it.dr.text), L = it.lim * 3, stop = stopCount(it);
    clear(row).append(
      h('div.mine-meta',
        h('b', who(it)),
        it.subj ? h('span.tag.sky', it.subj) : null,
        h('span.spacer'),
        stop ? h('span.tag.stop', `입력 불가 ${stop}`) : null,
        h('span.mine-bytes' + (b > L ? '.over' : ''), `${b.toLocaleString()} / ${L.toLocaleString()} B`)),
      h('p.mine-text', highlight(it.dr.text, q)));
  }
  function pick(it){
    if(!sel || sel.id !== it.id) stack = [];
    sel = it; keep({ sel: it.id });
    drawList(); drawEditor();
    if(window.innerWidth < 1100) editEl.scrollIntoView({ behavior:'smooth', block:'start' });
  }

  /* ── 오른쪽: 고치기 창 */
  let view = params.v === 'all' ? 'all' : 'sent';
  let stack = [];   // 이 글 안에서 되돌리기
  function drawEditor(){
    clear(editEl);
    if(!sel){
      editEl.appendChild(h('div.mine-placeholder', h('b', '고칠 글을 골라 주세요'), '왼쪽 목록에서 글을 누르면 여기서 문장별로 고치고, 맞춤법을 검사하고, 지울 수 있어요.'));
      return;
    }
    const it = sel, dr = it.dr, A = window.AREAS[it.area];
    let sents = split(dr.text);
    let tmr = null;
    const commit = (t, now) => {
      dr.text = t; dr.at = new Date().toISOString();
      clearTimeout(tmr);
      const go = () => { S.save(); meter(); const f = rows.get(it.id); if(f) f(); };
      if(now) go(); else tmr = setTimeout(go, 250);
    };
    const snap = () => { stack.push(dr.text); if(stack.length > 50) stack.shift(); undoBtn.disabled = false; };
    const undoBtn = h('button.btn.sm', { disabled: !stack.length || undefined, onclick: () => {
      if(!stack.length) return; commit(stack.pop(), true); sents = split(dr.text); drawBody(); undoBtn.disabled = !stack.length || undefined; } }, '되돌리기');
    const viewBtns = [['sent', '문장별'], ['all', '통째로']].map(([k, l]) => h('button.btn.sm' + (view === k ? '.on' : ''), { 'aria-pressed': String(view === k), onclick: e => {
      view = k; keep({ v: k }); sents = split(dr.text); drawBody();
      viewBtns.forEach(b => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }); } }, l));
    const body = h('div.mine-body');
    const meterBar = h('i'), meterTxt = h('div.meter-txt'), lintSum = h('div.mine-lint');
    function meter(){
      const b = neisBytes(dr.text), L = it.lim * 3, pct = L ? Math.min(100, b / L * 100) : 0;
      meterBar.style.width = pct + '%'; meterBar.className = b > L ? 'over' : pct > 90 ? 'near' : '';
      clear(meterTxt).append(h('span', `${dr.text.replace(/\s/g, '').length}자 (공백 제외) · 문장 ${split(dr.text).length}개`),
        h('span', { style:{ color: b > L ? 'var(--err)' : null, fontWeight: b > L ? 700 : null } }, `${b.toLocaleString()} / ${L.toLocaleString()} Byte`));
      const ls = E.lint(dr.text, it.area, { limitChars: it.lim });
      SGB.add(clear(lintSum), [ls.length
        ? ls.map(x => h('div.lint-item', h('span.tag.' + x.level, x.level === 'stop' ? '입력 불가' : '확인'), h('div', h('q', x.hit), h('small', x.why))))
        : h('div.lint-item', h('span.tag.ok', '통과'), h('div', '자동 점검에서 걸린 곳이 없어요.'))]);
    }
    function grow(ta){ ta.style.height = 'auto'; ta.style.height = (ta.scrollHeight + 2) + 'px'; }
    function sentLint(box, t){
      const ls = E.lint(t, it.area);
      clear(box).append(...ls.map(x => h('span.sent-flag.' + x.level, { title: x.why }, x.level === 'stop' ? '입력 불가 · ' : '확인 · ', x.hit)));
    }
    function drawBody(){
      clear(body);
      if(view === 'all'){
        const ta = h('textarea.result.mine-all', { value: dr.text, spellcheck:'true', lang:'ko' });
        let before = null;
        ta.addEventListener('focus', () => { before = dr.text; });
        ta.addEventListener('blur', () => { if(before !== null && before !== dr.text){ stack.push(before); undoBtn.disabled = false; } before = null; });
        ta.addEventListener('input', () => commit(ta.value));
        body.appendChild(ta);
        meter(); return;
      }
      const ol = h('ol.sent-list');
      sents.forEach((s, i) => {
        const ta = h('textarea.sent-ta', { rows: 1, value: s.t, spellcheck:'true', lang:'ko', 'aria-label': `${i + 1}번째 문장` });
        const flags = h('div.sent-flags');
        let before = null;
        ta.addEventListener('focus', () => { before = dr.text; });
        ta.addEventListener('blur', () => { if(before !== null && before !== dr.text){ stack.push(before); undoBtn.disabled = false; } before = null; });
        ta.addEventListener('input', () => { s.t = ta.value.replace(/\n+/g, ' '); grow(ta); commit(join(sents)); sentLint(flags, s.t); });
        ta.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); addAt(i + 1); } });
        const move = (dir) => { const j = i + dir; if(j < 0 || j >= sents.length) return; snap(); [sents[i], sents[j]] = [sents[j], sents[i]]; commit(join(sents), true); drawBody(); const t = body.querySelectorAll('.sent-ta')[j]; if(t) t.focus(); };
        ol.appendChild(h('li.sent-row',
          h('span.sent-n', String(i + 1).padStart(2, '0')),
          h('div.sent-main', ta, flags),
          h('div.sent-act',
            h('button.btn.ghost.sm', { title:'위로', 'aria-label':'위로 옮기기', disabled: i === 0 || undefined, onclick: () => move(-1) }, '↑'),
            h('button.btn.ghost.sm', { title:'아래로', 'aria-label':'아래로 옮기기', disabled: i === sents.length - 1 || undefined, onclick: () => move(1) }, '↓'),
            h('button.btn.ghost.sm.sent-del', { title:'이 문장 지우기', 'aria-label':'이 문장 지우기', onclick: () => { snap(); sents.splice(i, 1); commit(join(sents), true); drawBody(); toast('문장을 지웠어요. [되돌리기]로 살릴 수 있어요'); } }, '✕'))));
        sentLint(flags, s.t);
        setTimeout(() => grow(ta), 0);
      });
      body.appendChild(ol);
      body.appendChild(h('button.btn.sm.sent-add', { onclick: () => addAt(sents.length) }, '+ 문장 추가'));
      meter();
    }
    function addAt(i){
      snap(); sents.splice(i, 0, { t: '', br: false }); drawBody();
      const t = body.querySelectorAll('.sent-ta')[i]; if(t) t.focus();
    }
    const open = () => SGB.go('write-' + it.area, { t:'write', s: it.num === null ? '' : it.sid, subj: it.subj || undefined });
    editEl.appendChild(h('div.paper.mine-paper',
      h('div.paper-head', h('span.sq.' + A.tint), h('b', `${who(it)} · ${A.name}${it.subj ? ' · ' + it.subj : ''}`), h('span.spacer'), undoBtn, viewBtns),
      body,
      h('div.meter', h('div.meter-bar', meterBar), meterTxt),
      h('div.mine-actions',
        h('button.btn.primary.sm', { onclick: () => SP.open(() => dr.text, t => { snap(); commit(t, true); sents = split(t); drawBody(); }) }, '맞춤법 검사'),
        h('button.btn.sm', { onclick: () => copyText(dr.text) }, '복사'),
        h('button.btn.sm', { onclick: open }, '작성 화면에서 열기'),
        h('span.spacer'),
        h('button.btn.sm.danger', { onclick: () => del(it) }, '이 글 지우기')),
      h('details.mine-check', h('summary', '자동 점검 결과'), lintSum)));
    drawBody();
  }

  /* 지우기 */
  function del(it){
    const bucket = d.drafts[it.area];
    const label = `${who(it)} · ${window.AREAS[it.area].name}${it.subj ? ' · ' + it.subj : ''}`;
    modal('이 글 지우기', h('div',
      h('p', { style:{ margin:'0 0 8px', color:'var(--slate)' } }, h('b', { style:{ color:'var(--ink)' } }, label), '의 글을 지워요.'),
      h('ul.must', h('li', h('b', '문장만 지우기'), ' — 완성 문장만 지우고, 작성 화면의 입력 칸 내용은 남겨요. 다시 AI로 쓸 수 있어요.'),
        h('li', h('b', '입력 칸까지 모두 지우기'), ' — 이 학생의 이 영역 기록을 통째로 지워요.')),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, '지운 뒤 화면 위쪽의 [되돌리기]로 바로 살릴 수 있어요.')),
      [{ label:'취소' },
       { label:'문장만 지우기', run: () => {
          const old = { text: it.dr.text, checks: it.dr.checks, notes: it.dr.notes };
          it.dr.text = ''; it.dr.checks = {}; it.dr.notes = ''; S.save();
          undo = { msg:`${label}의 문장을 지웠어요.`, at: Date.now(), restore: () => Object.assign(it.dr, old) };
          keep({ sel: '' }); V.rerender(true); } },
       { label:'입력 칸까지 모두 지우기', danger: true, run: () => {
          const old = JSON.parse(JSON.stringify(it.dr));
          delete bucket[it.key]; S.save();
          undo = { msg:`${label}의 기록을 모두 지웠어요.`, at: Date.now(), restore: () => { (d.drafts[it.area] = d.drafts[it.area] || {})[it.key] = old; } };
          keep({ sel: '' }); V.rerender(true); } }]);
  }

  /* 모두 바꾸기 */
  async function replaceAll(){
    const f = findIn.value, r = repIn.value;
    if(!f){ toast('찾을 낱말을 먼저 적어 주세요'); findIn.focus(); return; }
    q = f;
    const vis = visible(), n = vis.reduce((s, it) => s + occ(it.dr.text), 0);
    if(!n){ toast(`‘${f}’을(를) 찾지 못했어요`); drawList(); return; }
    const ok = await confirmBox('모두 바꾸기', r ? `‘${f}’을(를) ‘${r}’(으)로 바꿀까요? 보이는 글 ${vis.filter(it => occ(it.dr.text)).length}개에서 ${n}곳이 바뀌어요.` : `‘${f}’을(를) 지울까요? 보이는 글에서 ${n}곳이 지워져요.`, '바꾸기');
    if(!ok) return;
    const snapAll = vis.map(it => [it.dr, it.dr.text]);
    vis.forEach(it => { if(it.dr.text.includes(f)){ it.dr.text = it.dr.text.split(f).join(r); it.dr.at = new Date().toISOString(); } });
    S.save();
    undo = { msg:`‘${f}’ → ‘${r || '(지움)'}’ ${n}곳을 바꿨어요.`, at: Date.now(), restore: () => snapAll.forEach(([dr, t]) => dr.text = t) };
    keep({ q: r || '' }); V.rerender(true);
  }
  function copyList(){
    const vis = visible();
    const txt = vis.map(it => `${who(it)}\t${window.AREAS[it.area].name}${it.subj ? '(' + it.subj + ')' : ''}\t${it.dr.text.replace(/\n/g, ' ')}`).join('\n');
    copyText(txt);
  }

  let ft = null;
  findIn.addEventListener('input', () => { clearTimeout(ft); ft = setTimeout(() => { q = findIn.value; keep({ q }); drawList(); }, 150); });
  drawList(); drawEditor();
};
})();
