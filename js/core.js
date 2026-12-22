/* 생활기록부 작성실 — 공통 도구 (저장소·DOM·바이트 계산·알림) */
(function(){
'use strict';
const KEY = 'sgb-archive.v1';

/* ── 저장소: localStorage가 막혀 있으면 메모리로 대체 */
let mem = null, durable = true, lastSaved = null;
function rawGet(){ try{ return localStorage.getItem(KEY); }catch(e){ durable = false; return mem; } }
function rawSet(v){ try{ localStorage.setItem(KEY, v); durable = true; }catch(e){ mem = v; durable = false; } lastSaved = new Date(); }

const DEFAULT = () => ({
  v:1,
  settings:{ grade:2, cls:12, term:2, perActivity:1, defaultTotal:3, seed:1,
             ai:{ mode:'auto', model:'claude-opus-5-5', remember:false } },
  students:[],            // {num, name, total:null|n, memo:''}
  attendance:{ records:[], files:[] },  // records:{date,num,name,type,periods[],reason,src}
  activities:[],          // {id, area, date, name, periods[], grades[], sentences[{id,text}], memo}
  overrides:{},           // { num: { actId: 'in'|'out'|'more'|'cut' } }  more = [+]로 늘린 자리, cut = 날짜를 고쳐 빠진 자리
  counts:{},              // { num: { jayul1: n, … } }  학생마다 따로 정한 예시문 개수 (영역+학기)
  prior:{},               // { jayul2: { num: { acts:[{id,name}], texts:[] } } }  그 학기를 무작위로 배정할 때 피한 '다른 학기에 실제로 넣은 내용'
  fixed:{},               // { num: { actId: 예시문 id } }  나머지만 새로 배정할 때 그대로 두기로 한 예시문
  order:{},               // { num: { jayul1: [actId, …] } }  예시문을 잇는 순서를 바꾼 학생 (없으면 날짜 순서)
  drafts:{},              // { area: { key: {fields, subject, subj, text, checks, at} } }
  asks:[],                // 교사가 AI에게 고쳐 달라고 했던 요청 {t, area, subj, at} — 다음 초안부터 처음부터 반영
  samples:[],             // 예시 글 {id, area, text} — '이런 느낌으로 써 줘' 하고 AI에게 보여 주는 글. 이 브라우저에만 있어요
  bank:{ sets:[] }        // 문장 은행: 같은 활동을 여러 표현(A~P)으로 써 두고 학생마다 골라 넣기
});

/* ── 되돌리기(Ctrl+Z) 기록: 저장할 때마다 바로 전 상태를 쌓아 둠 (이 탭에서만, 최근 30단계)
   글자 칸에 잇달아 친 것은 한 단계로 묶어요. AI 연결 설정은 되돌리지 않아요. */
const HIST = { past: [], future: [], cur: null, at: 0, typing: false };
let lastType = 0;   // 글자 칸에 마지막으로 입력한 때
document.addEventListener('input', e => { const t = e.target; if(t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(checkbox|radio|file|range|color)$/.test(t.type)))) lastType = Date.now(); }, true);
function track(json){
  if(HIST.cur === null){ HIST.cur = json; return; }
  if(json === HIST.cur) return;
  const now = Date.now(), typing = now - lastType < 1500;
  // 글자를 잇달아 칠 때만 한 단계로 묶고, 버튼으로 한 일(지우기·넣기 등)은 하나하나 따로
  if(!(typing && HIST.typing && now - HIST.at < 1500 && HIST.past.length)){ HIST.past.push(HIST.cur); if(HIST.past.length > 30) HIST.past.shift(); }
  HIST.typing = typing; HIST.at = now; HIST.cur = json; HIST.future = [];
}

const S = {
  data: null,
  load(){
    let d = null;
    try{ d = JSON.parse(rawGet() || 'null'); }catch(e){ d = null; }
    const base = DEFAULT();
    if(!d || typeof d !== 'object') d = base;
    // 빠진 키 채우기
    for(const k of Object.keys(base)) if(d[k] === undefined) d[k] = base[k];
    if(!Array.isArray(d.samples)) d.samples = [];
    if(!d.bank || !Array.isArray(d.bank.sets)) d.bank = { sets: [] };
    d.settings = Object.assign(base.settings, d.settings||{});
    d.settings.ai = Object.assign(DEFAULT().settings.ai, d.settings.ai||{});
    this.data = d; HIST.cur = JSON.stringify(d); return d;
  },
  save(){ const j = JSON.stringify(this.data); track(j); rawSet(j); document.dispatchEvent(new CustomEvent('sgb:saved')); },
  canUndo(){ return HIST.past.length > 0; },
  canRedo(){ return HIST.future.length > 0; },
  undo(){ return this._step(HIST.past, HIST.future); },
  redo(){ return this._step(HIST.future, HIST.past); },
  _step(from, to){
    if(!from.length) return false;
    const ai = this.data && this.data.settings && this.data.settings.ai;
    to.push(HIST.cur);
    const d = JSON.parse(from.pop());
    if(ai) d.settings.ai = ai;   // AI 연결은 그대로
    this.data = d;
    const j = JSON.stringify(d);
    HIST.cur = j; HIST.at = 0; HIST.typing = false;
    rawSet(j);
    document.dispatchEvent(new CustomEvent('sgb:saved'));
    document.dispatchEvent(new CustomEvent('sgb:undo'));
    return true;
  },
  reset(){ this.data = DEFAULT(); this.save(); },
  // 저장 상태: durable=false 이면 브라우저가 저장을 막아 새로고침하면 사라짐
  status(){ try{ const k = KEY + '.probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); }catch(e){ durable = false; } return { durable, lastSaved, bytes: (rawGet() || '').length }; },
  get d(){ return this.data || this.load(); }
};

/* API 키는 기본적으로 이 탭(sessionStorage)에만, '기억'을 켜면 localStorage */
/* AI 키: 회사별로 따로 보관 (anthropic은 예전 이름 'sgb-key' 그대로) */
const KEYSTORE = {
  _m: {},
  name(p){ return !p || p === 'anthropic' ? 'sgb-key' : 'sgb-key-' + p; },
  get(p){ const n = KEYSTORE.name(p); try{ return sessionStorage.getItem(n) || localStorage.getItem(n) || ''; }catch(e){ return KEYSTORE._m[n] || ''; } },
  set(v, remember, p){
    const n = KEYSTORE.name(p);
    try{
      if(v) sessionStorage.setItem(n, v); else sessionStorage.removeItem(n);
      if(remember && v) localStorage.setItem(n, v); else localStorage.removeItem(n);
    }catch(e){ KEYSTORE._m[n] = v; }
  },
  clearAll(){ ['anthropic', 'gemini', 'openai'].forEach(p => KEYSTORE.set('', false, p)); }
};

/* ── DOM 도우미: h('div.card#id', {attrs}, children...) */
function h(sel, attrs, ...kids){
  const m = String(sel).match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2]||'').replace(/([.#])([\w-]+)/g, (_, t, v) => { t === '.' ? el.classList.add(v) : (el.id = v); });
  if(attrs !== null && attrs !== undefined && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))){ kids.unshift(attrs); attrs = null; }
  if(attrs) for(const [k, v] of Object.entries(attrs)){
    if(v === undefined || v === null || v === false) continue;
    if(k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if(k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if(k === 'html') el.innerHTML = v;            // 정적 템플릿 전용 (사용자/AI 텍스트 금지)
    else if(k === 'value') el.value = v;
    else if(k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids); return el;
}
function add(el, kids){
  for(const k of kids.flat(Infinity)){
    if(k === null || k === undefined || k === false) continue;
    el.appendChild(k instanceof Node ? k : document.createTextNode(String(k)));
  }
  return el;
}
const $ = (s, r=document) => r.querySelector(s);
const $$ = (s, r=document) => Array.from(r.querySelectorAll(s));
function clear(el){ while(el.firstChild) el.removeChild(el.firstChild); return el; }

/* 검색어 하이라이트 (안전하게 노드로) */
function highlight(text, q){
  const frag = document.createDocumentFragment();
  if(!q){ frag.appendChild(document.createTextNode(text)); return frag; }
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  let last = 0, m;
  while((m = re.exec(text))){
    frag.appendChild(document.createTextNode(text.slice(last, m.index)));
    frag.appendChild(h('mark.hit', m[0]));
    last = m.index + m[0].length;
    if(m[0].length === 0) re.lastIndex++;
  }
  frag.appendChild(document.createTextNode(text.slice(last)));
  return frag;
}

/* ── NEIS 바이트 계산: 한글 3, 영문·숫자·공백 1, 엔터 1 (기재요령 162쪽) */
function neisBytes(s){
  let b = 0;
  for(const ch of String(s||'').replace(/\r\n/g, '\n')){
    const c = ch.codePointAt(0);
    b += c < 0x80 ? 1 : 3;
  }
  return b;
}
function limitBytes(chars){ return chars * 3; }

/* ── 날짜 */
function normDate(v){
  if(v === null || v === undefined) return '';
  if(typeof v === 'number'){ // 엑셀 일련번호
    const d = new Date(Math.round((v - 25569) * 86400000));
    return d.toISOString().slice(0,10);
  }
  const m = String(v).match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  if(!m) return '';
  return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
}
function fmtDate(iso, style){
  if(!iso) return '';
  const [y, m, d] = iso.split('-');
  const wd = '일월화수목금토'[new Date(+y, +m-1, +d).getDay()];
  if(style === 'neis') return `${y}.${m}.${d}.`;
  if(style === 'short') return `${+m}/${+d}(${wd})`;
  return `${+m}월 ${+d}일(${wd})`;
}
function termOf(iso){
  for(const [k, t] of Object.entries(window.TERMS)) if(iso >= t.start && iso <= t.end) return +k;
  return 0;
}
/* '조회,1교시,2교시,' → ['조회','1','2'] / 종례 */
function parsePeriods(s){
  return String(s||'').split(/[,\s]+/).map(x => x.trim()).filter(Boolean)
    .map(x => { const m = x.match(/^(\d+)\s*교시$/); return m ? m[1] : x; });
}
function periodLabel(p){ return /^\d+$/.test(String(p)) ? `${p}교시` : String(p); }

/* ── 알림·모달 */
let toastT;
function toast(msg){
  let t = $('.toast'); if(!t){ t = h('div.toast'); document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}
function modal(title, body, actions){
  const bg = h('div.modal-bg');
  // 들어온 길로 나가기: 시트가 아래로 내려가며 사라짐 (움직임 줄이기 설정이면 바로 닫기)
  const close = () => {
    if(bg.classList.contains('closing')) return;
    bg.classList.add('closing');
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(reduce) bg.remove(); else setTimeout(() => bg.remove(), 220);
  };
  const box = h('div.modal', {role:'dialog','aria-modal':'true'}, h('h2', title), body,
    h('div.row.end.modal-foot', {style:{marginTop:'20px'}}, (actions||[{label:'닫기'}]).map(a =>
      a.spacer ? h('span.spacer') :
      h('button.btn' + (a.primary ? '.primary' : '') + (a.danger ? '.danger' : '') + (a.quiet ? '.quiet' : ''), {onclick: async () => { if(a.run){ const r = await a.run(); if(r === false) return; } close(); }}, a.label))));
  bg.appendChild(box);
  bg.addEventListener('click', e => { if(e.target === bg) close(); });
  document.addEventListener('keydown', function esc(e){ if(e.key === 'Escape'){ close(); document.removeEventListener('keydown', esc); } });
  document.body.appendChild(bg);
  return { close, box };
}
function confirmBox(title, msg, okLabel){
  return new Promise(res => {
    modal(title, h('p', {style:{margin:'0', color:'var(--slate)'}}, msg), [
      {label:'취소', run:() => res(false)}, {label:okLabel || '확인', primary:true, run:() => res(true)}]);
  });
}
async function copyText(s){
  try{ await navigator.clipboard.writeText(s); toast('복사했어요'); return true; }
  catch(e){
    const ta = h('textarea', {style:{position:'fixed', opacity:'0'}}); ta.value = s; document.body.appendChild(ta);
    ta.select(); let ok = false; try{ ok = document.execCommand('copy'); }catch(_){}
    ta.remove(); toast(ok ? '복사했어요' : '복사하지 못했어요. 직접 선택해 복사해 주세요.'); return ok;
  }
}
/* 내려받기: claude.ai 안에서는 downloads 기능, 안 되면 복사 창 */
let dlP = null;
function initDownloads(){
  if(!dlP) dlP = (window.claude && typeof window.claude.use === 'function') ? window.claude.use('downloads').catch(() => null) : Promise.resolve(undefined);
  return dlP;
}
async function download(name, text, type){
  const inClaude = window.claude && typeof window.claude.use === 'function';
  if(!inClaude){
    const a = h('a', {href: URL.createObjectURL(new Blob([text], {type: type || 'application/json'})), download: name});
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    return;
  }
  const ns = await Promise.race([initDownloads(), new Promise(r => setTimeout(() => r(null), 4000))]);
  if(ns){
    try{ await ns.save({ filename: name, data: text }); return; }
    catch(e){ if(e && /cancel|declin|abort/i.test(String(e.code || e.message))) return; }
  }
  const ta = h('textarea', { rows: 10, readonly: true }); ta.value = text;
  modal('파일 대신 복사해서 저장하기', h('div',
    h('p', { style:{ marginTop:0, color:'var(--slate)', fontSize:'14px' } }, `여기서는 파일을 바로 내려받을 수 없어요. 내용을 복사해 메모장에 붙여넣고 "${name}" 이름으로 저장해 주세요.`), ta),
    [{ label:'복사', primary: true, run: () => { copyText(text); return false; } }, { label:'닫기' }]);
}
function pickFile(accept, multiple){
  return new Promise(res => {
    const i = h('input', {type:'file', accept, multiple: multiple || undefined, style:{display:'none'}});
    i.addEventListener('change', () => { res(Array.from(i.files||[])); i.remove(); });
    document.body.appendChild(i); i.click();
  });
}
/* 파일 끌어놓기 영역 */
function dropZone(title, sub, accept, onFiles, multiple){
  const z = h('div.drop', {tabindex:'0', role:'button'}, h('b', title), h('span', sub));
  const go = async () => { const f = await pickFile(accept, multiple); if(f.length) onFiles(f); };
  z.addEventListener('click', go);
  z.addEventListener('keydown', e => { if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); go(); } });
  z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', e => { e.preventDefault(); z.classList.remove('over'); const f = Array.from(e.dataTransfer.files||[]); if(f.length) onFiles(f); });
  return z;
}

/* 참고 자료 올리기: 수업·활동 자료(PDF, hwpx, 워드, 파워포인트, 엑셀, 텍스트)에서 글자만 꺼내 AI에게 함께 보내요.
   list: [{name, text}] 배열(저장 위치는 부르는 쪽), onChange: 바뀌면 저장 */
const MAT_MAX_FILES = 6, MAT_MAX_CHARS = 20000;
function materialsBox(list, onChange, opts){
  opts = opts || {};
  const chips = h('div.mat-list');
  const busy = h('span.mat-busy');
  const draw = () => {
    clear(chips);
    list.forEach((m, i) => chips.appendChild(h('span.mat-chip',
      h('button.mat-name', { type:'button', title:'꺼낸 글자 보기·고치기', onclick: () => view(m) }, m.name),
      h('span.mat-n', `${m.text.length.toLocaleString()}자${m.cut ? ' (앞부분만)' : ''}`),
      h('button.mat-x', { type:'button', title:'이 자료 빼기', 'aria-label': m.name + ' 빼기', onclick: () => { list.splice(i, 1); onChange(); draw(); } }, '✕'))));
  };
  const draw0 = () => draw();
  function view(m){
    const ta = h('textarea', { rows: 14, style:{ width:'100%', fontSize:'13.5px', lineHeight:'1.65' } }); ta.value = m.text;
    modal(m.name, h('div',
      h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, 'AI에게는 아래 글자만 보내요. 학생 이름·개인정보나 필요 없는 부분은 지워 주세요. (명렬표와 ②에 넣은 학생 이름은 자동으로 가려요)'), ta),
      [{ label:'취소' }, { label:'저장', primary: true, run: () => { m.text = ta.value.trim(); onChange(); draw(); } }]);
  }
  async function take(files){
    const IO = window.SGB_IO;
    let ok = 0;
    for(const f of files){
      if(list.length >= MAT_MAX_FILES){ toast(`자료는 ${MAT_MAX_FILES}개까지 올릴 수 있어요`); break; }
      busy.textContent = `${f.name} 읽는 중…`;
      try{
        const r = await IO.readMaterial(f);
        const cut = r.text.length > MAT_MAX_CHARS;
        list.push({ name: r.name, text: cut ? r.text.slice(0, MAT_MAX_CHARS) : r.text, cut: cut || undefined });
        ok++;
      }catch(e){ toast(e.message || `${f.name}을 읽지 못했어요`); }
    }
    busy.textContent = '';
    if(ok){ onChange(); draw(); toast(`자료 ${ok}개를 읽었어요. 이름을 누르면 꺼낸 글자를 볼 수 있어요`); }
  }
  const pick = async () => { const f = await pickFile(window.SGB_IO.MATERIAL_ACCEPT, true); if(f.length) take(f); };
  // 내 아카이브에서 고르기: 미리 꺼내 담아 둔 수업 사이트(강의자료·게임·시뮬레이터) 글 — 접속이 필요 없어 claude.ai 안에서도 돼요
  const ARCH = (window.SGB_ARCHIVE || {}).items || [];
  const pickArch = () => {
    const q = h('input', { type:'text', placeholder:'찾기 (예: 소화, 별, 방탈출)' });
    const rows = h('div', { style:{ maxHeight:'46vh', overflow:'auto', marginTop:'10px', borderTop:'1px solid var(--hair)' } });
    const on = new Set();
    const draw = () => {
      const k = q.value.trim().toLowerCase();
      clear(rows).append(...ARCH.filter(a => !k || (a.name + ' ' + a.repo + ' ' + a.text.slice(0, 400)).toLowerCase().includes(k)).map(a => h('label', { style:{ display:'flex', gap:'10px', alignItems:'flex-start', padding:'8px 4px', borderBottom:'1px solid var(--hair-soft)', cursor:'pointer' } },
        h('input', { type:'checkbox', checked: on.has(a) || undefined, onchange: e => { e.target.checked ? on.add(a) : on.delete(a); } }),
        h('span', { style:{ flex:1, minWidth:0 } }, h('b', { style:{ fontSize:'14px' } }, a.name), h('span', { style:{ display:'block', fontSize:'12.5px', color:'var(--steel)', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' } }, a.repo + ' · ' + a.text.replace(/〔[^〕]*〕/, '').replace(/\s+/g, ' ').slice(0, 70))),
        h('span.mat-n', a.text.length.toLocaleString() + '자'))));
    };
    q.addEventListener('input', draw); draw();
    modal('내 아카이브에서 고르기', h('div',
      h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, `수업 사이트 ${ARCH.length}곳의 글을 미리 꺼내 담아 둔 것이에요 (${(window.SGB_ARCHIVE || {}).at || ''} 기준). 게임·시뮬레이터는 소개와 그 안에 나오는 안내·문제 문구가 들어 있어요. 쓴 활동을 골라 주세요.`),
      q, rows),
      [{ label:'취소' }, { label:'자료로 넣기', primary: true, run: () => {
        if(!on.size){ toast('넣을 자료를 골라 주세요'); return false; }
        let ok = 0;
        for(const a of on){ if(list.length >= MAT_MAX_FILES){ toast(`자료는 ${MAT_MAX_FILES}개까지 올릴 수 있어요`); break; } if(list.some(m => m.name === a.name)) continue; list.push({ name: a.name, text: a.text }); ok++; }
        if(ok){ onChange(); draw0(); toast(`자료 ${ok}개를 넣었어요. 이름을 누르면 내용을 볼 수 있어요`); }
      } }]);
    setTimeout(() => q.focus(), 30);
  };
  const btn = h('button.btn.sm', { type:'button', onclick: pick }, opts.label || '+ 자료 올리기');
  const box = h('div.mat-box',
    h('div.mat-row', btn, ARCH.length ? h('button.btn.sm', { type:'button', onclick: pickArch }, '+ 내 아카이브에서 고르기') : null, h('span.mat-drop', '또는 파일을 여기로 끌어다 놓기'), busy),
    h('div.mat-hint', opts.hint || 'PDF · 한글(hwp·hwpx) · 워드 · 파워포인트 · 엑셀 · 웹 문서(html) · 텍스트'),
    chips);
  box._take = take;   // 화면 어디에 놓아도 이 칸으로 (아래 matDrop)
  box.addEventListener('dragover', e => { e.preventDefault(); box.classList.add('over'); });
  box.addEventListener('dragleave', e => { if(!box.contains(e.relatedTarget)) box.classList.remove('over'); });
  box.addEventListener('drop', e => { e.preventDefault(); box.classList.remove('over'); document.body.classList.remove('dragging-file'); const f = Array.from(e.dataTransfer.files || []); if(f.length) take(f); });
  draw();
  return box;
}
/* 파일을 화면 아무 데나 끌어다 놓아도: 보이는 자료 칸(열린 창 안의 칸이 먼저)으로 올려요.
   자료 칸이 없는 화면에서는 브라우저가 파일을 열어 버리지 않게만 막아요. */
(function matDrop(){
  const target = () => {
    const all = Array.from(document.querySelectorAll('.mat-box')).filter(b => b._take && !b.closest('.modal-bg.closing'));
    return all.find(b => b.closest('.modal-bg')) || all.find(b => b.offsetParent) || all.find(b => b.closest('details:not([open])')) || null;
  };
  const isFile = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let n = 0;
  document.addEventListener('dragenter', e => { if(!isFile(e)) return; n++; if(target()) document.body.classList.add('dragging-file'); });
  document.addEventListener('dragleave', e => { if(!isFile(e)) return; if(--n <= 0){ n = 0; document.body.classList.remove('dragging-file'); } });
  document.addEventListener('dragover', e => { if(isFile(e)) e.preventDefault(); });
  document.addEventListener('drop', e => {
    if(!isFile(e)) return;
    n = 0; document.body.classList.remove('dragging-file');
    if(e.defaultPrevented) return;   // 다른 파일 칸(명렬표·출결)이 이미 받음
    e.preventDefault();
    const f = Array.from(e.dataTransfer.files || []); if(!f.length) return;
    const b = target();
    if(b){ const dt = b.closest('details:not([open])'); if(dt) dt.open = true; b.scrollIntoView({ block:'nearest' }); b._take(f); }
    else toast('이 화면에는 파일을 올리는 칸이 없어요');
  });
})();
/* 자료들을 프롬프트에 넣을 글로 (모두 합쳐 너무 길면 자름) */
function materialsText(list, cap){
  cap = cap || 30000;
  const parts = []; let n = 0;
  for(const m of list || []){
    if(!m || !String(m.text || '').trim()) continue;
    let t = String(m.text).trim();
    if(n + t.length > cap) t = t.slice(0, Math.max(0, cap - n)) + ' …(뒤는 생략)';
    if(!t.trim()) break;
    parts.push(`〈${m.name}〉\n${t}`); n += t.length;
    if(n >= cap) break;
  }
  return parts.join('\n\n');
}

/* ── 시드 난수 (배정 섞기용) */
function rng(seed){
  let a = seed >>> 0 || 1;
  return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function uid(p){ return (p||'id') + '-' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3); }

/* 받침 ㅁ 으로 끝나는지 (명사형 종결 점검) */
function endsNominal(sentence){
  const s = sentence.replace(/[\s.)"'’”]+$/, '');
  const ch = s.slice(-1); if(!ch) return true;
  const c = ch.charCodeAt(0);
  if(c < 0xAC00 || c > 0xD7A3) return true;
  const jong = (c - 0xAC00) % 28;
  if(jong === 16 || jong === 10) return true;               // 받침 ㅁ(~함, ~음, ~됨) · ㄻ(~이끎, ~앎)
  return /(임|음|함|됨|봄|짐|김|림|움|줌|춤|함께)$/.test(s) || /(보임|드러남|돋보임)$/.test(s);
}

/* 문장 잇기: 문장 끝에는 반드시 온점, 다음 문장 앞에는 띄어쓰기 한 칸
   - 끝이 . ! ? 가 아니면 온점을 붙여요 (끝에 남은 쉼표·가운뎃점은 떼고)
   - "함.모둠"처럼 붙어 있으면 "함. 모둠"으로 (3.5 같은 숫자는 그대로) */
function endDot(t){
  t = String(t || '').replace(/\s+/g, ' ').trim();
  if(!t) return '';
  if(/[.!?。…]["'”’)\]]*$/.test(t)) return t;
  return t.replace(/[\s,;:·、]+$/, '') + '.';
}
function tidySentences(t){
  return String(t || '').replace(/\s+/g, ' ')
    .replace(/\s+([.,!?])/g, '$1')                                   // 온점 앞 띄어쓰기 없애기
    .replace(/([.!?])(?=[가-힣A-Za-z(“‘])/g, '$1 ')                   // 온점 뒤 한 칸 (닫는 따옴표 앞은 그대로)
    .replace(/\.{2,}(?!\.)/g, m => m.length === 3 ? m : '.')         // 겹친 온점 (… 는 그대로)
    .trim();
}
function joinSentences(list){ return tidySentences(list.map(endDot).filter(Boolean).join(' ')); }

/* NEIS처럼 Byte로 보여 주기 */
const byteTxt = b => `${Math.round(+b || 0).toLocaleString()} Byte`;
/* 분량 고르기: 자주 쓰는 길이 버튼 + 직접 입력 칸 (모든 화면 공통). 화면에는 Byte로 보여 주고, 값은 한글 글자 수(Byte ÷ 3)로 주고받아요
   o: { presets:[[값, '이름'], …], value, min, max, step, onChange(v) } → 요소 (el.set(v)로 바깥에서 값 바꾸기) */
function lenPick(o){
  const min = o.min || 10, max = o.max || 1500;
  const fit = v => Math.max(min, Math.min(max, Math.round(+v)));
  o.presets = o.presets || [];
  let cur = fit(o.value || (o.presets[0] || [min])[0]);
  const seg = h('div.seg', o.presets.map(([v, l]) => h('button', { type:'button', 'data-v': v, title:`약 ${byteTxt(v * 3)} (한글 약 ${v}자)`, onclick: e => { e.preventDefault(); set(v, true); } }, l || `약 ${(v * 3).toLocaleString()}`)));
  const inp = h('input.len-in', { type:'number', min: min * 3, max: max * 3, step: (o.step || 10) * 3, inputmode:'numeric', placeholder:'직접', 'aria-label':'원하는 분량(Byte) 직접 입력' });
  function paint(){
    const hit = o.presets.some(([v]) => +v === cur);
    Array.from(seg.children).forEach(b => b.classList.toggle('on', +b.dataset.v === cur));
    if(document.activeElement !== inp) inp.value = hit ? '' : cur * 3;
  }
  function set(v, fire){ cur = fit(v); paint(); if(fire && o.onChange) o.onChange(cur); }
  inp.addEventListener('input', () => { const v = Math.round(+inp.value / 3); if(!v || v < min) return; cur = Math.min(max, v); Array.from(seg.children).forEach(b => b.classList.toggle('on', +b.dataset.v === cur)); o.onChange && o.onChange(cur); });
  inp.addEventListener('change', () => { if(inp.value) set(+inp.value / 3, true); });
  inp.addEventListener('blur', paint);
  const el = h('div.len-pick', o.presets.length ? [seg, h('span.len-or', '또는')] : null, inp, h('span.len-unit', 'Byte'));
  el.set = v => set(v, false);
  el.get = () => cur;
  paint();
  return el;
}

/* 학생 명단 읽기: 한 줄에 한 명. 이런 모양을 모두 읽어요
   "9 4 김철수" · "9반 4번 김철수" · "1학년 9반 4번 김철수" · "9-4 김철수" · "1-9-4 김철수"
   "10904 김철수"(학번 5자리: 학년·반2·번호2) · "1904 김철수"(학번 4자리: 학년·반·번호2) · "4 김철수"(번호만)
   엑셀에서 반·번호·이름 열을 복사해 붙여넣어도 돼요(탭). 머리줄(반 번호 이름)은 건너뛰어요. */
/* 번호 없이 넣은 학생: 안에서는 101번부터의 임시 번호로 구분하고, 화면에는 번호를 보여 주지 않아요 */
const numTxt = n => (+n >= 1 && +n <= 99 ? String(+n) : '');
/* 번호 없는 학생(num 0)에게 겹치지 않는 임시 번호 주기. 우리 반 명렬표에 같은 이름이 하나뿐이면 그 번호를,
   이 영역에 이미 같은 반·이름으로 넣은 학생이 있으면 그 학생의 번호를 그대로 써요 (같은 학생이 둘로 갈리지 않게). */
function autoNum(area, list){
  const d = S.d, home = String(d.settings.cls === undefined || d.settings.cls === null ? '' : d.settings.cls);
  const known = [];   // 이 영역에 이미 있는 학생 {cls, num, name}
  for(const st of ((d.bank || {}).sets || [])) if(st.area === area) for(const g of st.groups || []) for(const x of g.students || []) known.push({ cls: String(x.cls === undefined ? '' : x.cls), num: +x.num, name: x.name });
  for(const [k, dr] of Object.entries((d.drafts || {})[area] || {})) if(dr && dr.who) known.push({ cls: String(dr.who.cls === undefined ? '' : dr.who.cls), num: +dr.who.num, name: dr.who.name });
  for(const x of list){
    const cls = String(x.cls);
    // 동아리는 학년이 섞여서 반·번호가 같은 다른 학생이 있을 수 있어요. 그때는 임시 번호로 구분해요
    if(x.num && area === 'club' && known.some(k => k.cls === cls && k.num === x.num && k.name && k.name !== x.name)) x.num = 0;
    if(x.num){ known.push({ cls, num: x.num, name: x.name }); continue; }
    const mine = cls !== '' && cls === home ? d.students.filter(r => r.name === x.name) : [];
    const same = known.find(k => k.cls === cls && k.name === x.name);
    if(mine.length === 1) x.num = mine[0].num;
    else if(same) x.num = same.num;
    else{ let n = 101; while(known.some(k => k.cls === cls && k.num === n)) n++; x.num = n; }
    known.push({ cls, num: x.num, name: x.name });
  }
  return list;
}
/* 반 명렬표를 쓰지 않고 학생을 따로 넣는 영역 (여러 반·학년 학생이 섞여요) */
const ownRoster = area => area === 'seteuk' || area === 'club';
/* 반 → 번호 오름차순. 번호 없는 학생은 그 반의 맨 뒤에 넣은 순서대로 */
const byNum = (a, b) => (+a.cls || 0) - (+b.cls || 0) || (+a.num || 0) - (+b.num || 0);
function parsePeople(text, noNum, seq){
  // seq(숫자): 반 명렬표용. 이름만 적은 줄은 그다음 번호를 차례로 매겨요
  // noNum: "반 이름"만 적어도 됨 (번호는 autoNum이 채워요). 숫자 하나는 반으로 읽어요
  const list = [], bad = [];
  const ok = (cls, num) => (cls === '' || (cls >= 1 && cls <= 40)) && (num >= 1 && num <= 99 || noNum && num === 0);
  const nm = t => String(t || '').replace(/[\s"']/g, '').replace(/^(이름|성명)[:：]?/, '');
  for(const raw of String(text || '').split(/\r?\n/)){
    const line = raw.replace(/\u00a0/g, ' ').trim();
    if(!line) continue;
    if(line.split(/[\s,]+/).every(t => /^(학년|반|번호|번|이름|성명|학생명|순|순번|연번|학번|비고)?$/.test(t))) continue;      // 머리줄
    let m, r = null;
    const L = line.replace(/[,\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    if((m = L.match(/^(?:\d\s*학년\s*)?(\d{1,2})\s*반\s*(\d{1,2})\s*번?\s+(.+)$/))) r = [+m[1], +m[2], m[3]];
    else if((m = L.match(/^\d[-./](\d{1,2})[-./](\d{1,2})\s+(.+)$/))) r = [+m[1], +m[2], m[3]];
    else if((m = L.match(/^(\d{1,2})[-./](\d{1,2})\s+(.+)$/))) r = [+m[1], +m[2], m[3]];
    else if((m = L.match(/^\d(\d{2})(\d{2})\s+(\D.*)$/))) r = [+m[1], +m[2], m[3]];
    else if((m = L.match(/^\d(\d)(\d{2})\s+(\D.*)$/))) r = [+m[1], +m[2], m[3]];
    else if((m = L.match(/^\d\s+(\d{1,2})\s+(\d{1,2})\s+(\D.*)$/))) r = [+m[1], +m[2], m[3]];   // 학년 반 번호 이름
    else if((m = L.match(/^(\d{1,2})\s+(\d{1,2})\s+(\D.*)$/))) r = [+m[1], +m[2], m[3]];
    else if(noNum && (m = L.match(/^(?:\d\s*학년\s*)?(?:(\d{1,2})\s*반\s*|(\d{1,2})\s+)(\D.*)$/))) r = [+(m[1] || m[2]), 0, m[3]];   // 반 이름
    else if(noNum && (m = L.match(/^(\D+?)\s+(\d{1,2})\s*반?$/))) r = [+m[2], 0, m[1]];             // 이름 반
    else if(noNum && !/\d/.test(L)) r = ['', 0, L];                                                  // 이름만
    else if(seq !== undefined && !/\d/.test(L)) r = ['', Math.max(+seq || 0, ...list.map(x => x.num)) + 1, L];   // 이름만 → 다음 번호
    else if((m = L.match(/^(\d{1,2})\s*번?\s+(\D.*)$/))) r = ['', +m[1], m[2]];
    else if((m = L.match(/^(\D+?)\s+(\d{1,2})\s+(\d{1,2})$/))) r = [+m[2], +m[3], m[1]];        // 이름 반 번호
    const name = r ? nm(r[2]) : '';
    if(r && name && !/\d/.test(name) && ok(r[0], r[1])) list.push({ cls: r[0], num: r[1], name });
    else bad.push(line);
  }
  return { list, bad };
}
/* 명단 붙여넣기 칸 + 바로 아래 "이렇게 읽었어요" 미리보기 */
function peopleBox(o){
  o = o || {};
  const ta = h('textarea', { rows: o.rows || 7, placeholder: o.placeholder || (o.noNum ? '한 줄에 한 명씩: 반 이름\n예)\n9 김○○\n9반 이○○\n10 박○○' : '한 줄에 한 명씩: 반 번호 이름\n예)\n9 4 김○○\n9반 9번 이○○\n10-12 박○○') });
  const prev = h('div.ppl-prev');
  let res = { list: [], bad: [] };
  const draw = () => {
    res = parsePeople(ta.value, o.noNum, o.seq);
    res.list = res.list.slice().sort(byNum);
    clear(prev);
    if(!ta.value.trim()) return;
    const hasCls = res.list.some(x => x.cls !== '');
    prev.appendChild(h('div.ppl-h', h('b', `이렇게 읽었어요 · ${res.list.length}명`),
      res.bad.length ? h('span.tag.check', `못 읽은 줄 ${res.bad.length}`) : null,
      !hasCls && res.list.length && o.needCls ? h('span.ppl-warn', o.noNum ? '반이 없어요. 여러 반이면 "반 이름"으로 적어 주세요.' : '반이 없어요. 여러 반이면 "반 번호 이름"으로 적어 주세요.') : null));
    const hasNum = res.list.some(x => x.num);   // 번호 없이 적었으면 번호 칸은 숨겨요
    if(res.list.length) prev.appendChild(h('div.ppl-tbl', h('table', h('thead', h('tr', h('th', '반'), hasNum ? h('th', '번호') : null, h('th', '이름'))),
      h('tbody', res.list.slice(0, 60).map(x => h('tr', h('td', x.cls === '' ? '—' : x.cls), hasNum ? h('td', x.num || '—') : null, h('td', x.name)))))));
    if(res.bad.length) prev.appendChild(h('p.ppl-bad', '못 읽은 줄: ', res.bad.slice(0, 4).map(x => h('q', x)), res.bad.length > 4 ? ` 외 ${res.bad.length - 4}줄` : ''));
  };
  ta.addEventListener('input', draw);
  return { el: h('div.ppl-box', ta, prev), get: () => (draw(), res), ta };
}

window.SGB = { S, KEYSTORE, h, add, $, $$, clear, highlight, neisBytes, limitBytes, normDate, fmtDate, termOf,
  parsePeriods, periodLabel, toast, modal, confirmBox, copyText, download, initDownloads, pickFile, dropZone, materialsBox, materialsText, rng, uid, endsNominal, lenPick, byteTxt, ownRoster, byNum, parsePeople, peopleBox, numTxt, autoNum, endDot, tidySentences, joinSentences };
})();
