/* AI 연결 — ① Claude 아티팩트(sample) ② 개인 API 키 ③ 프롬프트 복사
   학생 이름·번호는 절대 보내지 않음(명렬표의 이름은 자동으로 가림). */
(function(){
'use strict';
const { S, KEYSTORE } = SGB;

let samplePromise = null, sampleFn = null;
function initArtifact(){
  if(samplePromise) return samplePromise;
  if(!(window.claude && typeof window.claude.use === 'function')) return (samplePromise = Promise.resolve(null));
  samplePromise = window.claude.use('sample').then(f => (sampleFn = f || null)).catch(() => null);
  return samplePromise;
}
function mode(){
  const m = S.d.settings.ai.mode;
  if(m !== 'auto') return m;
  if(sampleFn) return 'artifact';
  if(KEYSTORE.get()) return 'api';
  return 'copy';
}
/* 붙여넣기로 쓰는 AI 앱 (휴대폰·태블릿에서는 링크가 설치된 앱으로 열림) */
const APPS = {
  chatgpt: { name:'ChatGPT', url:'https://chatgpt.com/' },
  gemini:  { name:'Gemini',  url:'https://gemini.google.com/app' },
  claude:  { name:'Claude',  url:'https://claude.ai/new' },
  other:   { name:'다른 AI', url:'' }
};
function app(){ return APPS[S.d.settings.ai.app] ? S.d.settings.ai.app : 'chatgpt'; }
function modeLabel(m){
  m = m || mode();
  if(m === 'copy') return APPS[app()].name + ' 앱에 붙여넣기';
  return { artifact:'Claude 연결됨', api:'내 API 키', auto:'자동' }[m];
}

/* 학생 이름 가리기 */
function mask(t){
  let s = String(t || '');
  const names = (S.d.students || []).map(x => x.name).filter(n => n && n.length >= 2).sort((a, b) => b.length - a.length);
  for(const n of names) s = s.split(n).join('○○');
  return s;
}

/* ── 프롬프트 */
const STYLE = [
  '입력 주체는 교사이다. 교사가 관찰·평가한 사실을 객관적으로 서술한다.',
  '아래 [교사 입력]에 있는 사실만 사용한다. 입력에 없는 활동, 결과물, 수치, 장면, 성과, 감정은 절대 지어내지 않는다. 과장하지 않는다.',
  '문장은 명사형 어미(~함, ~임, ~보임, ~드러남 등)로 끝낸다. "~했다", "~한다", "~입니다" 같은 종결은 쓰지 않는다.',
  '학생 이름, "학생은", "나는/저는" 같은 주어는 쓰지 않는다. 학생 자신의 1인칭 표현을 쓰지 않는다.',
  '줄바꿈, 번호, 글머리 기호, 특수문자(★, ※, → 등), 큰따옴표 강조를 쓰지 않고 한 문단으로 쓴다.',
  '한글로 쓴다. 영문은 CEO, PD, UCC, IT, POP, CF, TV, PAPS, SNS, PPT, AI 같은 일반화된 명사와 도서명·저자명 같은 고유 명사만 허용한다.',
  '구체적인 기관명, 상호명(유튜브, 네이버, 챗GPT 등은 일반 명사로 바꿈), 대학명, 강사명은 쓰지 않는다.',
  '대회·수상, 방과후학교, 소논문·논문, 공인어학시험·인증시험, 자격증, 특허, 도서 출간, 해외 활동, 장학, 부모의 직업·사회경제적 지위에 관한 내용은 입력에 있더라도 문장에 넣지 않는다.',
  '"성실함", "우수함" 같은 평가어만 나열하지 말고, 그렇게 판단한 구체적 행동 근거와 함께 쓴다.',
  '활동을 단순 나열하지 말고, 그 학생만의 개별적 특성과 변화·성장이 드러나게 쓴다.'
];
const AREA_STYLE = {
  seteuk: '교과학습발달상황의 과목별 세부능력 및 특기사항이다. 성취기준에 따른 성취수준의 특성, 학습활동 참여도 및 태도가 드러나게 쓰고, 성취기준 문장을 그대로 옮기지 말고 "무엇을 어떻게 할 수 있었는지"로 쓴다. 수업 중 관찰한 내용만 쓴다.',
  haengteuk: '행동특성 및 종합의견이다. 학생을 총체적으로 이해할 수 있도록 성품·태도·관계·성장을 행동 근거와 함께 쓴다. 단점을 쓸 때는 반드시 변화 가능성과 함께 쓴다. 자율·동아리 등 창의적 체험활동 실적을 그대로 반복하지 않는다.',
  club: '창의적 체험활동 동아리활동 특기사항이다. 동아리명은 NEIS가 자동으로 붙이므로 문장 앞에 쓰지 않는다. 역할, 실제 활동, 참여도·협력도·열성도가 드러나게 쓴다. 활동 일자는 쓰지 않는다.',
  jayul: '창의적 체험활동 자율·자치활동 특기사항 중 이 학생 개인에 대한 부분이다. 활동 결과의 평가보다 활동 과정의 행동 특성, 참여도, 협력도를 쓴다. 활동 일자는 쓰지 않는다. 임원 문구가 주어지면 문장 맨 앞에 그대로 둔다.',
  career: '창의적 체험활동 진로활동 특기사항 중 이 학생 개인에 대한 부분이다. 진로검사·상담·진로활동에서 드러난 흥미, 적성, 진로 탐색 과정과 변화를 쓴다. 활동 일자와 외부 기관명은 쓰지 않는다. 희망분야는 별도 칸이므로 문장 안에서 "희망분야:"처럼 따로 표기하지 않는다.'
};
function ruleText(area){
  const keys = ['common_prohibit', 'narrative_style', 'gd_notes'].concat((window.AREAS[area] || {}).ruleKeys || []);
  const X = window.RULE_EXCERPTS || {};
  return Array.from(new Set(keys)).filter(k => X[k] && X[k].t).map(k => `【${X[k].src}】\n${X[k].t}`).join('\n\n');
}
function buildPrompt(p){
  // p: {area, targetChars, limitChars, lines:[[label, value]], common, extra}
  const sys = [
    '당신은 한국 중학교 교사의 학교생활기록부 서술형 항목 문장 다듬기(윤문)를 돕는 보조자입니다.',
    '최종 판단과 입력은 교사가 하며, 당신이 쓴 글은 교사가 검토할 초안입니다.',
    '',
    '[작성 원칙]', ...STYLE.map((s, i) => `${i + 1}. ${s}`),
    '', '[항목 안내] ' + AREA_STYLE[p.area],
    '', '[분량] 한글 기준 약 ' + p.targetChars + '자. 어떤 경우에도 ' + p.limitChars + '자를 넘지 않는다(공백 포함).',
    '', '[출력 형식] 완성된 문장만 출력한다. 제목, 설명, 따옴표, 머리말을 붙이지 않는다.',
    '입력 중 원칙 때문에 넣지 않은 내용이 있으면, 문장 다음 줄에 "---"를 쓰고 그 아래에 "제외: 내용 — 이유" 형식으로 짧게 적는다. 없으면 "---" 이하를 쓰지 않는다.',
    '', '[참고: 학교생활기록부 기재요령 및 학교 연수자료 원문 발췌]', ruleText(p.area)
  ].join('\n');
  const body = p.lines.filter(([, v]) => String(v || '').trim()).map(([k, v]) => `- ${k}: ${String(v).trim()}`).join('\n');
  let user = `[항목] ${window.AREAS[p.area].full}\n\n[교사 입력]\n${body || '(입력 없음)'}`;
  if(p.common) user += `\n\n[이미 들어갈 학교 공통 활동 문장 — 내용을 반복하지 말 것]\n${p.common}`;
  if(p.extra) user += `\n\n[교사의 추가 요청]\n${p.extra}`;
  user += '\n\n위 입력만 근거로 작성해 주세요.';
  return { system: mask(sys), user: mask(user) };
}
function refinePrompt(base, current, ask){
  return { system: base.system, messages: [
    { role:'user', content: base.user },
    { role:'assistant', content: mask(current) },
    { role:'user', content: mask(`수정 요청: ${ask}\n\n작성 원칙과 분량을 그대로 지키고, 입력에 없는 사실은 추가하지 마세요. 수정한 문장 전체만 출력하세요(제외 내용이 있으면 --- 아래에).`) }
  ]};
}
function splitResult(t){
  const s = String(t || '').trim().replace(/^["“]|["”]$/g, '');
  const parts = s.split(/\n\s*-{3,}\s*\n?/);
  let notes = (parts[1] || '').trim();
  if(/^(제외\s*[:：]?\s*)?(없음|해당\s?없음|없습니다)\.?$/.test(notes)) notes = '';
  return { text: parts[0].replace(/\s*\n+\s*/g, ' ').trim(), notes };
}

/* ── 호출 */
async function run(prompt, opts){
  // prompt: {system, user} 또는 {system, messages}
  opts = opts || {};
  const messages = prompt.messages || [{ role:'user', content: prompt.user }];
  const m = mode();
  if(m === 'artifact' && sampleFn){
    const input = messages.map((x, i) => i === 0 ? { role: x.role, content: prompt.system + '\n\n=====\n\n' + x.content } : x);
    try{
      const r = await sampleFn(input, { onText: opts.onText ? (e => opts.onText(e.text)) : undefined, signal: opts.signal, modelTier: 'default', cache: false });
      return r.text;
    }catch(e){
      if(e && e.code === 'not_granted') throw new Error('Claude 사용 권한이 허용되지 않았어요. 설정에서 다른 연결 방식을 고르거나 권한을 허용해 주세요.');
      if(e && e.code === 'rate_limited') throw new Error('요청이 많아 잠시 쉬어야 해요. 1분쯤 뒤에 다시 눌러 주세요.');
      throw new Error((e && e.message) || 'Claude 호출에 실패했어요.');
    }
  }
  if(m === 'api'){
    const key = KEYSTORE.get();
    if(!key) throw new Error('설정에서 API 키를 먼저 입력해 주세요.');
    const call = async (version) => fetch('https://api.anthropic.com/v1/messages', {
      method:'POST', signal: opts.signal,
      headers:{ 'content-type':'application/json', 'x-api-key': key, 'anthropic-version': version, 'anthropic-dangerous-direct-browser-access':'true' },
      body: JSON.stringify({ model: S.d.settings.ai.model || 'claude-opus-5-5', max_tokens: 4000, system: prompt.system, messages })
    });
    let res = await call('2023-06-01');
    let data = await res.json().catch(() => ({}));
    if(!res.ok){
      const msg = (data.error && data.error.message) || res.status;
      if(res.status === 401) throw new Error('API 키가 올바르지 않아요. 설정에서 다시 확인해 주세요.');
      if(res.status === 429) throw new Error('요청 한도에 걸렸어요. 잠시 뒤 다시 시도해 주세요.');
      throw new Error('API 오류: ' + msg);
    }
    if(data.stop_reason === 'refusal') throw new Error('AI가 이 요청에 답하지 않았어요. 입력 내용을 확인해 주세요.');
    const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    if(opts.onText) opts.onText(text);
    return text;
  }
  // 복사 모드
  return copyFlow(prompt, messages);
}
function promptAsText(prompt, messages){
  const conv = messages.map(x => (x.role === 'user' ? '' : '[이전 답변]\n') + x.content).join('\n\n');
  return prompt.system + '\n\n=====\n\n' + conv;
}
function copyFlow(prompt, messages){
  const { h, modal, copyText } = SGB;
  return new Promise((resolve, reject) => {
    const full = promptAsText(prompt, messages);
    const ta = h('textarea', { rows: 8, placeholder:'AI 답변을 여기에 붙여넣어 주세요' });
    let done = false;
    const actRow = h('div.row', { style:{ marginBottom:'12px' } });
    const drawAct = () => {
      const a = APPS[app()];
      SGB.clear(actRow).append(
        a.url
          ? h('a.btn.primary', { href: a.url, target:'_blank', rel:'noopener', onclick: () => { copyText(full); } }, `프롬프트 복사하고 ${a.name} 열기`)
          : h('button.btn.primary', { onclick: () => copyText(full) }, '프롬프트 복사'),
        a.url ? h('button.btn', { onclick: () => copyText(full) }, '복사만') : null,
        h('span', { style:{ fontSize:'12.5px', color:'var(--steel)' } }, `${full.length.toLocaleString()}자 · 기재요령 원문 포함`));
    };
    const appSeg = h('div.seg', Object.entries(APPS).map(([k, a]) => h('button' + (k === app() ? '.on' : ''), { onclick: e => {
      S.d.settings.ai.app = k; S.save(); Array.from(appSeg.children).forEach(b => b.classList.toggle('on', b === e.target)); drawAct();
    } }, a.name)));
    drawAct();
    const m = modal('AI 앱에 붙여넣어 쓰기', h('div',
      h('div.row', { style:{ marginBottom:'12px' } }, h('b', { style:{ fontSize:'14px', color:'var(--ink)' } }, '내가 쓰는 AI'), appSeg),
      h('div.callout.info', h('span.ic', 'ⓘ'), h('div',
        h('p', '1) 아래 버튼을 누르면 프롬프트가 복사되고 AI가 새 창(휴대폰·태블릿은 앱)으로 열려요. 대화창에 붙여넣기(Ctrl+V) 하세요.'),
        h('p', '2) AI가 쓴 문장을 복사해 아래 칸에 붙여넣고 [가져오기]를 누르세요.'),
        h('p', '학생 이름은 ○○으로 가려져 있어요. AI 앱 설정에서 "대화를 학습에 사용"을 꺼 두기를 권해요.'))),
      actRow,
      h('details.src', h('summary', '프롬프트 내용 보기'), h('pre', full)),
      h('label.f', { style:{ marginTop:'14px' } }, h('div.lab', h('b', 'AI 답변 붙여넣기')), ta)
    ), [
      { label:'취소', run: () => { done = true; reject(Object.assign(new Error('취소했어요.'), { cancel: true })); } },
      { label:'가져오기', primary: true, run: () => { if(!ta.value.trim()){ SGB.toast('답변을 붙여넣어 주세요'); return false; } done = true; resolve(ta.value); } }
    ]);
    m.box.parentNode.addEventListener('click', e => { if(e.target === m.box.parentNode && !done){ done = true; reject(Object.assign(new Error('취소했어요.'), { cancel: true })); } });
  });
}
async function test(){
  const r = await run({ system:'짧게 답하세요.', user:'"연결 확인"이라고만 답하세요.' });
  return r;
}

window.SGB_AI = { APPS, app, initArtifact, mode, modeLabel, buildPrompt, refinePrompt, splitResult, run, mask, test, promptAsText };
})();
