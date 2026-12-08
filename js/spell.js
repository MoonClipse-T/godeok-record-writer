/* 맞춤법 검사 — ① 이 사이트 규칙으로 바로 찾기 ② 연결된 AI로 더 꼼꼼히. 고칠지는 하나씩 선생님이 정함 */
(function(){
'use strict';
const { S, h, clear, toast, modal } = SGB;
const AI = SGB_AI;

/* 받침 확인: ㄹ=8, ㄴ=4 */
function jong(ch){ const c = (ch || '').charCodeAt(0); return c >= 0xAC00 && c <= 0xD7A3 ? (c - 0xAC00) % 28 : -1; }
const lastJong = w => jong(w.slice(-1));

/* 자주 틀리는 말 [틀린 말, 바른 말, 이유, 낱말 처음에서만] */
const WORDS = [
  ['됬', '됐', '‘되었’을 줄이면 ‘됐’이에요.'],
  ['되서', '돼서', '‘되어서’를 줄이면 ‘돼서’예요.'],
  ['되요', '돼요', '‘되어요’를 줄이면 ‘돼요’예요.'],
  ['않되', '안 되', '‘아니 되’는 ‘안 되’로 띄어 써요.'],
  ['몇일', '며칠', '‘며칠’이 바른 말이에요.'],
  ['몇 일', '며칠', '‘며칠’이 바른 말이에요.'],
  ['왠만', '웬만', '‘웬만하다’가 바른 말이에요.'],
  ['왠일', '웬일', '‘웬일’이 바른 말이에요.'],
  ['금새', '금세', '‘금시에’가 줄어든 ‘금세’예요.'],
  ['희안', '희한', '‘희한하다’가 바른 말이에요.'],
  ['역활', '역할', '‘역할’이 바른 말이에요.'],
  ['오랫만', '오랜만', '‘오랜만’이 바른 말이에요.'],
  ['일일히', '일일이', '‘일일이’가 바른 말이에요.'],
  ['깨끗히', '깨끗이', '‘깨끗이’가 바른 말이에요.'],
  ['꼼꼼이', '꼼꼼히', '‘꼼꼼히’가 바른 말이에요.'],
  ['솔직이', '솔직히', '‘솔직히’가 바른 말이에요.'],
  ['꾸준이', '꾸준히', '‘꾸준히’가 바른 말이에요.'],
  ['틈틈히', '틈틈이', '‘틈틈이’가 바른 말이에요.'],
  ['곰곰히', '곰곰이', '‘곰곰이’가 바른 말이에요.'],
  ['번번히', '번번이', '‘번번이’가 바른 말이에요.'],
  ['나날히', '나날이', '‘나날이’가 바른 말이에요.'],
  ['무난이', '무난히', '‘무난히’가 바른 말이에요.'],
  ['문안하', '무난하', '‘무난하다’가 바른 말이에요.'],
  ['바램', '바람', '‘바라다’의 명사형은 ‘바람’이에요.'],
  ['삼가하', '삼가', '‘삼가다’가 바른 말이에요(삼가하다 ×).'],
  ['들어나', '드러나', '‘보이게 되다’는 ‘드러나다’예요.'],
  ['들어내', '드러내', '‘보이게 하다’는 ‘드러내다’예요.'],
  ['들어냄', '드러냄', '‘보이게 하다’는 ‘드러내다’예요.'],
  ['들어남', '드러남', '‘보이게 되다’는 ‘드러나다’예요.'],
  ['제작년', '재작년', '‘재작년’이 바른 말이에요.'],
  ['구지', '굳이', '‘굳이’가 바른 말이에요.', true],
  ['있슴', '있음', '명사형은 ‘-음’으로 써요(있음).'],
  ['없슴', '없음', '명사형은 ‘-음’으로 써요(없음).'],
  ['했슴', '했음', '명사형은 ‘-음’으로 써요(했음).'],
  ['였슴', '였음', '명사형은 ‘-음’으로 써요(였음).'],
  ['갯수', '개수', '‘개수’는 사이시옷 없이 써요.'],
  ['댓가', '대가', '‘대가’는 사이시옷 없이 써요.'],
  ['설레임', '설렘', '‘설레다’의 명사형은 ‘설렘’이에요.'],
  ['함으로서', '함으로써', '방법·수단을 말할 때는 ‘-ㅁ으로써’예요.'],
  ['짜집기', '짜깁기', '‘짜깁기’가 바른 말이에요.'],
  ['통채로', '통째로', '‘통째로’가 바른 말이에요.'],
  ['요컨데', '요컨대', '‘요컨대’가 바른 말이에요.'],
  ['가르키', '가리키', '‘가리키다(손가락으로 짚다)’예요.'],
  ['할께', '할게', '‘-ㄹ게’로 써요.'], ['볼께', '볼게', '‘-ㄹ게’로 써요.'], ['줄께', '줄게', '‘-ㄹ게’로 써요.'],
  ['어떻해', '어떡해', '‘어떻게 해’를 줄이면 ‘어떡해’예요.'],
  ['예기', '얘기', '‘이야기’를 줄이면 ‘얘기’예요.', true],
  ['어의없', '어이없', '‘어이없다’가 바른 말이에요.']
];
const NOT_GEOT = ['별', '날', '들', '탈'];   // 별것·날것·들것·탈것은 한 낱말

function check(text){
  const t = String(text || '');
  const out = [];
  const push = (i, from, to, why) => { if(from !== to) out.push({ i, from, to, why, src:'규칙' }); };
  // 1. 자주 틀리는 말
  for(const [w, r, why, startOnly] of WORDS){
    let i = -1;
    while((i = t.indexOf(w, i + 1)) >= 0){
      if(startOnly && i > 0 && /[가-힣]/.test(t[i - 1])) continue;
      push(i, w, r, why);
    }
  }
  const each = (re, fn) => { re.lastIndex = 0; let m; while((m = re.exec(t))){ fn(m); if(m[0].length === 0) re.lastIndex++; } };
  // 2. 부정의 ‘안’ 띄어쓰기
  each(/(^|[\s(“"'])안(되|돼)/g, m => push(m.index + m[1].length, '안' + m[2], '안 ' + m[2], '부정의 ‘안’은 뒤 말과 띄어 써요.'));
  // 3. -ㄹ 수 있다/없다
  each(/([가-힣]+)수\s?(있|없)/g, m => { if(lastJong(m[1]) === 8) push(m.index, m[0], m[1] + ' 수 ' + m[2], '‘-ㄹ 수 있다/없다’의 ‘수’는 띄어 써요.'); });
  each(/([가-힣]) 수(있|없)/g, m => { if(jong(m[1]) === 8) push(m.index, m[0], m[1] + ' 수 ' + m[2], '‘수’ 다음의 ‘있다/없다’도 띄어 써요.'); });
  // 4. -ㄹ 때 / -ㄹ 뿐 / -ㄴ·ㄹ 것
  each(/([가-힣]+)(때|뿐)(?=[가-힣\s.,]|$)/g, m => { if(lastJong(m[1]) === 8 && m[1].length >= 1 && !/^(이|그|저|어느)$/.test(m[1])) push(m.index, m[0], m[1] + ' ' + m[2], `‘-ㄹ ${m[2]}’의 ‘${m[2]}’는 띄어 써요.`); });
  each(/([가-힣]+)것(?=[이을은에으과도만\s.,]|$)/g, m => {
    const j = lastJong(m[1]);
    if((j === 8 || j === 4) && !NOT_GEOT.includes(m[1])) push(m.index, m[0], m[1] + ' 것', '‘것’은 앞말과 띄어 써요.');
  });
  // 5. 보조 용언
  each(/([가-힣])고있/g, m => push(m.index, m[0], m[1] + '고 있', '‘-고 있다’는 띄어 써요.'));
  each(/([가-힣])지않/g, m => push(m.index, m[0], m[1] + '지 않', '‘-지 않다’는 띄어 써요.'));
  each(/것같/g, m => push(m.index, '것같', '것 같', '‘것 같다’는 띄어 써요.'));
  // 6. 문장 부호·띄어쓰기
  each(/ +([.,])/g, m => push(m.index, m[0], m[1], '문장 부호 앞에는 빈칸을 두지 않아요.'));
  each(/([.,])(?=[가-힣])/g, m => push(m.index, m[1], m[1] + ' ', '문장 부호 뒤에는 한 칸 띄어요.'));
  each(/ {2,}/g, m => push(m.index, m[0], ' ', '빈칸이 두 번 들어갔어요.'));
  // 7. 같은 낱말 두 번
  each(/(^|\s)([가-힣]{2,})\s+\2(?=[\s.,]|$)/g, m => push(m.index + m[1].length, m[0].slice(m[1].length), m[2], '같은 낱말이 두 번 들어갔어요.'));
  // 겹치는 것 정리 (앞에서부터, 먼저 찾은 것 우선)
  out.sort((a, b) => a.i - b.i || b.from.length - a.from.length);
  const res = []; let end = -1;
  for(const s of out){ if(s.i >= end){ res.push(s); end = s.i + s.from.length; } }
  return res;
}

/* AI로 검사: 내용·문체는 그대로, 맞춤법·띄어쓰기·오탈자만 */
async function aiCheck(text){
  const system = [
    '너는 한국어 맞춤법·띄어쓰기 교정기다. 입력은 중학교 학교생활기록부 문장이다.',
    '- 맞춤법, 띄어쓰기, 오탈자, 문장 부호만 찾는다. 내용·어휘 선택·문체·명사형 종결(~함, ~임, ~보임)은 바꾸지 않는다.',
    '- 확실히 틀린 곳만 고른다. 고칠 곳이 없으면 [] 만 출력한다.',
    '- 반드시 JSON 배열만 출력한다. 설명 문장, 코드 블록 표시를 쓰지 않는다.',
    '- 형식: [{"from":"원문에 있는 그대로의 짧은 구절(2~12자)","to":"고친 구절","why":"한국어로 짧은 이유"}]',
    '- from은 원문 글자와 띄어쓰기가 완전히 같아야 한다. ○○은 가린 이름이므로 고치지 않는다.'
  ].join('\n');
  const out = await AI.run({ system, user: '다음 문장의 맞춤법을 검사해 줘.\n\n' + AI.mask(text) });
  const m = String(out || '').match(/\[[\s\S]*\]/);
  if(!m) throw new Error('AI 답을 읽지 못했어요. 다시 시도해 주세요.');
  let arr; try{ arr = JSON.parse(m[0]); }catch(e){ throw new Error('AI 답을 읽지 못했어요. 다시 시도해 주세요.'); }
  return (Array.isArray(arr) ? arr : []).filter(x => x && x.from && typeof x.to === 'string' && x.from !== x.to && text.includes(x.from))
    .map(x => ({ i: text.indexOf(x.from), from: String(x.from), to: String(x.to), why: String(x.why || ''), src:'AI' }));
}

/* 지금 글에서 제안이 있는 자리 (앞뒤 글이 바뀌었으면 가장 가까운 곳) */
function locate(text, s){
  if(text.substr(s.i, s.from.length) === s.from) return s.i;
  let best = -1, i = -1;
  while((i = text.indexOf(s.from, i + 1)) >= 0){ if(best < 0 || Math.abs(i - s.i) < Math.abs(best - s.i)) best = i; }
  return best;
}

/* 검사 창: getText()/setText(t) 로 글을 읽고 고침 */
function open(getText, setText, opts){
  opts = opts || {};
  const text0 = getText();
  if(!String(text0).trim()){ toast('검사할 문장이 없어요'); return; }
  let items = check(text0).map(x => Object.assign(x, { state:'' }));
  const list = h('ol.spell-list');
  const summary = h('p.spell-sum');
  const allBtn = h('button.btn.primary.sm', { onclick: () => applyAll() }, '남은 곳 모두 고치기');
  const aiBtn = h('button.btn.sm', { onclick: () => runAI() }, `AI로 더 꼼꼼히 검사 · ${AI.modeLabel()}`);

  function ctx(t, s){
    const i = locate(t, s);
    if(i < 0) return h('span.spell-ctx', h('del', s.from), ' → ', h('ins', s.to));
    const a = t.slice(Math.max(0, i - 16), i), b = t.slice(i + s.from.length, i + s.from.length + 16);
    return h('span.spell-ctx', (i > 16 ? '…' : '') + a, h('del', s.from), h('ins', s.to), b + (i + s.from.length + 16 < t.length ? '…' : ''));
  }
  function draw(){
    const t = getText();
    clear(list);
    const left = items.filter(x => !x.state).length;
    summary.textContent = items.length ? `고칠 만한 곳 ${items.length}곳 · 남은 곳 ${left}곳` : '이 사이트 규칙으로는 고칠 곳을 찾지 못했어요.';
    allBtn.disabled = !left || undefined;
    if(!items.length) list.appendChild(h('li.spell-empty', '자주 틀리는 말과 띄어쓰기를 살펴봤어요. 더 꼼꼼히 보려면 [AI로 더 꼼꼼히 검사]를 눌러 보세요.'));
    items.forEach(s => {
      list.appendChild(h('li.spell-row' + (s.state ? '.done' : ''),
        h('div.spell-body', ctx(t, s), h('small', h('span.tag' + (s.src === 'AI' ? '.sky' : '.gray'), s.src), ' ', s.why)),
        s.state ? h('span.spell-state', s.state === 'fix' ? '고침' : '그대로 둠')
          : h('div.spell-act',
            h('button.btn.sm.dark', { onclick: () => fix(s) }, '고치기'),
            h('button.btn.ghost.sm', { onclick: () => { s.state = 'skip'; draw(); } }, '그대로'))));
    });
  }
  function fix(s){
    const t = getText(), i = locate(t, s);
    if(i < 0){ s.state = 'skip'; toast('그 자리를 찾지 못했어요. 이미 고쳐졌을 수 있어요'); draw(); return; }
    setText(t.slice(0, i) + s.to + t.slice(i + s.from.length));
    s.state = 'fix'; draw();
  }
  function applyAll(){
    let t = getText();
    const todo = items.filter(x => !x.state).map(s => ({ s, i: locate(t, s) })).filter(x => x.i >= 0).sort((a, b) => b.i - a.i);
    let end = Infinity;
    for(const { s, i } of todo){
      if(i + s.from.length > end){ s.state = 'skip'; continue; }   // 겹치면 건너뜀
      t = t.slice(0, i) + s.to + t.slice(i + s.from.length); s.state = 'fix'; end = i;
    }
    items.filter(x => !x.state).forEach(x => x.state = 'skip');
    setText(t); draw(); toast('고쳤어요. 다시 한번 읽어 봐 주세요');
  }
  async function runAI(){
    aiBtn.disabled = true; clear(aiBtn).append(h('span.spin'), ' AI가 살펴보는 중…');
    try{
      const t = getText();
      const found = await aiCheck(t);
      let added = 0;
      for(const s of found){
        if(items.some(x => !x.state && x.from === s.from && x.to === s.to)) continue;
        if(items.some(x => !x.state && s.i < x.i + x.from.length && x.i < s.i + s.from.length)) continue;   // 규칙과 같은 자리
        s.state = ''; items.push(s); added++;
      }
      items.sort((a, b) => (a.state ? 1 : 0) - (b.state ? 1 : 0) || a.i - b.i);
      toast(added ? `AI가 ${added}곳을 더 찾았어요` : 'AI도 더 고칠 곳을 찾지 못했어요');
      draw();
    }catch(e){
      if(!e.cancel && e.name !== 'AbortError') toast(e.message || 'AI 검사에 실패했어요');
    }finally{
      aiBtn.disabled = false; clear(aiBtn).append('AI로 다시 검사');
    }
  }
  draw();
  modal(opts.title || '맞춤법 검사', h('div',
    h('p', { style:{ fontSize:'13.5px', color:'var(--slate)', marginTop:0 } }, '고칠지는 하나씩 정해요. [고치기]를 누르면 문장에 바로 반영되고, 마음에 들지 않으면 작성 칸에서 다시 고칠 수 있어요.'),
    h('div.row', { style:{ marginBottom:'6px' } }, allBtn, aiBtn),
    summary, list,
    h('p', { style:{ fontSize:'12px', color:'var(--stone)', margin:'12px 0 0', lineHeight:1.6 } }, '규칙 검사는 자주 틀리는 말·띄어쓰기만 봐요. AI 검사는 학생 이름을 ○○으로 가리고 문장만 보내요. 최종 확인은 꼭 직접 해 주세요.')),
    [{ label:'닫기', primary: true }]);
}

window.SGB_SPELL = { check, aiCheck, open };
})();
