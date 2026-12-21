/* 화면 전환 · 처음 화면 · 설정 */
(function(){
'use strict';
const { S, KEYSTORE, h, clear, $, $$, toast, modal, confirmBox, download, pickFile, fmtDate } = SGB;
const AI = SGB_AI, E = SGB_ENGINE, V = window.SGB_VIEWS;
const CLAUDE_URL = 'https://claude.ai/artifact/9ogRCPPiq94zXgyM1YQHNb';   // claude.ai에 올린 Claude 버전

/* 운영계획 활동 심기 (처음 한 번 + 새로 추가된 계획만) */
function seed(){
  const d = S.d; d.seededIds = d.seededIds || [];
  window.SCHEDULE_2026.forEach((x, i) => {
    const id = 'sch-' + i;
    if(d.seededIds.includes(id)) return;
    d.activities.push({ id, area: x.area, date: x.date, name: x.name, periods: x.periods.slice(), grades: (x.grades || []).slice(), dept: x.dept, memo: x.memo || '', sentences: [] });
    d.seededIds.push(id);
  });
  S.save();
}

/* 지운 운영계획 활동 다시 불러오기 */
SGB.missingPlan = areas => { const has = new Set(S.d.activities.map(a => a.id)); return window.SCHEDULE_2026.map((x, i) => ({ x, id: 'sch-' + i })).filter(o => areas.includes(o.x.area) && !has.has(o.id) && (!(o.x.grades || []).length || o.x.grades.includes(+S.d.settings.grade))).map(o => o.id); };
SGB.restorePlan = ids => { S.d.seededIds = (S.d.seededIds || []).filter(id => !ids.includes(id)); S.d.goneActs = (S.d.goneActs || []).filter(g => !ids.includes(g.act.id)); seed(); };

/* ── 라우터 */
/* 주소는 #이름 만 씀 (claude.ai 아티팩트 규칙). 세부 값(학생·학기 등)은 이 탭에 따로 기억 */
let pending = null;
function navStore(v){ try{ if(v === undefined) return JSON.parse(sessionStorage.getItem('sgb-nav') || 'null'); sessionStorage.setItem('sgb-nav', JSON.stringify(v)); }catch(e){ return null; } }
function parse(){
  let hh = decodeURIComponent(location.hash.slice(1));
  let params = {};
  if(hh.startsWith('/')){ const [path, qs] = hh.slice(1).split('?'); new URLSearchParams(qs || '').forEach((v, k) => params[k] = v); hh = path.split('/').filter(Boolean).join('-'); }
  if(!hh) hh = 'home';
  const pending0 = pending;
  if(pending){ params = pending; pending = null; }
  // 화면마다 마지막으로 보던 자리(탭·학생·묶음)를 기억해 뒀다가, 다른 화면에 다녀와도 그 자리로 돌아와요
  const s0 = navStore() || {}, by = s0.by || {};
  if(!pending0 && !Object.keys(params).length) params = by[hh] || (s0.h === hh && s0.params) || {};
  by[hh] = params;
  navStore({ h: hh, params, by });
  const [route, sub] = hh.split('-');
  return { hh, route, sub, params };
}
SGB.go = (route, params) => {
  pending = params || {};
  if((location.hash.slice(1) || 'home') === route) render(false); else location.hash = '#' + route;
};
SGB.setParams = (params) => { const s = navStore() || {}; const h0 = s.h || 'home', p = Object.assign(s.params || {}, params); navStore({ h: h0, params: p, by: Object.assign(s.by || {}, { [h0]: p }) }); };
/* 안에서 따로 스크롤되는 표의 위치: 화면을 다시 그려도 보던 줄에 그대로 있게 (표 머리글이 같은 것끼리 짝지음) */
function innerScrolls(view){
  const seen = {};
  return $$('.tbl-wrap, .mine-body, .ppl-tbl', view).map(el => {
    const th = el.querySelector('thead'), k = el.className + '|' + (th ? th.textContent : '');
    seen[k] = (seen[k] || 0) + 1;
    return { el, key: k + '|' + seen[k], top: el.scrollTop, left: el.scrollLeft };
  });
}
function render(keepScroll){
  const { hh, route, sub, params } = parse();
  // 예전 주소: 활동 예시문 · 문장 배정은 이제 자율·자치 / 진로 화면 안의 탭
  if(route === 'activities' || route === 'assign'){
    const g = params.g === 'career' || params.embed === 'career' ? 'career' : 'jayul';
    SGB.go('write-' + g, { t: route === 'activities' ? 'acts' : 'assign', term: params.term });
    return;
  }
  // 예전 주소: 문장 은행은 이제 교과 세특·동아리·행특 화면 안의 ①~③ 탭
  if(route === 'bank'){
    const st = (S.d.bank.sets || []).find(x => x.id === params.set) || null;
    SGB.go('write-' + (st ? st.area : 'seteuk'), { t: ['items', 'students', 'result'].includes(params.t) ? params.t : 'items', set: params.set, g: params.g, subj: st && st.subj ? st.subj : undefined });
    return;
  }
  const view = $('#view');
  const y = window.scrollY, inner = keepScroll === true ? innerScrolls(view).filter(x => x.top || x.left) : [];
  clear(view);
  const isHome = !(route === 'write' || route === 'prefs' || (route !== 'home' && V[route]));
  const page = h('div.page' + (route === 'write' || route === 'mine' ? '.wide' : isHome ? '.home' : '') + (keepScroll === true ? '' : '.enter'));
  view.appendChild(page);
  try{
    if(route === 'write') V.write(page, Object.assign({ area: sub }, params));
    else if(route === 'home') home(page);
    else if(route === 'prefs') settings(page);
    else if(V[route]) V[route](page, params);
    else home(page);
  }catch(e){
    console.error(e);
    page.appendChild(h('div.callout.warn', h('span.ic', '!'), h('div', h('b', '화면을 그리다 문제가 생겼어요. '), String(e.message || e))));
  }
  $$('.nav a').forEach(a => a.classList.toggle('on', a.dataset.r === hh));
  $$('.shell-links a').forEach(a => a.classList.toggle('on', a.dataset.r === hh || (route === 'write' && a.dataset.r.startsWith('write-'))));
  if(inner.length) for(const n of innerScrolls(view)){ const o = inner.find(x => x.key === n.key); if(o){ n.el.scrollTop = o.top; n.el.scrollLeft = o.left; } }
  window.scrollTo(0, keepScroll === true ? y : 0);
  $('#side').classList.remove('open');
  steps(); pill();
}
V.rerender = (keep) => render(keep === undefined ? true : keep);

function steps(){
  const d = S.d;
  const done = {
    class: d.students.length > 0,
    attendance: d.attendance.files.length > 0,
    activities: d.activities.some(a => a.sentences.length),
    assign: d.students.length > 0 && d.activities.some(a => a.sentences.length) && d.attendance.files.length > 0
  };
  const order = ['class', 'attendance'];
  $$('.nav .step').forEach(s => { const k = s.dataset.step; s.classList.toggle('done', !!done[k]); s.textContent = done[k] ? '✓' : String(order.indexOf(k) + 1); });
  return done;
}
function pill(){
  const p = $('#aiPill'); if(!p) return;
  const m = AI.mode();
  p.classList.toggle('on', m !== 'copy');
  p.lastChild.textContent = 'AI · ' + AI.modeLabel(m);
  p.onclick = () => SGB.go('prefs');
}

/* ════════ 아이콘 (선 아이콘, 흰색으로 타일 위에) ════════ */
const ICONS = {
  pen:'<path d="M14.5 4.5l5 5L9 20H4v-5z"/><path d="M12.5 6.5l5 5"/>',
  home:'<path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z"/>',
  seteuk:'<path d="M5 4.5h10.5A3.5 3.5 0 0 1 19 8v12H8.5A3.5 3.5 0 0 1 5 16.5z"/><path d="M5 16.5A3.5 3.5 0 0 1 8.5 13H19"/>',
  haengteuk:'<circle cx="12" cy="8" r="3.6"/><path d="M5 20c1.2-3.7 4-5.6 7-5.6s5.8 1.9 7 5.6"/>',
  club:'<circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.4"/><path d="M3.5 19.5c.9-3.1 3-4.7 5.5-4.7s4.6 1.6 5.5 4.7"/><path d="M15.2 14.6c2.3 0 4.2 1.5 5 4.4"/>',
  jayul:'<path d="M6 21V4"/><path d="M6 4.5h11l-2.2 4L17 12.5H6"/>',
  career:'<circle cx="12" cy="12" r="8.5"/><path d="m15.6 8.4-2.1 5.1-5.1 2.1 2.1-5.1z"/>',
  guide:'<path d="M6.5 3h8l4 4v14h-12z"/><path d="m9.2 13.2 2 2 3.8-4"/>',
  search:'<circle cx="11" cy="11" r="6"/><path d="m20 20-4.6-4.6"/>',
  prefs:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  spark:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  lock:'<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  warn:'<path d="M12 4 21 20H3z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  mine:'<path d="M6 3.5h8.5L18 7v13.5H6z"/><path d="M9 10.5h6M9 14h6M9 17.5h3.5"/>',
  bank:'<rect x="3.5" y="4.5" width="17" height="15" rx="1"/><path d="M3.5 9.5h17M9 9.5v10"/><path d="M12 13h5.5M12 16h4"/>'
};
function svg(k){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[k] || '') + '</svg>'; }
function icon(k, cls){ return h('span.ico-tile' + (cls ? '.' + cls.split(' ').join('.') : ''), { html: svg(k) }); }
V.icon = icon;

/* ════════ 처음 화면 ════════ */
function home(root){
  const d = S.d, done = steps();
  const nSent = d.activities.reduce((s, a) => s + a.sentences.length, 0);

  // 1. 머리 + 실제 작성 화면 미리보기
  root.appendChild(h('section.hero',
    h('p.eyebrow', icon('spark', 'sky'), '2026학년도 학교생활기록부 · 중학교'),
    h('h1', '칸만 채우면,', h('br'), h('span.grad', '기재요령에 맞는 문장'), '이 됩니다.'),
    h('p.sub', '영역마다 꼭 필요한 것만 물어봐요. AI가 기재요령 원문을 보며 초안을 쓰고, 선생님은 확인하고 다듬기만 하면 돼요.'),
    h('div.cta',
      h('a.btn.primary.lg', { href:'#write-seteuk' }, 'AI와 세특 쓰기'),
      h('a.btn.link', { href:'#write-seteuk', onclick: e => { e.preventDefault(); SGB.go('write-seteuk', { t:'items' }); } }, '같은 활동, 다른 표현으로 쓰기')),
    h('div.hero-facts',
      h('span', '우리 반 ', h('b', d.students.length + '명')),
      h('span', '출결 기록 ', h('b', d.attendance.records.length + '건')),
      h('span', '활동 예시문 ', h('b', nSent + '문장'))),
    h('div.shot', { 'aria-hidden':'true' },
      h('div.shot-bar', h('i'), h('i'), h('i'), h('span', '교과 세특 · 과학')),
      h('div.shot-body',
        h('div',
          h('div.shot-f', h('small', '과목'), h('div.shot-chips', ['국어', '수학', '영어', '과학', '사회'].map(x => h('em' + (x === '과학' ? '.on' : ''), x)))),
          h('div.shot-f', h('small', '단원 / 성취기준'), h('div', '물질의 상태 변화 — 입자 모형으로 상태 변화 설명하기')),
          h('div.shot-f', h('small', '수업 활동 · 수행평가 장면'), h('div', '모둠 실험에서 온도에 따른 기화 속도를 비교하고, 결과를 입자 운동으로 설명함')),
          h('div.shot-f', h('small', '눈에 띈 태도'), h('div', '친구의 질문에 근거를 들어 차근차근 답함'))),
        h('div.shot-paper',
          h('header', icon('spark', 'sky sm'), '완성 문장', h('span.tag.ok', '기재요령 확인 완료')),
          h('p', '물질의 상태 변화 단원에서 온도에 따른 기화 속도를 비교하는 모둠 실험을 설계하고, 결과를 입자의 운동으로 설명하여 현상과 원리를 연결하는 능력이 돋보임. 모둠원의 질문에 실험 결과를 근거로 차근차근 답하며 함께 이해를 넓혀 가는 모습을 보임.'),
          h('div.shot-meter', h('i', h('b')), h('small', h('span', '명사형 종결 · 이름 없음 · 영문 없음'), h('span', '336 / 1,500 Byte'))),
          h('div.shot-ok', h('span.tag.ok', '✓ 명사형 종결'), h('span.tag.ok', '✓ 금지어 없음'), h('span.tag.sky', '초안 · 교사 확인 필요')))))));

  // 2. 영역
  root.appendChild(h('section.section', h('div.wrap',
    h('div.sec-head', h('p.kicker', '다섯 영역'), h('h2', '어떤 영역을 쓰시나요?'), h('p', '영역마다 기재요령이 정한 글자 수와 꼭 들어갈 내용이 달라요. 고르면 그 영역에 맞는 칸이 열려요.')),
    h('div.areas', Object.values(window.AREAS).map(a => h('a.area', { href:'#write-' + a.key },
      h('div.k', icon(a.key, a.tint + ' lg'), h('span.tag', { title:`한글 ${window.LIMITS[a.key].chars}자` }, (window.LIMITS[a.key].chars * 3).toLocaleString() + ' Byte')),
      h('h3', a.name), h('p', a.who), h('span.go', '쓰러 가기')))))));

  // 3. 배정 흐름
  const nOf = g => E.activitiesFor(g, 0).reduce((n, a) => n + a.sentences.length, 0);
  const st = [
    ['class', '우리 반 명렬표', 'NEIS 학생명렬표 PDF를 그대로 올려요.', d.students.length ? `${d.students.length}명` : '', () => SGB.go('class')],
    ['attendance', '월별 출결', '달마다 [월별 출결 현황] 엑셀을 올려요.', d.attendance.files.length ? `${d.attendance.records.length}건` : '', () => SGB.go('attendance')],
    ['jayul', '자율·자치 예시문', '자율·자치활동 화면 안에서 예시문을 넣고, 출결과 대조해 배정해요.', nOf('jayul') ? `${nOf('jayul')}문장` : '', () => SGB.go('write-jayul', { t: nOf('jayul') ? 'assign' : 'acts' })],
    ['career', '진로 예시문', '진로활동 화면 안에서 같은 순서로 넣고 배정해요.', nOf('career') ? `${nOf('career')}문장` : '', () => SGB.go('write-career', { t: nOf('career') ? 'assign' : 'acts' })]
  ];
  const doneOf = k => k === 'jayul' || k === 'career' ? nOf(k) > 0 : done[k];
  root.appendChild(h('section.section.white', h('div.wrap',
    h('div.sec-head', h('p.kicker', '고덕중 원칙'), h('h2', '예시문은 겹치지 않게, 빠진 날은 빼고.'), h('p', '자율·자치와 진로 예시문을 학생마다 다르게 나누고, 그날 그 교시에 없던 학생은 자동으로 빼요.')),
    h('div.flow', st.map(([k, t, s, v, go], i) => h('a', { href:'#' + (k === 'jayul' || k === 'career' ? 'write-' + k : k), onclick: e => { e.preventDefault(); go(); } },
      h('div.no', h('span.num' + (doneOf(k) ? '.done' : ''), doneOf(k) ? '✓' : String(i + 1)), doneOf(k) ? h('span.tag.ok', '완료' + (v ? ' · ' + v : '')) : h('span.muted', '할 일')),
      h('h3', t), h('p', s)))))));

  // 4. 쓰기 전에 (설정 앱 같은 묶음 목록)
  root.appendChild(h('section.section', h('div.wrap',
    h('div.sec-head', h('p.kicker', '꼭 확인'), h('h2', '쓰기 전에 알아 두세요')),
    h('div.group',
      h('div.group-row', icon('warn', 'peach'), h('div', h('b', 'AI는 초안·윤문 보조로만 써요'),
        h('p', '기재요령 19쪽은 "AI를 활용하여 생성한 자료를 학교생활기록부의 서술형 항목에 그대로 입력하는 행위"를 금지해요. 최종 입력 전에 허위·과장 여부와 유의사항을 직접 확인해 주세요.'))),
      h('div.group-row', icon('lock', 'sky'), h('div', h('b', '학생 정보는 이 브라우저에만 저장돼요'),
        h('p', 'AI에게는 학생 이름·번호 대신 ○○을 보내고, 선생님이 적은 관찰 내용과 기재요령 원문만 보내요. 공용 컴퓨터라면 다 쓴 뒤 [설정 · 백업]에서 지워 주세요.'))),
      h('div.group-row', icon('guide', 'green'), h('div', h('b', '처음이라면 3분만'),
        h('p', '어떤 내용은 쓰면 안 되는지부터 확인해요. ', h('a', { href:'#guide' }, '쉬운 기재 기준'), ' · ', h('a', { href:'#search' }, '원문 검색'), ' · ', h('a', { href:'#prefs' }, 'AI 연결하기'))))))));

  // 5. 바닥글
  root.appendChild(h('footer.foot', h('div.wrap',
    h('div', h('b', '생활기록부 작성실'), h('p', '고덕중학교 교사용 학교생활기록부 작성 도우미. 기재요령 원문을 근거로 초안을 돕고, 최종 판단과 입력은 선생님이 해요.')),
    h('div', h('b', '근거 자료'), h('p', '2026학년도 학교생활기록부 기재요령(중학교)'), h('p', '고덕중학교 학교생활기록부 연수자료 (2026.12.7.)')),
    h('div', h('b', '바로가기'), h('p', h('a', { href:'#guide' }, '쉬운 기재 기준')), h('p', h('a', { href:'#search' }, '원문 검색')), h('p', h('a', { href:'#prefs' }, '설정 · 백업'))),
    h('p.fine', '입력한 학생 정보는 서버로 보내지 않고 이 컴퓨터 브라우저에만 저장돼요.'))));
}

/* ════════ 설정 ════════ */
function settings(root){
  const d = S.d, ai = d.settings.ai;
  root.appendChild(V.pageHead('설정', '설정 · 백업', 'AI 연결 방식과 데이터 보관을 정해요.'));

  const modes = [
    ['api', 'AI 바로 연결 (Gemini · ChatGPT · Claude)', '내 키를 한 번 넣어 두면, 사이트에서 [AI로 초안 쓰기]를 누를 때 바로 답을 받아요. 복사·붙여넣기가 필요 없어요.'],
    ['copy', 'AI 앱에 붙여넣기', '키 없이 쓰는 방법이에요. 프롬프트를 복사해 AI 앱에 붙여넣고, 답을 다시 붙여넣어 가져와요.'],
    ['auto', '자동', 'claude.ai에서 열면 Claude에, 키가 있으면 바로 연결, 둘 다 없으면 붙여넣기'],
    ['artifact', 'Claude 바로 연결 (claude.ai에서 열었을 때)', 'claude.ai 안에서 이 사이트를 열면 키 없이 Claude가 연결돼요.']];
  const P = AI.PROVIDERS, cur = AI.provider();
  const appSeg = h('div.seg', Object.entries(AI.APPS).map(([k, a]) => h('button' + (k === AI.app() ? '.on' : ''), { onclick: () => { ai.app = k; S.save(); V.rerender(); } }, a.name)));

  // 회사 고르기
  const provSeg = h('div.seg', Object.entries(P).map(([k, x]) => h('button' + (k === cur ? '.on' : ''), { onclick: () => { ai.provider = k; S.save(); V.rerender(); } },
    x.name, KEYSTORE.get(k) ? ' ✓' : '')));
  const X = P[cur];
  const keyIn = h('input', { type:'password', value: KEYSTORE.get(cur), placeholder: X.keyHint, autocomplete:'off', spellcheck:'false' });
  const rem = h('input', { type:'checkbox', checked: ai.remember });
  ai.models = ai.models || {};
  const modelSel = h('select', { onchange: e => { ai.models[cur] = e.target.value; S.save(); } });
  const fillModels = (list) => {
    const curM = AI.modelOf(cur);
    const G = cur === 'gemini' && ai.gemini && ai.gemini.list ? ai.gemini : null;
    if(G){
      // 이 키로 확인한 결과: 되는 것 중 가장 좋은 모델이 골라져 있고, 안 되는 모델은 고를 수 없어요
      const bl = new Set(G.blocked || []);
      const opts = G.list.slice();
      if(!opts.some(o => o.id === curM)) opts.unshift({ id: curM, label: curM });
      SGB.clear(modelSel).append(...opts.map(o => h('option', { value: o.id, selected: o.id === curM, disabled: bl.has(o.id) || undefined },
        `${o.label}${o.id === G.best ? ' (이 키로 되는 가장 좋은 모델)' : ''}${bl.has(o.id) ? ' — 이 키로는 못 써요' : ''}`)));
      return;
    }
    const opts = X.models.map(([id, l]) => ({ id, label: l }));
    (list || []).forEach(m => { if(!opts.some(o => o.id === m.id)) opts.push(m); });
    if(!opts.some(o => o.id === curM)) opts.unshift({ id: curM, label: curM });
    SGB.clear(modelSel).append(...opts.map(o => h('option', { value: o.id, selected: o.id === curM }, o.label)));
  };
  fillModels();
  const status = h('div', { style:{ fontSize:'13px', marginTop:'10px', minHeight:'20px' } });
  const saveAndTest = async (btn) => {
    const key = keyIn.value.trim();
    if(!key){ toast('키를 붙여넣어 주세요'); keyIn.focus(); return; }
    KEYSTORE.set(key, rem.checked, cur); ai.remember = rem.checked; ai.provider = cur;
    if(ai.mode === 'copy') ai.mode = 'api';
    S.save();
    btn.disabled = true; btn.textContent = '연결 확인 중…';
    status.style.color = 'var(--steel)'; status.textContent = `${X.name}에 시험 문장을 보내는 중이에요…`;
    try{
      if(cur === 'gemini') status.textContent = '이 키로 쓸 수 있는 가장 좋은 Gemini 모델을 찾는 중이에요… (몇 초 걸려요)';
      const r = await AI.test(cur, key);
      const gi = cur === 'gemini' && ai.gemini;
      status.style.color = 'var(--d-mint)'; status.textContent = `연결됐어요 — ${X.name} 답: "${String(r).trim().slice(0, 30)}".${gi ? ` 이 키로 되는 가장 좋은 모델(${gi.best})을 골라 두었어요${gi.blocked.length ? `. 더 좋은 모델 ${gi.blocked.length}개는 이 키(무료)로는 막혀 있어서 고를 수 없게 했어요` : ''}.` : ''} 이제 작성 화면에서 [AI로 초안 쓰기]를 누르면 바로 써 줘요.`;
      fillModels(); pill();
    }catch(err){
      if(err.kind === 'key'){ KEYSTORE.set('', false, cur); }   // 틀린 키는 남기지 않음
      status.style.color = 'var(--err)'; status.textContent = err.message + (err.kind === 'key' ? ' (저장하지 않았어요)' : '');
      pill();
    }finally{ btn.disabled = false; btn.textContent = '저장하고 연결 시험'; }
  };
  const loadModels = async (btn) => {
    const key = keyIn.value.trim() || KEYSTORE.get(cur);
    if(!key){ toast('키를 먼저 넣어 주세요'); return; }
    btn.disabled = true;
    if(cur === 'gemini'){
      status.style.color = 'var(--steel)'; status.textContent = '이 키로 실제로 되는 모델을 하나씩 확인하는 중이에요…';
      try{ const r = await AI.probeGemini(key, m => { status.textContent = `확인 중: ${m.label}`; }); fillModels(); status.style.color = 'var(--d-mint)';
        status.textContent = `${r.label}을(를) 골랐어요. 이 키로 되는 모델 중 가장 좋아요.${r.blocked.length ? ` 더 좋은 모델 ${r.blocked.length}개는 이 키로는 막혀 있어요.` : ''}`; }
      catch(err){ status.style.color = 'var(--err)'; status.textContent = err.message; }
      finally{ btn.disabled = false; }
      return;
    }
    try{ const list = await AI.listModels(cur, key); fillModels(list); toast(`쓸 수 있는 모델 ${list.length}개를 불러왔어요`); }
    catch(err){ status.style.color = 'var(--err)'; status.textContent = err.message; }
    finally{ btn.disabled = false; }
  };

  root.appendChild(h('div.card',
    h('div.row', { style:{ alignItems:'baseline' } }, h('h2', 'AI 연결'), h('span.spacer'),
      h('button.btn.ghost.sm', { onclick: () => welcome() }, '처음 안내 다시 보기')),
    h('p.sub', '지금: ', h('b', AI.modeLabel())),
    h('div', modes.map(([k, l, sub]) => h('label', { style:{ display:'flex', gap:'12px', padding:'12px 0', borderTop:'1px solid var(--hair)', cursor:'pointer' } },
      h('input', { type:'radio', name:'aimode', checked: ai.mode === k, onchange: () => { ai.mode = k; S.save(); V.rerender(); } }),
      h('div', h('b', { style:{ color:'var(--ink)' } }, l), h('div', { style:{ fontSize:'13px', color:'var(--steel)' } }, sub))))),
    claudeNote()));

  // claude.ai 안: 어떤 모델로 쓸지
  if(AI.inClaudeSite()) root.appendChild(h('div.card', { style:{ marginTop:'16px' } }, h('h2', 'Claude 모델'),
    h('p.sub', '글의 완성도는 모델에 따라 차이가 커요. 사용량은 지금 로그인한 Claude 계정에서 나가요.'),
    [['complex', '상위 모델 (추천)', '가장 뛰어난 모델로 써요. 조금 더 기다려야 하고 사용량이 더 들어요.'], ['default', '빠른 모델', '답이 빨리 오고 사용량이 적게 들지만, 글이 단조로워질 수 있어요.']].map(([k, l, sub]) =>
      h('label', { style:{ display:'flex', gap:'12px', padding:'12px 0', borderTop:'1px solid var(--hair)', cursor:'pointer' } },
        h('input', { type:'radio', name:'aitier', checked: AI.tierWant() === k, onchange: () => { ai.tier = k; S.save(); V.rerender(); } }),
        h('div', h('b', { style:{ color:'var(--ink)' } }, l), h('div', { style:{ fontSize:'13px', color:'var(--steel)' } }, sub))))));

  // claude.ai 밖에서 'Claude 바로 연결'을 골랐을 때 안내
  function claudeNote(){
    if(ai.mode !== 'artifact' || AI.claudeHere() !== 'no') return null;
    const hasKey = !!KEYSTORE.get('anthropic');
    return h('div.callout.info', { style:{ marginTop:'8px', marginBottom:0 } }, h('div',
      h('p', h('b', '이 주소에서는 claude.ai 계정으로 바로 연결할 수 없어요.'),
        ' claude.ai는 claude.ai 안에서 연 페이지에만 로그인한 계정을 빌려줘요. 그래서 지금은 ',
        h('b', hasKey ? '아래에 넣어 둔 Claude API 키로' : 'Claude 앱에 붙여넣는 방식으로'), ' 써요.'),
      h('p', '키 없이 바로 쓰려면 claude.ai에 올린 Claude 버전으로 여세요. 저장 공간이 따로라서, 쓰던 내용은 아래 [전체 백업 내려받기] → Claude 버전에서 [불러오기]로 옮겨요.'),
      h('div.row', { style:{ marginTop:'10px' } },
        h('a.btn.primary.sm', { href: CLAUDE_URL, target:'_blank', rel:'noopener' }, 'Claude 버전 열기 ↗'),
        hasKey ? null : h('button.btn.sm', { onclick: () => { ai.provider = 'anthropic'; ai.mode = 'api'; S.save(); V.rerender(); setTimeout(() => { const c = document.querySelectorAll('.card')[1]; if(c) c.scrollIntoView({ behavior:'smooth', block:'start' }); }, 50); } }, 'Claude API 키 넣기'))));
  }

  // 바로 연결 카드
  root.appendChild(h('div.card', { style:{ marginTop:'16px', borderTop:'3px solid var(--blue)' } },
    h('div.row', { style:{ alignItems:'baseline' } }, h('h2', 'AI 바로 연결하기'), h('span.spacer'), provSeg),
    h('p.sub', '평소 쓰는 AI를 고르고 키를 한 번만 넣어 두세요. ChatGPT·Gemini 앱에 로그인한 계정을 다른 사이트가 그대로 쓸 수는 없어서, 각 회사가 공식으로 주는 "API 키"로 연결해요.'),
    h('div.grid.g2', { style:{ alignItems:'start', gap:'28px' } },
      h('div',
        h('ol.steps', X.steps.map(t => h('li', h('div', { style:{ fontSize:'14px', color:'var(--charcoal)' } }, t)))),
        h('div.row', { style:{ marginTop:'14px' } }, h('a.btn', { href: X.keyUrl, target:'_blank', rel:'noopener' }, `키 만드는 곳 열기 (${X.keyPage}) ↗`)),
        h('div.callout', { style:{ marginTop:'16px', marginBottom:0, fontSize:'13px' } }, h('p', X.cost))),
      h('div',
        h('label.f', h('div.lab', h('b', `${X.name} API 키`), h('span.ask', X.keyHint)), keyIn,
          h('div.hint', h('label', { style:{ display:'flex', gap:'8px', alignItems:'center' } }, rem, '이 컴퓨터에 기억하기 (끄면 탭을 닫을 때 지워져요)'))),
        h('label.f', h('div.lab', h('b', '모델'), h('button.btn.ghost.sm', { type:'button', onclick: e => { e.preventDefault(); loadModels(e.currentTarget); } }, cur === 'gemini' ? '내 키로 되는 모델 다시 확인' : '내 키로 쓸 수 있는 모델 불러오기')), modelSel,
          cur === 'gemini' ? h('div.hint', ai.gemini ? '키를 저장할 때 실제로 되는 모델을 확인해서, 되는 것 중 가장 좋은 모델을 골라 둬요. 안 되는 모델은 고를 수 없어요.' : '[저장하고 연결 시험]을 누르면 이 키로 되는 모델 중 가장 좋은 것을 자동으로 골라요.') : null),
        h('div.row',
          h('button.btn.primary', { onclick: e => saveAndTest(e.currentTarget) }, '저장하고 연결 시험'),
          KEYSTORE.get(cur) ? h('button.btn', { onclick: () => { KEYSTORE.set('', false, cur); toast(`${X.name} 키를 지웠어요`); V.rerender(); } }, '키 지우기') : null),
        status)),
    h('hr.sep'),
    h('p', { style:{ fontSize:'13px', color:'var(--steel)', margin:0, lineHeight:1.7 } },
      `키는 이 브라우저에만 저장되고 ${X.org} 서버 말고는 어디에도 보내지 않아요. AI에는 학생 이름·번호 대신 ○○이 가고, 선생님이 적은 관찰 내용과 기재요령 원문만 가요. 학교 공용 컴퓨터에서는 [이 컴퓨터에 기억하기]를 꺼 두세요.`)));

  // 붙여넣기 앱
  root.appendChild(h('div.card', { style:{ marginTop:'16px' } },
    h('h3', '붙여넣기 방식에서 열 AI 앱'),
    h('p', { style:{ fontSize:'13px', color:'var(--steel)', margin:'4px 0 12px' } }, '키 없이 쓸 때 열어 줄 앱이에요. 휴대폰·태블릿에서는 설치된 앱으로 열려요.'),
    appSeg));

  // 학급·데이터
  const counts = `학생 ${d.students.length}명 · 출결 ${d.attendance.records.length}건 · 예시문 ${d.activities.reduce((s, a) => s + a.sentences.length, 0)}개 · 작성 문장 ${Object.values(d.drafts).reduce((s, b) => s + Object.values(b).filter(x => x.text).length, 0)}개`;
  root.appendChild(h('div.card', { style:{ marginTop:'16px' } },
    h('h2', '백업 · 옮기기'),
    h('p.sub', counts),
    h('p', { style:{ fontSize:'14px', color:'var(--slate)', marginTop:0 } }, '다른 컴퓨터에서 이어 쓰려면 백업 파일을 내려받아 그 컴퓨터에서 불러오세요. 예시문만 동료 선생님께 나눠 줄 수도 있어요(학생 정보 제외).'),
    h('div.row',
      h('button.btn.dark', { onclick: () => download(`생기부작성실_백업_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 1)) }, '전체 백업 내려받기'),
      h('button.btn', { onclick: () => download(`활동예시문_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ kind:'activities', activities: d.activities.filter(a => a.sentences.length).map(a => { const x = Object.assign({}, a); if(x.only) x.only = []; delete x.gone; return x; }) }, null, 1)) }, '예시문만 내려받기 (공유용)'),
      h('button.btn', { onclick: async () => {
        const [f] = await pickFile('.json'); if(!f) return;
        try{
          const o = JSON.parse(await f.text());
          if(o.kind === 'activities'){
            let n = 0; E.forgetGone();
            for(const a of o.activities){
              let t = d.activities.find(x => x.id === a.id) || d.activities.find(x => x.date === a.date && SGB_IO.similar(x.name, a.name) > .6);
              if(!t){ t = Object.assign({}, a, { sentences: [] }); d.activities.push(t); }
              for(const s of a.sentences) if(!t.sentences.some(x => x.text === s.text)){ t.sentences.push(s); n++; }
            }
            S.save(); toast(`예시문 ${n}개를 더했어요`); V.rerender(); return;
          }
          if(!o.settings || !o.students) throw new Error('이 사이트의 백업 파일이 아니에요.');
          if(!(await confirmBox('백업 불러오기', '지금 데이터를 백업 파일 내용으로 바꿀까요? 지금 내용은 사라져요.', '바꾸기'))) return;
          S.data = o; S.save(); S.load(); toast('불러왔어요'); V.rerender(false);
        }catch(e){ toast(e.message); }
      } }, '불러오기'))));

  root.appendChild(h('div.card', { style:{ marginTop:'16px', borderColor:'#f3c4c4' } },
    h('h2', '모두 지우기'),
    h('p.sub', '명렬표, 출결, 예시문, 작성한 문장, 저장한 API 키를 이 브라우저에서 모두 지워요. 되돌릴 수 없어요.'),
    h('button.btn.danger', { onclick: async () => {
      if(!(await confirmBox('모두 지우기', '이 브라우저에 저장된 모든 내용을 지울까요? 백업하지 않았다면 되돌릴 수 없어요.', '모두 지우기'))) return;
      S.reset(); KEYSTORE.clearAll(); seed(); toast('모두 지웠어요'); SGB.go('home');
    } }, '모두 지우기')));

  root.appendChild(h('p', { style:{ fontSize:'12.5px', color:'var(--stone)', marginTop:'28px', lineHeight:1.7 } },
    '근거 자료: 2026학년도 학교생활기록부 기재요령(중학교), 고덕중학교 교직원 연수 자료(2026. 12. 7.) 21~39쪽. PDF 읽기: pdf.js (Apache-2.0). 이 도구는 작성 보조 도구이며, 최종 책임과 판단은 입력하는 교사에게 있어요.'));
}

/* ════════ 처음 안내 창: 구독에 따라 AI 연결 방법 안내 (기본 추천: Gemini 무료 API 키) ════════ */
const WELCOME_KEY = 'sgb-welcome';   // 'never' 또는 하루 안 보기 날짜(YYYY-MM-DD)
const today = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
function welcomeWanted(){
  let v = ''; try{ v = localStorage.getItem(WELCOME_KEY) || ''; }catch(e){}
  if(v === 'never' || v === today()) return false;
  const m = AI.mode();
  return !(m === 'api' || m === 'artifact');   // 이미 바로 연결돼 있으면 띄우지 않음
}
function setWelcome(v){ try{ if(v) localStorage.setItem(WELCOME_KEY, v); else localStorage.removeItem(WELCOME_KEY); }catch(e){} }

function welcome(){
  const ai = S.d.settings.ai, G = AI.PROVIDERS.gemini;
  const inClaude = AI.claudeHere() === 'yes';
  const choices = [
    ['none', '구독 안 함', '추천 · 무료'],
    ['chatgpt', 'ChatGPT 유료', 'Plus · Pro'],
    ['gemini', 'Gemini 유료', 'Google AI Pro'],
    ['claude', 'Claude 유료', 'Pro · Max']];
  let pick = 'none';
  const panel = h('div.welcome-panel');
  const tiles = h('div.welcome-choices', { role:'radiogroup', 'aria-label':'지금 쓰는 AI 구독' });
  const drawTiles = () => clear(tiles).append(...choices.map(([k, t, s]) => h('button.welcome-choice' + (k === pick ? '.on' : ''), {
    type:'button', role:'radio', 'aria-checked': String(k === pick), onclick: () => { pick = k; drawTiles(); drawPanel(); } }, h('b', t), h('small', s))));

  // Gemini 키 넣기 (구독 안 함 · Gemini 유료 공통)
  function geminiBox(lead){
    const keyIn = h('input', { type:'password', placeholder: G.keyHint, autocomplete:'off', spellcheck:'false', value: KEYSTORE.get('gemini') });
    const rem = h('input', { type:'checkbox', checked: true });
    const status = h('div.welcome-status');
    const btn = h('button.btn.primary', { onclick: async () => {
      const key = keyIn.value.trim();
      if(!key){ toast('키를 붙여넣어 주세요'); keyIn.focus(); return; }
      KEYSTORE.set(key, rem.checked, 'gemini'); ai.remember = rem.checked; ai.provider = 'gemini'; ai.mode = 'api'; S.save();
      btn.disabled = true; clear(btn).append(h('span.spin'), ' 연결 확인 중…');
      status.className = 'welcome-status'; status.textContent = 'Gemini에 시험 문장을 보내는 중이에요…';
      try{
        status.textContent = '이 키로 쓸 수 있는 가장 좋은 Gemini 모델을 찾는 중이에요… (몇 초 걸려요)';
        await AI.test('gemini', key);
        status.className = 'welcome-status ok'; status.textContent = `연결됐어요! 이 키로 되는 가장 좋은 모델(${(ai.gemini || {}).best || 'Gemini'})을 골라 두었어요. 이제 작성 화면에서 [AI로 초안 쓰기]를 누르면 Gemini가 바로 써 줘요.`;
        setWelcome('never'); pill(); if(location.hash === '#prefs') render(true);
      }catch(err){
        if(err.kind === 'key') KEYSTORE.set('', false, 'gemini');
        status.className = 'welcome-status err'; status.textContent = err.message + (err.kind === 'key' ? ' (저장하지 않았어요)' : '');
        pill();
      }finally{ btn.disabled = false; clear(btn).append('저장하고 연결 시험'); }
    } }, '저장하고 연결 시험');
    return h('div',
      lead ? h('p.welcome-lead', lead) : null,
      h('ol.steps', G.steps.map(t => h('li', h('div', t)))),
      h('div.row', { style:{ margin:'14px 0 16px' } }, h('a.btn', { href: G.keyUrl, target:'_blank', rel:'noopener' }, 'Google AI Studio에서 키 만들기 ↗')),
      h('label.f', { style:{ marginBottom:'8px' } }, h('div.lab', h('b', 'Gemini API 키'), h('span.ask', G.keyHint + ' · 만든 키를 여기에 붙여넣어요')), keyIn),
      h('label.welcome-rem', rem, '이 컴퓨터에 기억하기 (학교 공용 컴퓨터라면 끄세요)'),
      h('div.row', { style:{ marginTop:'12px' } }, btn), status,
      h('p.welcome-note', '카드 등록 없이 무료 사용량 안에서 써요. 무료 사용분은 Google이 서비스 개선에 쓸 수 있어서, 학생 이름은 자동으로 ○○으로 가려 보내요.'));
  }
  function useCopy(app, label){
    ai.mode = 'copy'; ai.app = app; S.save(); pill(); setWelcome('never');
    toast(`${label} 붙여넣기 방식으로 정했어요`);
  }
  function drawPanel(){
    clear(panel);
    if(pick === 'none') panel.appendChild(geminiBox('Google Gemini 무료 API 키를 만들어 넣어 두면, 복사·붙여넣기 없이 사이트에서 바로 초안을 받아요. 3분이면 돼요.'));
    else if(pick === 'gemini') panel.appendChild(geminiBox('Gemini 유료 구독(Google AI Pro)도 API와는 따로예요. 하지만 같은 구글 계정으로 무료 API 키를 바로 만들 수 있어요. 아래대로 만들어 넣으면 사이트에서 바로 써요.'));
    else if(pick === 'chatgpt') panel.appendChild(h('div',
      h('p.welcome-lead', 'ChatGPT 유료 구독(Plus)은 chatgpt.com 안에서만 쓸 수 있어서, 다른 사이트에 바로 연결할 수 없어요. 구독과 API는 따로 결제해야 하거든요.'),
      h('div.welcome-way',
        h('b', '방법 1 · ChatGPT에 붙여넣어 쓰기 (추가 비용 없음)'),
        h('p', '[AI로 초안 쓰기]를 누르면 프롬프트가 복사되고 ChatGPT가 열려요. 붙여넣어 받은 답을 다시 사이트에 붙여넣으면 돼요.'),
        h('button.btn.dark.sm', { onclick: e => { useCopy('chatgpt', 'ChatGPT'); e.currentTarget.textContent = '정했어요 ✓'; } }, 'ChatGPT 붙여넣기로 쓰기')),
      h('div.welcome-way',
        h('b', '방법 2 · 무료 Gemini 키 함께 쓰기 (복붙 없이)'),
        h('p', '복사·붙여넣기가 번거로우면, 무료 Gemini 키를 하나 만들어 두세요. ChatGPT 구독은 그대로 두고 이 사이트에서만 Gemini가 써 줘요.'),
        h('button.btn.sm', { onclick: () => { pick = 'none'; drawTiles(); drawPanel(); } }, 'Gemini 무료 키 안내 보기'))));
    else if(pick === 'claude') panel.appendChild(inClaude
      ? h('div', h('p.welcome-lead', '지금 Claude 버전으로 열어서 키 없이 Claude가 바로 연결돼요. 따로 할 일이 없어요.'),
          h('button.btn.dark.sm', { onclick: () => { ai.mode = 'artifact'; S.save(); pill(); setWelcome('never'); toast('Claude 바로 연결로 정했어요'); } }, '이대로 Claude로 쓰기'))
      : h('div',
          h('p.welcome-lead', 'Claude 유료 구독은 claude.ai 안에서 열 때만 이 사이트에 바로 연결돼요.'),
          h('div.welcome-way',
            h('b', '방법 1 · Claude 버전으로 열기 (키 없이 바로 연결)'),
            h('p', '저장 공간이 따로라서, 여기서 쓰던 내용은 [설정 · 백업]의 백업 파일로 옮겨요.'),
            h('a.btn.dark.sm', { href: CLAUDE_URL, target:'_blank', rel:'noopener' }, 'Claude 버전 열기 ↗')),
          h('div.welcome-way',
            h('b', '방법 2 · 이 주소에서 Claude에 붙여넣어 쓰기'),
            h('p', '프롬프트를 복사해 Claude 앱에 붙여넣고, 답을 다시 붙여넣어요.'),
            h('button.btn.sm', { onclick: e => { useCopy('claude', 'Claude'); e.currentTarget.textContent = '정했어요 ✓'; } }, 'Claude 붙여넣기로 쓰기'))));
  }
  drawTiles(); drawPanel();
  let mo = null;
  mo = modal('AI 연결, 이렇게 하면 가장 편해요', h('div.welcome',
    h('p.welcome-intro', h('span.tag.ok', '추천'), ' 대부분은 ', h('b', 'Google Gemini 무료 API 키'), '면 충분해요. 한 번 넣어 두면 [AI로 초안 쓰기]를 누를 때 사이트 안에서 바로 써 줘요.'),
    h('p.welcome-q', '지금 쓰고 있는 AI 구독이 있나요?'),
    tiles, panel,
    h('p.welcome-note', '나중에 바꾸려면 ', h('a', { href:'#prefs', onclick: () => mo && mo.close() }, '설정 · 백업'), '의 [AI 연결]에서 언제든 고칠 수 있어요. 이 안내는 설정에서 다시 볼 수 있어요.')),
    [{ label:'다시 보지 않기', quiet: true, run: () => setWelcome('never') },
     { label:'오늘 하루 안 보기', quiet: true, run: () => setWelcome(today()) },
     { spacer: true },
     { label:'닫기', primary: true }]);
}
V.welcome = welcome;

/* ── 시작 */
/* ════════ 자동 저장 표시 ════════ */
function savePill(flash){
  const p = $('#savePill'); if(!p) return;
  const st = S.status();
  const tm = st.lastSaved ? st.lastSaved.toLocaleTimeString('ko-KR', { hour:'2-digit', minute:'2-digit' }) : '';
  p.classList.toggle('bad', !st.durable);
  p.lastChild.textContent = !st.durable ? '저장 안 됨 · 백업 필요' : tm ? `저장됨 ${tm}` : '자동 저장';
  if(flash && st.durable){ p.classList.remove('flash'); void p.offsetWidth; p.classList.add('flash'); }
}
function saveInfo(){
  const d = S.d, st = S.status();
  const n = Object.values(d.drafts).reduce((s, b) => s + Object.values(b).filter(x => x && String(x.text || '').trim()).length, 0);
  modal(st.durable ? '쓴 내용은 자동으로 저장돼요' : '지금은 저장이 되지 않아요', h('div.save-info',
    st.durable
      ? h('p', '글자를 입력할 때마다 ', h('b', '이 컴퓨터의 이 브라우저'), '에 바로 저장돼요. 창을 닫거나 새로고침해도 그대로 남아 있어요. 서버로는 보내지 않아요.')
      : h('div.callout.warn', h('div', h('p', h('b', '이 브라우저가 저장을 막고 있어요. '), '새로고침하거나 창을 닫으면 쓴 내용이 사라져요. 지금 백업 파일을 내려받아 두세요.'))),
    h('ul.save-facts',
      h('li', h('b', '지금 저장된 것'), h('span', `작성 문장 ${n}개 · 학생 ${d.students.length}명 · 같은 활동 표현 묶음 ${d.bank.sets.length}개`)),
      h('li', h('b', '마지막 저장'), h('span', st.lastSaved ? st.lastSaved.toLocaleString('ko-KR') : '이번에 연 뒤로는 아직 없음')),
      h('li', h('b', '저장 위치'), h('span', AI.inClaudeSite() ? 'Claude 버전 (claude.ai) 전용 저장 공간' : location.host + ' 주소 전용 저장 공간'))),
    h('div.callout', h('div',
      h('p', h('b', '이럴 때는 보이지 않아요. '), '다른 컴퓨터, 다른 브라우저, 시크릿 창, 브라우저 기록 삭제 후, 그리고 웹사이트 주소와 Claude 버전 사이(저장 공간이 서로 따로예요).'),
      h('p', '옮기거나 지켜 두려면 백업 파일을 내려받아 두고, 다른 곳에서 [설정 · 백업]의 불러오기로 열어요.')))),
    [{ label:'설정 · 백업', run: () => SGB.go('prefs') }, { spacer: true },
     { label:'백업 파일 내려받기', primary: true, run: () => { SGB.download(`생기부작성실_백업_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(S.d, null, 1)); return false; } }]);
}

function start(){
  S.load(); seed();
  try{ if(navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); }catch(e){}   // 브라우저가 임의로 지우지 않게 요청
  document.addEventListener('sgb:saved', () => savePill(true));
  const sp = $('#savePill'); if(sp) sp.addEventListener('click', saveInfo);
  savePill(false);
  AI.initArtifact().then(() => {
    pill(); if(location.hash === '#prefs') render(true);
    // 처음 안내 창은 저절로 띄우지 않아요 (설정 · 백업의 [처음 안내 다시 보기]로 볼 수 있어요)
  });
  SGB.initDownloads();
  window.addEventListener('hashchange', () => render(false));
  window.addEventListener('pagehide', () => S.save());   // 창을 닫거나 다른 탭으로 갈 때 마지막 입력까지 저장
  // Ctrl+Z 되돌리기 · Ctrl+Y(또는 Ctrl+Shift+Z) 다시 하기
  // 글자 칸 안에서는 브라우저의 글자 되돌리기가 먼저, 더 되돌릴 글자가 없으면 사이트 전체 되돌리기
  document.addEventListener('keydown', e => {
    if(!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
    const k = e.key.toLowerCase();
    const redo = k === 'y' || (k === 'z' && e.shiftKey);
    if(!(k === 'z' || k === 'y')) return;
    if(document.querySelector('.modal-bg:not(.closing)')) return;   // 창이 열려 있으면 그 안의 글자만
    const go = () => {
      if(!(redo ? S.redo() : S.undo())){ toast(redo ? '다시 할 것이 없어요' : '더 되돌릴 것이 없어요'); return; }
      render(true);
      toast(redo ? '다시 했어요' : '되돌렸어요 · 다시 하려면 Ctrl+Y');
    };
    const t = e.target;
    const typing = t && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|search|number|email|url|tel|password)?$/.test(t.type || '')));
    if(!typing){ e.preventDefault(); go(); return; }
    const before = t.value;
    setTimeout(() => { if(t.value === before && document.contains(t)) go(); }, 30);
  });
  $$('[data-ico]').forEach(el => { el.innerHTML = svg(el.dataset.ico); });   // 정적 아이콘
  $('#menuBtn').addEventListener('click', () => $('#side').classList.toggle('open'));
  render(false);
}
if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
