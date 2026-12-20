/* 쉬운 기재 기준 · 원문 검색 */
(function(){
'use strict';
const { S, h, clear, modal, highlight } = SGB;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

const NEVER = [
  ['대회', '교내·교외 대회 참여 사실, 성적, 수상 실적. 대회명을 "행사"로 바꿔 쓰는 것도 안 돼요.'],
  ['수상', '수상 경력은 [수상경력] 항목에만. 교외상(표창장·감사장·공로상 포함)은 어디에도 못 써요.'],
  ['방과후학교', '방과후학교 활동은 세특·행특을 포함해 입력할 수 없어요.'],
  ['논문 · 소논문', '학회지 투고·발표, 연구보고서(소논문) 관련 내용. "탐구 보고서"로 바꿔 쓰는 편법도 금지.'],
  ['어학시험 · 인증시험', '공인어학시험, 교내·외 인증시험 참여 사실과 성적.'],
  ['자격증', '자격증 명칭과 취득 사실.'],
  ['특허 · 출간', '지식재산권(특허·실용신안·상표·디자인) 출원·등록, 도서 출간 사실.'],
  ['해외 활동', '어학연수, 해외 봉사활동 등 해외 활동 실적.'],
  ['장학', '장학생·장학금 관련 내용.'],
  ['부모 직업', '부모(친인척 포함)의 직종·직업·직장·직위를 짐작하게 하는 내용.'],
  ['기관명 · 상호명', '구체적인 대학명, 기관명, 상호명, 강사명. (예: 유튜브 → 동영상 공유 플랫폼)'],
  ['셀프 학생부', '학생에게 써 오게 하거나 "나는/저는"처럼 학생이 쓴 듯한 표현.'],
  ['AI 그대로 입력', 'AI가 만든 글을 그대로 붙여넣기. 반드시 허위·과장 여부와 유의사항을 직접 확인한 뒤 고쳐서 입력.']
];
const DO = [
  ['~함, ~임, ~보임으로 끝내기', '명사형 어미로 종결하고 현재형으로 서술해요. "~했다", "~하였음" 같은 과거형은 쓰지 않아요.'],
  ['본 장면 + 드러난 특성', '"성실함"만 쓰지 말고 성실하다고 본 장면을 함께. 관찰 → 특성 순서가 자연스러워요.'],
  ['나열보다 그 학생만의 모습', '활동 이름을 늘어놓기보다 역할, 참여 과정, 변화와 성장이 보이게.'],
  ['한글로, 한 문단으로', '특수문자·번호 기호 없이. 영문은 CEO, PD, UCC, IT, TV, PAPS, SNS, PPT, AI 같은 일반화된 명사나 도서명·저자명만.'],
  ['단점은 변화 가능성과 함께', '누가기록된 사실에 근거하고, 가급적 부정적인 내용은 피해요.'],
  ['NEIS에 직접 입력하고 출력 확인', '다른 프로그램에서 복사해 넣으면 글자가 깨질 수 있으니 등록 후 꼭 출력해서 확인해요.']
];
const AREA_EXTRA = {
  seteuk: { x:['성취기준 문장을 그대로 옮겨 적기', '과제형 수행평가 내용 (수행평가는 수업 중에 실시)', '영재교육원 수료 내용을 세특 본문에 (→ "영재교육 기록사항"에만, 기관명 없이)'],
            o:['수업·수행평가에서 직접 관찰한 장면', '지식·이해, 과정·기능, 가치·태도가 드러나는 성취수준의 특성', '체육·예술: 실기능력, 교과적성, 참여도 및 태도', '발명교육 수료는 과학 또는 기술·가정 세특에만 (지역·기관명 없이)'] },
  haengteuk: { x:['대회 참가·수상 (예: 모범상 수상, 체육한마당 참가)', '자율·동아리 등 창체 실적을 그대로 반복', '영재교육 관련 내용'],
               o:['1년 동안 누가기록한 사실을 근거로 총체적으로', '학습·행동·인성 전반의 성장 정도와 발전 가능성', '학기별로 쓰면 (1학기), (2학기)를 직접 입력'] },
  club: { x:['동아리 활동 일자', '외부 기관명·강사명', '같은 실적을 다른 영역에 중복 입력'],
          o:['자기평가·상호평가·교사 관찰로 본 참여도, 협력도, 열성도', '실제 맡은 역할과 활동 위주', '중간에 동아리를 바꿨다면 동아리별로 모두 기록'] },
  jayul: { x:['활동 일자 (임원 재임기간만 괄호로)', '자율탐구 산출물(소논문 포함) 실적', '개별 특성 없는 단순 나열'],
           o:['임원은 전교·학년·학급 + 재임기간 병기 — 예) 1학기 학급 회장(2026.03.01.-2026.08.17.)', '활동 과정의 행동 특성, 참여도, 협력도', '한 번도 참여하지 못했다면 사유 입력 — 예) 장기결석으로 활동 내용이 없음.'] },
  career: { x:['외부 진로활동 기관명', '활동 일자'],
            o:['진로검사·상담·학교 진로활동에서 보인 흥미와 적성', '희망분야 칸은 "분야", "직업", "분야(직업)" — 예) 법률분야(변호사)', '진로를 정하지 못했어도 입력 — 예) 진로탐색 중임.'] }
};

V.guide = function(root, params){
  root.appendChild(V.pageHead('찾아보기', '쉬운 기재 기준',
    '「2026학년도 학교생활기록부 기재요령(중학교)」과 고덕중학교 연수자료(2026.12.7.)를 선생님 눈높이로 줄였어요. 각 항목의 [원문 보기]에서 문구 그대로 확인할 수 있어요.'));

  // 빠른 이동
  root.appendChild(h('div.row', { style:{ marginBottom:'22px' } },
    [['common', '공통'], ['limits', '글자수'], ...Object.values(window.AREAS).map(a => [a.key, a.name]), ['goduk', '고덕중 처리요령']].map(([k, l]) =>
      h('a.btn.sm' + (params.a === k ? '.dark' : ''), { href: '#guide', onclick: e => { e.preventDefault(); SGB.go('guide', { a: k }); } }, l))));

  // 공통
  const common = h('section#g-common',
    h('h2', { style:{ fontSize:'24px', margin:'8px 0 6px' } }, '모든 영역 공통'),
    h('p', { style:{ color:'var(--slate)', margin:'0 0 16px' } }, '행동특성 및 종합의견을 포함해 학교생활기록부 어느 항목에도 쓸 수 없는 것부터 확인해요.'),
    h('div.grid.g2',
      h('div.card', h('h3', { style:{ marginBottom:'12px' } }, '이건 쓰면 안 돼요'),
        h('ul.rule-list', NEVER.map(([t, d]) => h('li', h('span.x', '✕'), h('div', h('b', { style:{ color:'var(--ink)' } }, t), h('div', { style:{ fontSize:'13.5px', color:'var(--slate)' } }, d)))))),
      h('div.card', h('h3', { style:{ marginBottom:'12px' } }, '이렇게 쓰면 좋아요'),
        h('ul.rule-list', DO.map(([t, d]) => h('li', h('span.o', '○'), h('div', h('b', { style:{ color:'var(--ink)' } }, t), h('div', { style:{ fontSize:'13.5px', color:'var(--slate)' } }, d))))),
        h('div.callout.yellow', { style:{ marginTop:'16px', marginBottom:0 } }, h('span.ic', '例'), h('div',
          h('p', h('b', '✕ '), '친구들을 잘 도와주었다. 성실한 학생이다.'),
          h('p', h('b', '○ '), '모둠 실험에서 측정이 어긋나자 원인을 함께 찾자고 제안하고 역할을 다시 나누어 끝까지 완성함.'))))),
    src(['common_prohibit', 'narrative_style', 'input_basis']));
  root.appendChild(common);

  // 글자수
  const L = window.LIMITS;
  root.appendChild(h('section#g-limits', { style:{ marginTop:'40px' } },
    h('h2', { style:{ fontSize:'24px', margin:'0 0 6px' } }, '영역별 글자수와 입력하는 사람'),
    h('p', { style:{ color:'var(--slate)', margin:'0 0 16px' } }, 'NEIS는 Byte로 세요. 한글 1자 = 3Byte, 영문·숫자·공백 = 1Byte, 엔터 = 1Byte. 그래서 "500자"는 1,500Byte예요.'),
    h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', h('th', '영역'), h('th', 'Byte'), h('th', '한글로'), h('th', '단위'), h('th', '입력'))),
      h('tbody', Object.entries(L).map(([k, v]) => h('tr', h('td', h('span.tag.' + window.AREAS[k].tint, window.AREAS[k].name)), h('td', h('b', (v.chars * 3).toLocaleString())), h('td', v.chars + '자'), h('td', v.note), h('td', window.AREAS[k].who))))))));

  // 영역별
  for(const A of Object.values(window.AREAS)){
    const X = AREA_EXTRA[A.key];
    root.appendChild(h('section#g-' + A.key, { style:{ marginTop:'40px' } },
      h('div.row', { style:{ marginBottom:'6px' } }, h('span.tag.' + A.tint, A.name), h('h2', { style:{ fontSize:'24px' } }, A.full)),
      h('p', { style:{ color:'var(--slate)', margin:'0 0 16px' } }, `입력: ${A.who} · ${L[A.key].note}`),
      h('div.grid.g2',
        h('div.card.tint-' + A.tint, { style:{ border:0 } }, h('h3', { style:{ marginBottom:'10px' } }, '이렇게'),
          h('ul.rule-list', A.musts.concat(X.o).map(t => h('li', h('span.o', '○'), h('span', t))))),
        h('div.card', h('h3', { style:{ marginBottom:'10px' } }, '이건 빼요'),
          h('ul.rule-list', X.x.map(t => h('li', h('span.x', '✕'), h('span', t)))),
          h('a.btn.primary.sm', { href: '#write-' + A.key, style:{ marginTop:'16px' } }, A.name + ' 쓰러 가기 →'))),
      sameAct(A),
      A.key === 'seteuk' && window.SCIENCE_GUIDE ? h('div', { style:{ marginTop:'18px' } }, window.SCIENCE_GUIDE.tips(false)) : null,
      src(A.ruleKeys)));
  }

  // 고덕중
  root.appendChild(h('section#g-goduk', { style:{ marginTop:'40px' } },
    h('h2', { style:{ fontSize:'24px', margin:'0 0 6px' } }, '고덕중학교 처리요령'),
    h('p', { style:{ color:'var(--slate)', margin:'0 0 16px' } }, '2026. 12. 7. 교직원 연수 자료 기준이에요.'),
    h('div.card',
      h('h3', '자율·자치, 진로활동 예시문 운영 원칙'),
      h('ul.rule-list', { style:{ marginTop:'10px' } }, [
        '부서에서 학기별로 활동마다 예시문을 여러 개 제공해요.',
        '학생마다 고르는 활동과 예시문이 겹치지 않게 골고루 섞어 넣어요 → [문장 배정]이 자동으로 해요.',
        '그 활동 날짜·교시에 결석·지각·조퇴·결과로 없었던 학생에게는 넣지 않아요 → 월별 출결 파일로 자동 대조해요.',
        '학생 한 명에게 한 학기 활동 전체에서 예시문을 몇 개 넣을지는 선생님이 정해요(예: 2개면 활동 2개를 골라 하나씩). 학생별로 다르게도 정할 수 있어요.'
      ].map(t => h('li', h('span.o', '○'), h('span', t))))),
    src(['gd_notes', 'gd_process', 'gd_chang'])));

  if(params.a){ const el = document.getElementById('g-' + params.a); if(el) setTimeout(() => el.scrollIntoView({ block:'start' }), 30); }
};
/* 같은 활동을 한 학생이 여럿일 때 (영역별 작성 요령) */
function sameAct(A){
  const X = (window.SAME_ACT || {})[A.key]; if(!X) return null;
  return h('div.same-act',
    h('div.same-act-h', h('b', '같은 활동을 한 학생이 여럿일 때'), h('span', '기재요령: 개별적 특성이 드러나지 않는 활동실적의 단순한 나열식 입력은 지양')),
    h('ol', X.tips.map(t => h('li', t))),
    X.bank
      ? h('button.btn.sm', { onclick: () => SGB.go('write-' + A.key, { t:'items' }) }, '① 활동과 표현 열기 →')
      : h('button.btn.sm', { onclick: () => SGB.go('write-' + A.key, { t:'assign' }) }, '② 문장 배정 열기 →'));
}
function src(keys){
  const X = window.RULE_EXCERPTS || {};
  return h('div', { style:{ marginTop:'10px' } }, keys.filter(k => X[k] && X[k].t).map(k => h('details.src', h('summary', '원문 보기 · ' + X[k].src), h('pre', X[k].t))));
}

/* ════════ 원문 검색 ════════ */
V.search = function(root, params){
  root.appendChild(V.pageHead('찾아보기', '원문 검색',
    '기재요령 전체와 연수자료(22~39쪽)에서 낱말을 찾아요. 결과를 누르면 그 쪽 전체를 볼 수 있어요.'));
  const P = window.SOURCE_PAGES || [];
  const q = h('input', { type:'text', placeholder:'예: 재임기간, 영재교육, 진로탐색, 봉사활동', value: params.q || '', style:{ fontSize:'16px', padding:'13px 16px' } });
  const docSel = h('div.seg', ['전체', '기재요령', '연수자료'].map(x => h('button' + ((params.d || '전체') === x ? '.on' : ''), { onclick: e => { params.d = x; Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); run(); } }, x)));
  const res = h('div');
  root.appendChild(h('div.row', { style:{ flexWrap:'nowrap', marginBottom:'10px' } }, q, docSel));
  root.appendChild(h('div.chips', { style:{ marginBottom:'18px' } }, ['재임기간', '명사형', '수상', '영재교육', '희망분야', '봉사활동', '자율동아리', '결석', '특수문자', '학기를 구분'].map(w => h('span.chip', { onclick: () => { q.value = w; run(); } }, w))));
  root.appendChild(res);
  let t;
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 200); });
  run();
  function run(){
    clear(res);
    const w = q.value.trim();
    SGB.setParams({ q: w, d: params.d });
    if(!P.length){ res.appendChild(h('div.empty', '원문 데이터를 불러오는 중이에요…')); return; }
    if(w.length < 2){ res.appendChild(h('div.empty', h('b', '두 글자 이상 입력해 주세요'), `기재요령 ${P.filter(p => p.doc === '기재요령').length}쪽 · 연수자료 ${P.filter(p => p.doc === '연수자료').length}쪽이 들어 있어요.`)); return; }
    const flat = s => s.replace(/\s+/g, ' ');
    const hits = [];
    for(const pg of P){
      if(params.d && params.d !== '전체' && pg.doc !== params.d) continue;
      const txt = flat(pg.t);
      let i = txt.indexOf(w), n = 0, first = i;
      while(i >= 0){ n++; i = txt.indexOf(w, i + w.length); }
      if(n) hits.push({ pg, n, snip: txt.slice(Math.max(0, first - 70), first + w.length + 110) });
    }
    res.appendChild(h('p', { style:{ fontSize:'13.5px', color:'var(--steel)' } }, `${hits.length}쪽에서 찾았어요`));
    for(const x of hits.slice(0, 80)){
      res.appendChild(h('div.search-res', { onclick: () => openPage(x.pg, w) },
        h('div.meta', h('span.tag.' + (x.pg.doc === '기재요령' ? 'sky' : 'peach'), x.pg.doc), ` ${x.pg.p ? x.pg.p + '쪽' : 'PDF ' + x.pg.pdf + '면'} · ${x.n}곳`),
        h('div.snip', '…', highlight(x.snip, w), '…')));
    }
  }
};
function openPage(pg, w){
  const m = modal(`${pg.doc} ${pg.p ? pg.p + '쪽' : 'PDF ' + pg.pdf + '면'}`, h('div.srcpage', h('pre', highlight(pg.t, w))));
  m.box.style.width = 'min(880px, 100%)';
  const hit = m.box.querySelector('mark'); if(hit) setTimeout(() => hit.scrollIntoView({ block:'center' }), 30);
}
})();
