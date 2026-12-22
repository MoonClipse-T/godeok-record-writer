/* 준비하기 화면: 명렬표 · 출결  (활동 예시문 · 문장 배정은 자율·자치 / 진로 작성 화면 안의 탭으로) */
(function(){
'use strict';
const { S, h, clear, toast, modal, confirmBox, copyText, download, dropZone, fmtDate, termOf, neisBytes, uid } = SGB;
const IO = SGB_IO, E = SGB_ENGINE;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

function pageHead(crumb, title, lead){
  return h('header.ph', h('div.crumbs', crumb), h('h1', title), lead ? h('p.lead', lead) : null);
}
function termSeg(cur, onPick){
  return h('div.seg', [[1, '1학기'], [2, '2학기'], ['all', '1·2학기 통합']].map(([t, l]) => h('button' + ((+cur || 'all') === t ? '.on' : ''), { type:'button', onclick: () => onPick(t) }, l)));
}
/* 주소의 term 값 → 1 · 2 · 0(통합). 없으면 지금 쓰는 학기 */
const termFrom = v => v === 'all' ? 0 : +v || +S.d.settings.term;
V.pageHead = pageHead; V.termSeg = termSeg; V.termFrom = termFrom;

/* ════════ 1. 우리 반 명렬표 ════════ */
V.class = function(root){
  const d = S.d;
  root.appendChild(pageHead('준비하기 · 1단계', '우리 반 명렬표',
    'NEIS에서 받은 명렬표(PDF·엑셀)를 올리면 번호와 이름을 자동으로 읽어요. 학생마다 활동 예시문을 몇 개씩 넣을지도 여기서 정해요.'));

  const setCard = h('div.card',
    h('h2', '학급 정보'),
    h('div.grid.g3', { style:{ marginTop:'12px' } },
      h('label.f', h('div.lab', h('b', '학년')), sel([1,2,3], d.settings.grade, v => { d.settings.grade = +v; S.save(); })),
      h('label.f', h('div.lab', h('b', '반')), h('input', { type:'number', min:1, max:30, value: d.settings.cls, onchange: e => { d.settings.cls = +e.target.value; S.save(); } })),
      h('label.f', h('div.lab', h('b', '지금 쓰는 학기')), sel([1,2], d.settings.term, v => { d.settings.term = +v; S.save(); }, x => x + '학기')))
  );
  root.appendChild(setCard);

  const up = h('div.card', { style:{ marginTop:'16px' } },
    h('h2', '명렬표 올리기'),
    h('p.sub', 'NEIS [학생명렬표] PDF를 그대로 올리면 돼요. 엑셀(번호·성명 열)이나 붙여넣기도 됩니다.'),
    dropZone('명렬표 파일을 끌어다 놓거나 눌러서 고르기', 'PDF · XLSX · CSV', '.pdf,.xlsx,.csv,.txt', async files => {
      try{
        const list = await IO.readRoster(files[0]);
        if(!list.length) throw new Error('번호와 이름을 찾지 못했어요. 아래 붙여넣기 칸을 이용해 주세요.');
        await applyRoster(list, files[0].name);
      }catch(e){ toast(e.message); }
    }),
    h('details.src', { style:{ marginTop:'12px' } }, h('summary', '직접 붙여넣기 (이름만 적어도 돼요)'),
      h('div', { style:{ padding:'0 14px 14px' } },
        (() => { const box = SGB.peopleBox({ rows: 6, seq: 0, placeholder:'한 줄에 한 명씩\n예)\n김○○\n이○○\n또는 번호와 함께: 3 박○○' });
          return [h('p', { style:{ fontSize:'13px', color:'var(--slate)', margin:'0 0 8px' } }, '이름만 적으면 적은 순서대로 1번부터 번호를 매겨요. 출결은 번호와 이름으로 맞춰 보니, 빠진 번호가 있으면 그 학생부터 번호를 함께 적어 주세요 (예: 5 김○○).'), box.el, h('div.row', { style:{ marginTop:'8px' } }, h('button.btn.sm.dark', { onclick: async () => {
            const { list } = box.get(); if(!list.length) return toast('번호와 이름을 찾지 못했어요. 미리보기를 확인해 주세요');
            const other = [...new Set(list.map(s => s.cls).filter(c => c !== '' && c !== +d.settings.cls))];
            if(other.length && !(await confirmBox('다른 반 학생이 있어요', `${other.join('·')}반 학생이 섞여 있어요. 우리 반(${d.settings.cls}반) 명렬표에는 번호·이름만 들어가요. 다른 반 학생은 세특·동아리 화면의 [② 학생별 고르기]에 넣는 것이 좋아요. 그래도 넣을까요?`, '그대로 넣기'))) return;
            await applyRoster(list.map(s => ({ num: s.num, name: s.name })), '붙여넣기'); } }, '읽어 오기'))]; })()))
  );
  root.appendChild(up);

  async function applyRoster(list, src){
    if(d.students.length){
      const ok = await confirmBox('명렬표 바꾸기', `지금 명렬표(${d.students.length}명)를 새로 읽은 ${list.length}명으로 바꿀까요? 같은 번호·이름 학생의 설정과 작성한 내용은 그대로 유지돼요.`, '바꾸기');
      if(!ok) return;
    }
    const old = new Map(d.students.map(s => [s.num + s.name, s]));
    d.students = list.map(s => Object.assign({ per:{}, memo:'' }, old.get(s.num + s.name) || {}, s)).sort((a, b) => a.num - b.num);
    S.save(); toast(`${list.length}명을 불러왔어요 (${src})`); V.rerender();
  }

  // 학생 표
  const perOf = g => { const [a, b] = [1, 2].map(t => E.defaultPickN(g, t)); return a === b ? a + '개' : `1학기 ${a}개·2학기 ${b}개`; };
  const listCard = h('div.card', { style:{ marginTop:'16px' } },
    h('div.row', h('h2', `학생 ${d.students.length}명`), h('span.spacer'),
      d.students.length ? h('button.btn.sm.ghost', { onclick: () => {
        const inp = h('input', { type:'text', placeholder:'예: 홍길동 또는 27 홍길동' });
        modal('학생 추가', h('label.f', h('div.lab', h('b', '이름'), h('span.ask', '번호를 안 적으면 맨 끝 번호 다음으로 넣어요')), inp), [{ label:'취소' }, { label:'추가', primary: true, run: () => {
          const l = SGB.parsePeople(inp.value, false, Math.max(0, ...d.students.map(s => s.num))).list.map(x => ({ num: x.num, name: x.name }));
          if(!l[0]){ toast('이름을 적어 주세요 (번호를 함께 적으려면 27 홍길동)'); return false; }
          if(d.students.some(s => s.num === l[0].num)){ toast('같은 번호가 이미 있어요'); return false; }
          d.students.push(Object.assign({ per:{}, memo:'' }, l[0])); d.students.sort((a,b)=>a.num-b.num); S.save(); V.rerender(); } }]);
        setTimeout(() => inp.focus(), 30); } }, '+ 학생 추가') : null),
    h('p.sub', '학생당 예시문 수: 한 학기 활동 전체에서 몇 개를 골라 넣을지예요. 비워 두면 [문장 배정]에서 정한 기본값을 따라요. 0으로 두면 공통 예시문을 넣지 않아요(예: 장기 결석 학생).'),
    h('div.callout', h('span.ic', '①'), h('div',
      h('p', h('b', `기본: 자율·자치 ${perOf('jayul')} · 진로 ${perOf('career')}`), ' — 각 영역의 [② 문장 배정]에서 바꿀 수 있어요.'),
      h('p', { style:{ fontSize:'13px', color:'var(--slate)' } }, '창체 특기사항은 학년 단위 1,500 Byte(한글 500자)예요. 예시문 1개가 보통 270~330 Byte라서, 개인 문장까지 생각하면 2~3개가 알맞아요.')))
  );
  if(!d.students.length){
    listCard.appendChild(h('div.empty', h('b', '아직 명렬표가 없어요'), '위에서 명렬표 파일을 올려 주세요.'));
  }else{
    const tb = h('tbody');
    for(const s of d.students){
      s.per = s.per || {};
      tb.appendChild(h('tr',
        h('td.num', s.num),
        h('td', h('input.inline-edit', { value: s.name, 'aria-label': '이름', onchange: e => { s.name = e.target.value.trim(); S.save(); } })),
        h('td', { style:{ width:'130px' } }, perInput(s, 'jayul')),
        h('td', { style:{ width:'130px' } }, perInput(s, 'career')),
        h('td', h('input.inline-edit', { value: s.memo || '', placeholder:'메모 (전입·장기결석 등)', onchange: e => { s.memo = e.target.value; S.save(); } })),
        h('td', { style:{ width:'44px' } }, h('button.btn.ghost.sm', { title:'삭제', onclick: async () => { if(await confirmBox('학생 삭제', `${s.num}번 ${s.name} 학생을 명렬표에서 뺄까요?`, '빼기')){ d.students = d.students.filter(x => x !== s); S.save(); V.rerender(); } } }, '✕'))
      ));
    }
    listCard.appendChild(h('div.tbl-wrap', h('table.tbl',
      h('thead', h('tr', h('th', '번호'), h('th', '이름'), h('th', '자율·자치 예시문 수'), h('th', '진로 예시문 수'), h('th', '메모'), h('th', ''))), tb)));
  }
  root.appendChild(listCard);
  root.appendChild(nextBtn('#attendance', '다음: 출결 올리기'));

  function perInput(s, g){
    return h('input.cell', { type:'number', min:0, max:10, placeholder:`기본 ${perOf(g)}`, title:`기본 ${perOf(g)}`, value: (s.per[g] === 0 || s.per[g]) ? s.per[g] : '',
      onchange: e => { const v = e.target.value; if(v === '') delete s.per[g]; else s.per[g] = Math.max(0, Math.min(10, Math.round(+v))); E.dropCount(s.num, g, 1); E.dropCount(s.num, g, 2); S.save(); } });
  }
};
function sel(opts, cur, onChange, fmt){
  return h('select', { onchange: e => onChange(e.target.value) }, opts.map(o => h('option', { value: o, selected: String(o) === String(cur) || undefined }, fmt ? fmt(o) : o)));
}
function nextBtn(href, label){ return h('div.row.end', { style:{ marginTop:'20px' } }, h('a.btn.primary', { href }, label + ' →')); }
V.nextBtn = nextBtn; V.sel = sel;

/* ════════ 2. 출결 ════════ */
V.attendance = function(root){
  const d = S.d, att = d.attendance;
  root.appendChild(pageHead('준비하기 · 2단계', '출결 올리기',
    'NEIS [월별 출결 현황]을 엑셀로 저장해 달마다 올려 주세요. 결석·지각·조퇴·결과의 결시교시를 활동 교시와 맞춰 보고, 그 시간에 없던 학생에게는 활동 문장을 넣지 않아요.'));

  root.appendChild(h('div.callout.yellow', h('span.ic', '!'), h('div',
    h('p', h('b', '출결이 들어오지 않은 달의 활동은 모두 "참석"으로 계산돼요.'), ' 활동이 있었던 달의 파일을 빠짐없이 올려 주세요. 결석·지각이 하나도 없던 달도 빈 파일을 올리면 "확인한 달"로 표시돼요.'))));

  root.appendChild(h('div.card',
    h('h2', '출결 파일 올리기'),
    h('p.sub', '여러 달 파일을 한꺼번에 골라도 돼요. 같은 기록은 한 번만 저장돼요.'),
    dropZone('월별 출결 현황 엑셀을 끌어다 놓거나 눌러서 고르기', 'XLSX · 여러 개 가능', '.xlsx', async files => {
      let added = 0, dup = 0; const report = [];
      for(const f of files){
        try{
          const r = await IO.readAttendance(f);
          const keys = new Set(att.records.map(IO.recKey));
          let a = 0;
          for(const rec of r.records){ const k = IO.recKey(rec); if(keys.has(k)){ dup++; continue; } keys.add(k); att.records.push(rec); a++; }
          added += a;
          let months = Array.from(new Set(r.records.map(x => x.date.slice(0, 7))));
          if(!months.length){
            const m = await askMonth(f.name); if(m) months = [m];
          }
          att.files.push({ name: f.name, months, count: r.records.length, at: new Date().toISOString().slice(0, 10) });
          report.push(`${f.name}: ${r.records.length}건 (${months.map(m => +m.slice(5) + '월').join(', ') || '월 미지정'})`);
        }catch(e){ report.push(`${f.name}: ${e.message}`); }
      }
      att.records.sort((a, b) => a.date.localeCompare(b.date) || a.num - b.num);
      S.save();
      modal('출결을 읽었어요', h('div', h('p', `새 기록 ${added}건${dup ? `, 이미 있던 기록 ${dup}건은 건너뜀` : ''}.`), h('ul', report.map(x => h('li', x)))));
      V.rerender();
    }, true)));

  // 월 현황
  const covered = E.coveredMonths();
  const months = [];
  for(let m = 3; m <= 14; m++){ const y = m > 12 ? 2027 : 2026, mm = ((m - 1) % 12) + 1; months.push(`${y}-${String(mm).padStart(2, '0')}`); }
  const needed = new Set(d.activities.filter(a => a.sentences.length).map(a => a.date.slice(0, 7)));
  root.appendChild(h('div.card', { style:{ marginTop:'16px' } },
    h('h2', '달마다 확인'),
    h('p.sub', '초록: 출결을 올린 달 · 빨강: 예시문이 있는 활동이 있는데 출결이 없는 달'),
    h('div.months', months.map(m => h('span.month' + (covered.has(m) ? '.have' : needed.has(m) ? '.need' : ''), `${+m.slice(5)}월`))),
    att.files.length ? h('div.tbl-wrap', { style:{ marginTop:'16px' } }, h('table.tbl',
      h('thead', h('tr', h('th', '파일'), h('th', '달'), h('th', '기록'), h('th', '올린 날'), h('th', ''))),
      h('tbody', att.files.map((f, i) => h('tr', h('td', f.name), h('td', (f.months || []).map(m => +m.slice(5) + '월').join(', ')), h('td', f.count + '건'), h('td', f.at),
        h('td', h('button.btn.ghost.sm', { onclick: async () => {
          if(!(await confirmBox('파일 기록 지우기', `${f.name}에서 읽은 출결 기록을 지울까요?`, '지우기'))) return;
          att.records = att.records.filter(r => r.src !== f.name); att.files.splice(i, 1); S.save(); V.rerender(); } }, '지우기'))))))) : null));

  // 명렬표에 없는 기록
  const stray = E.strayRecords();
  if(stray.length && d.students.length){
    const names = Array.from(new Set(stray.map(r => `${r.num || '?'}번 ${r.name || '(이름 없음)'}`)));
    root.appendChild(h('div.callout.info', { style:{ marginTop:'16px' } }, h('span.ic', 'ⓘ'), h('div',
      h('p', h('b', `명렬표에 없는 학생의 기록 ${stray.length}건은 계산에서 빠져요: `), names.join(', ')),
      h('p', { style:{ fontSize:'13px' } }, '전출 학생이거나 번호·이름이 바뀐 경우예요. 우리 반 학생이 맞다면 명렬표의 번호·이름을 확인해 주세요.'))));
  }

  // 기록 표
  const recCard = h('div.card', { style:{ marginTop:'16px' } }, h('h2', `출결 기록 ${att.records.length}건`));
  if(!att.records.length) recCard.appendChild(h('div.empty', h('b', '아직 출결 기록이 없어요'), '위에서 월별 출결 현황 파일을 올려 주세요.'));
  else{
    const stNames = new Set(d.students.map(s => s.num + s.name));
    recCard.appendChild(h('div.tbl-wrap', h('table.tbl',
      h('thead', h('tr', h('th', '일자'), h('th', '번호'), h('th', '이름'), h('th', '출결 구분'), h('th', '결시교시'), h('th', '사유'))),
      h('tbody', att.records.map(r => h('tr', { style: d.students.length && !stNames.has(r.num + r.name) ? { opacity: .45 } : null },
        h('td', { style:{ whiteSpace:'nowrap' } }, fmtDate(r.date, 'short')), h('td.num', r.num || '-'), h('td', r.name || '-'),
        h('td', h('span.tag.' + (/결석/.test(r.type) ? 'stop' : /조퇴|지각|결과/.test(r.type) ? 'check' : 'gray'), r.type)),
        h('td', { style:{ fontSize:'12.5px' } }, r.periods.map(SGB.periodLabel).join(', ')),
        h('td.muted', r.reason)))))));
    recCard.appendChild(h('div.row.end', { style:{ marginTop:'12px' } }, h('button.btn.sm.danger', { onclick: async () => {
      if(await confirmBox('출결 전체 지우기', '올린 출결 기록을 모두 지울까요?', '모두 지우기')){ att.records = []; att.files = []; S.save(); V.rerender(); } } }, '출결 전체 지우기')));
  }
  root.appendChild(recCard);
  root.appendChild(h('div.row.end', { style:{ marginTop:'20px', gap:'10px' } },
    h('button.btn', { onclick: () => SGB.go('write-jayul', { t:'acts' }) }, '자율·자치 예시문 넣기 →'),
    h('button.btn.primary', { onclick: () => SGB.go('write-career', { t:'acts' }) }, '진로 예시문 넣기 →')));
};
function askMonth(fname){
  return new Promise(res => {
    const s = h('select', ['2026-03','2026-04','2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12','2027-01','2027-02'].map(m => h('option', { value: m }, `${m.slice(0,4)}년 ${+m.slice(5)}월`)));
    modal('기록이 없는 파일', h('div', h('p', `${fname}에는 결석·지각·조퇴·결과 기록이 없어요. 몇 월 출결인가요? (그 달은 "모두 출석"으로 확인 처리돼요)`), s),
      [{ label:'건너뛰기', run: () => res(null) }, { label:'확인', primary: true, run: () => res(s.value) }]);
  });
}

/* ════════ 3. 활동 예시문 ════════ */
V.activities = function(root, params){
  const d = S.d;
  const term = termFrom(params.term);
  const g = params.embed === 'career' ? 'career' : 'jayul';
  const goTerm = t => SGB.go('write-' + g, { t:'acts', term: t });
  const AREA_LIST = g === 'career' ? [['진로','yellow']] : [['자율','lavender'], ['자치','lavender']];

  root.appendChild(h('div.card',
    h('h2', '예시문 파일 올리기'),
    h('p.sub', '학교에서 나눠 준 "창체(자율자치, 진로) 문구 예시" 엑셀을 그대로 올리면 돼요. 탭과 칸 구조를 읽어서 활동·날짜·학년·참가자에 맞게 나눠 넣고, 넣기 전에 먼저 보여 드려요. 여러 파일을 한꺼번에 골라도 돼요.'),
    dropZone('예시문 엑셀을 끌어다 놓거나 눌러서 고르기', 'XLSX · 여러 개 가능 · 엑셀에서 열려 있으면 먼저 닫아 주세요', '.xlsx', async files => {
      const read = [], fail = [];
      for(const f of files){
        try{ const r = await IO.readSentenceFile(f); r.blocks.length ? read.push(r) : fail.push(`${f.name}: 활동명과 예시문을 찾지 못했어요.`); }
        catch(e){ fail.push(`${f.name}: ${e.message}`); }
      }
      if(read.length) previewSentences(read, fail); else modal('예시문을 읽지 못했어요', h('ul', fail.map(t => h('li', t))));
    }, true)));

  const head = h('div.row', { style:{ margin:'28px 0 12px' } }, h('h2', { style:{ fontSize:'22px' } }, term ? `${term}학기 활동` : '1·2학기 활동'), h('span.spacer'),
    termSeg(term, goTerm),
    h('button.btn.sm', { onclick: () => editActivity(null, term || +d.settings.term, AREA_LIST[0][0]) }, '+ 활동 추가'),
    h('button.btn.sm.danger', { onclick: () => wipeAll() }, '전체 지우기'));
  root.appendChild(head);
  root.appendChild(h('p', { style:{ margin:'-4px 0 16px', color:'var(--steel)', fontSize:'14px' } },
    `${d.settings.grade}학년에 해당하는 활동만 보여요. 교시가 틀리면 [고치기]로 바로잡아 주세요 — 출결 대조의 기준이에요.`));
  const lost = SGB.missingPlan(AREA_LIST.map(x => x[0]));
  if(lost.length) root.appendChild(h('p', { style:{ margin:'-8px 0 16px', fontSize:'13.5px' } }, `지운 학교 운영계획 활동이 ${lost.length}개 있어요. `,
    h('a', { href:'#write-' + g, onclick: e => { e.preventDefault(); SGB.restorePlan(lost); V.rerender(); toast(`활동 ${lost.length}개를 다시 불러왔어요 (예시문은 비어 있어요)`); } }, '활동 이름과 날짜 다시 불러오기')));

  for(const [area, tint] of AREA_LIST){
    const acts = d.activities.filter(a => a.area === area && (!term || termOf(a.date) === term) && (!a.grades || !a.grades.length || a.grades.includes(+d.settings.grade)))
      .sort((a, b) => a.date.localeCompare(b.date) || (a.periods[0]||0) - (b.periods[0]||0));
    const withS = acts.filter(a => a.sentences.length).length;
    root.appendChild(h('h3', { style:{ margin:'22px 0 10px', display:'flex', gap:'8px', alignItems:'center' } }, h('span.tag.' + tint, area + '활동'), h('span', { style:{ fontSize:'13px', color:'var(--steel)', fontWeight:'400' } }, `${acts.length}개 중 예시문 있는 활동 ${withS}개`)));
    if(!acts.length) root.appendChild(h('p.muted', { style:{ color:'var(--stone)', fontSize:'14px' } }, term ? '이 학기에 등록된 활동이 없어요.' : '등록된 활동이 없어요.'));
    for(const a of acts) root.appendChild(actCard(a));
  }
  root.appendChild(h('div.row.end', { style:{ marginTop:'20px' } }, h('button.btn.primary', { onclick: () => SGB.go('write-' + g, { t:'assign', term: term || 'all' }) }, '다음: ② 문장 배정 →')));

  /* 지운 뒤 안내: 다른 예시문으로 채워지지 않고 개수만 줄어요 */
  function told(what, hit){ S.save(); V.rerender(true); toast(`${what} 지웠어요${hit ? ` · 이 문장이 들어 있던 ${hit}명은 한 개씩 줄었어요` : ''}`); }
  function wipeAct(a){
    const n = a.sentences.length;
    modal('활동 지우기', h('div', h('p', { style:{ margin:'0 0 8px' } }, h('b', a.name), ` · ${actDate(a)} · 예시문 ${n}개`),
      h('ul.must', h('li', h('b', '예시문만 지우기'), ' — 활동 이름·날짜·교시는 남겨요. 나중에 예시문을 다시 넣을 수 있어요.'), h('li', h('b', '활동까지 지우기'), ' — 목록에서 활동을 없애요.')),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, '이미 배정된 학생에게서도 빠져요. 다른 예시문으로 채워지지 않고 개수만 줄어요. 되돌리려면 Ctrl+Z를 누르세요.')),
      [{ label:'취소' }, n ? { label:'예시문만 지우기', run: () => told(`"${a.name}" 예시문 ${n}개를`, E.clearSentences(a)) } : null,
       { label:'활동까지 지우기', danger: true, run: () => told(`"${a.name}" 활동을`, E.removeActivity(a)) }].filter(Boolean));
  }
  function wipeAll(){
    const list = E.activitiesFor(g, term), full = list.filter(a => a.sentences.length), n = full.reduce((k, a) => k + a.sentences.length, 0);
    if(!list.length) return toast('지울 활동이 없어요');
    const where = `${term ? term + '학기' : '1·2학기'} ${g === 'career' ? '진로활동' : '자율·자치활동'}`;
    const run = whole => { E.resetManual(g, term); (whole ? list : full).forEach(a => whole ? E.removeActivity(a) : E.clearSentences(a)); told(whole ? `${where} 활동 ${list.length}개를 모두` : `${where} 예시문 ${n}개를 모두`, 0); };
    modal(`${where} 전체 지우기`, h('div', h('p', { style:{ margin:'0 0 8px' } }, `지금 보이는 활동 ${list.length}개, 예시문 ${n}개가 대상이에요.`),
      h('ul.must', h('li', h('b', '예시문만 모두 지우기'), ' — 활동 이름·날짜·교시는 남겨요. 새 예시문 파일을 올릴 때 알맞아요.'), h('li', h('b', '활동까지 모두 지우기'), ' — 학교 운영계획에서 온 활동과 교시도 함께 없애요.')),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, '② 문장 배정에서 칸이나 개수를 직접 정한 것도 함께 지워져요. ③ 학생별 개인 문장은 그대로예요. 되돌리려면 Ctrl+Z를 누르세요.')),
      [{ label:'취소' }, n ? { label:'예시문만 모두 지우기', run: () => run(false) } : null, { label:'활동까지 모두 지우기', danger: true, run: () => run(true) }].filter(Boolean));
  }

  function actCard(a){
    const open = a.sentences.length > 0, drop = s => told('예시문을', E.removeSentence(a, s));
    const body = h('div', { style:{ display: open ? 'block' : 'none', marginTop:'8px' } },
      a.sentences.map((s, i) => h('div.sentence', h('span.n', i + 1),
        h('textarea', { rows: 2, value: s.text, onchange: e => { const t = e.target.value.trim(); if(t){ s.text = t; S.save(); } else drop(s); } }),
        h('span', { style:{ fontSize:'11.5px', color: neisBytes(s.text) > 330 ? 'var(--warn)' : 'var(--stone)', whiteSpace:'nowrap', marginTop:'2px' } }, `${neisBytes(s.text)} B`),
        h('button.btn.ghost.sm', { title:'이 예시문 삭제', onclick: () => drop(s) }, '✕'))),
      (() => { const ta = h('textarea', { rows: 3, placeholder:'예시문을 붙여넣으세요. 줄마다 1개씩 추가돼요.', style:{ marginTop:'8px' } });
        return [ta, h('div.row', { style:{ marginTop:'6px' } }, h('button.btn.sm.dark', { onclick: () => {
          const add = ta.value.split(/\r?\n/).map(x => x.trim()).filter(x => x.length > 5);
          E.forgetGone(g, termOf(a.date));
          add.forEach(t => { if(!a.sentences.some(x => x.text === t)) a.sentences.push({ id: uid('s'), text: t }); });
          S.save(); toast(`${add.length}개 추가했어요`); V.rerender(); } }, '예시문 추가'))]; })());
    const warn = a.only ? h('span.tag.check', { title: mineOf(a.only).map(p => p.name).join(', ') }, `해당 학생만 · 우리 반 ${mineOf(a.only).length}명`) : !a.periods.length ? h('span.tag.stop', '교시 미정') : null;
    return h('div.act',
      h('div.act-head',
        h('b', a.name), warn, a.memo ? h('span.tag.check', { title: a.memo }, '확인 메모') : null,
        h('span.meta', dateBtn(a), `${a.periods.length ? ' · ' + a.periods.map(SGB.periodLabel).join('·') : a.only ? '' : ' · 교시 ?'}${a.dept ? ' · ' + a.dept : ''}${a.grades && a.grades.length ? ' · ' + a.grades.join('·') + '학년' : ''}`),
        h('span.act-btns', h('span.tag.' + (a.sentences.length ? 'ok' : 'gray'), `예시문 ${a.sentences.length}`),
        h('button.btn.ghost.sm', { 'aria-expanded': String(open), onclick: e => {
          const btn = e.currentTarget, show = body.style.display === 'none';
          body.style.display = show ? 'block' : 'none';
          btn.textContent = show ? '접기' : '펼치기'; btn.setAttribute('aria-expanded', String(show)); } }, open ? '접기' : '펼치기'),
        h('button.btn.ghost.sm', { onclick: () => editActivity(a, term) }, '고치기'),
        h('button.btn.ghost.sm', { onclick: () => wipeAct(a) }, '지우기'))),
      a.memo ? h('p', { style:{ margin:'6px 0 0', fontSize:'12.5px', color:'var(--d-peach)' } }, '※ ' + a.memo) : null,
      body);
  }
};
/* 활동 날짜 표시 (임원처럼 날짜가 없는 활동은 학기로) */
const actDate = (a, style) => a.noDate ? `${termOf(a.date)}학기` : fmtDate(a.date, style);
/* 누르면 날짜를 고치는 글자 (임원처럼 날짜가 없는 활동은 글자만) */
function dateBtn(a, style){
  const txt = style === 'grid' ? actDate(a, 'short').replace(/\(.\)/, '') : actDate(a);
  return a.noDate ? txt : h('button.date-btn' + (a.dateFrom ? '.moved' : ''), { type:'button', 'aria-label': `${a.name} 날짜 고치기, 지금 ${actDate(a)}`,
    title: `${a.name}\n${actDate(a)}${a.dateFrom ? ` (처음 날짜 ${fmtDate(a.dateFrom)})` : ''} — 누르면 날짜를 고쳐요`, onclick: e => { e.stopPropagation(); editDate(a); } }, txt);
}
const inYear = x => x >= window.TERMS[1].start && x <= window.TERMS[2].end;
/* 고친 뒤 알림 */
function dateToast(a, r){
  if(r.moved) return `${fmtDate(a.date)}로 고쳤어요 · ${termOf(a.date)}학기 활동으로 옮겨졌어요`;
  return `${fmtDate(a.date)}로 고치고 출결을 다시 견줬어요` + (r.drop.length ? ` · ${r.drop.map(n => n + '번').join(', ')}에게서 뺐어요` : '');
}
/* 날짜만 고치기: 고른 날짜의 출결로 누가 달라지는지 먼저 보여 줘요 */
function editDate(a){
  const inp = h('input', { type:'date', value: a.date, min: window.TERMS[1].start, max: window.TERMS[2].end, 'aria-label':'활동 날짜', oninput: () => show() });
  const move = n => { const t = new Date((inp.value || a.date) + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); inp.value = t.toISOString().slice(0, 10); show(); };
  const box = h('div.date-info', { 'aria-live':'polite' });
  const names = l => l.map(x => `${x.s.num}번 ${x.s.name} (${x.why})`).join(', ');
  function show(){
    const v = inp.value; clear(box);
    const add = (t, cls) => box.appendChild(h('p' + (cls || ''), t));
    if(!v) return add('날짜를 골라 주세요.');
    if(!inYear(v)) return add('올해 학년도의 날짜가 아니에요.', '.bad');
    const wd = new Date(v + 'T00:00:00Z').getUTCDay();
    add([h('b', fmtDate(v)), v === a.date ? ' — 지금 날짜예요.' : ` — 지금은 ${fmtDate(a.date)}예요.`]);
    if(wd === 0 || wd === 6) add('주말이에요. 날짜가 맞는지 확인해 주세요.', '.bad');
    if(v === a.date) return;
    if(termOf(v) !== termOf(a.date)) return add(`${termOf(v)}학기로 옮겨져요. 이 활동은 ${termOf(a.date)}학기 배정에서 빠지고, ${termOf(v)}학기 표에서 칸을 눌러 다시 넣을 수 있어요.`, '.bad');
    if(a.only) return add('참가자 명단이 있는 활동이라 출결과 견주지 않아요. 날짜만 바뀌어요.');
    const r = E.dateEffect(a, v);
    if(!r.have) add('이 달의 출결 파일이 아직 없어서 모두 참석으로 계산돼요.', '.bad');
    if(r.drop.length) add([h('b', '예시문이 빠지는 학생: '), names(r.drop)]);
    const again = r.back.filter(x => x.again), free = r.back.filter(x => !x.again);
    if(again.length) add([h('b', '예시문이 다시 들어가는 학생: '), again.map(x => `${x.s.num}번 ${x.s.name}`).join(', ')]);
    if(free.length) add([h('b', '이제 참석으로 바뀌는 학생: '), names(free), '. 예시문은 저절로 들어가지 않으니, 넣으려면 표의 칸을 눌러 주세요.']);
    if(r.check.length) add([h('b', '확인이 필요한 학생: '), names(r.check), r.check.some(x => x.kept) ? '. 직접 넣은 칸은 그대로 둬요.' : '']);
    if(!r.drop.length && !r.back.length && !r.check.length && r.have) add('이 날짜로 고쳐도 출결 때문에 달라지는 학생은 없어요.');
  }
  show();
  modal('날짜 고치기', h('div', h('p', { style:{ margin:'0 0 12px' } }, h('b', a.name), a.periods.length ? ' · ' + a.periods.map(SGB.periodLabel).join('·') : a.only ? '' : ' · 교시 미정'),
    h('div.date-row', h('button.btn.sm', { type:'button', onclick: () => move(-1) }, '← 하루 전'), inp, h('button.btn.sm', { type:'button', onclick: () => move(1) }, '하루 뒤 →'),
      a.dateFrom ? h('button.btn.ghost.sm', { type:'button', onclick: () => { inp.value = a.dateFrom; show(); } }, `처음 날짜로 (${fmtDate(a.dateFrom, 'short')})`) : null),
    a.memo ? h('p', { style:{ fontSize:'12.5px', color:'var(--d-peach)', margin:'10px 0 0' } }, '※ ' + a.memo) : null, box,
    h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:'12px 0 0' } }, '출결이 달라지는 학생만 바뀌고, 다른 칸과 다른 학생은 그대로예요. 되돌리려면 Ctrl+Z를 누르세요.')),
    [{ label:'취소' }, { label:'날짜 고치기', primary: true, run: () => {
      if(!inp.value || !inYear(inp.value)){ toast('올해 학년도의 날짜를 골라 주세요'); return false; }
      if(inp.value === a.date) return;
      const r = changeDate(a, inp.value); S.save(); V.rerender(true); toast(dateToast(a, r));
    } }]);
}
function changeDate(a, date){
  const r = E.setDate(a, date);
  // "예시문 파일에는 …로 적혀 있어요" 안내는 그 날짜로 고치면 지워요
  if(a.memo) a.memo = a.memo.replace(`예시문 파일에는 ${fmtDate(date, 'short')}로 적혀 있어요.`, '').replace(/\s{2,}/g, ' ').trim();
  return r;
}
const mineOf = only => { const s = S.d.settings; return (only || []).filter(p => +p.g === +s.grade && +p.c === +s.cls); };

/* 읽은 예시문을 넣기 전에 보여 주고 고르기 */
function previewSentences(files, fail){
  const d = S.d, g = +d.settings.grade;
  const all = files.flatMap(r => r.blocks.map(b => Object.assign(b, { file: r.title })));
  const mine = all.filter(b => !b.grade || b.grade === g), other = all.filter(b => b.grade && b.grade !== g);
  const src = new Set(files.map(r => r.title));
  // 예전에 잘못 읽어 생긴 활동 (이름에 날짜나 "생기부 기재 내용"이 섞임) · 같은 파일에서 만든 활동
  const stale = a => a.custom && a.src && (src.has(a.src) || IO.DATE_RE.test(a.name) || /생기부\s*기재/.test(a.name));
  const live = d.activities.filter(a => !stale(a));
  // 앞서 날짜를 고친 활동은 같은 파일을 다시 올려도 고친 날짜로 넣어요
  for(const b of mine) b.dates = b.dates.map(x => { const f = d.activities.find(a => a.dateFrom === x && IO.similar(a.name, b.name) === 1); if(f) (b.fixes = b.fixes || {})[f.date] = x; return f ? f.date : x; });
  // 날짜가 적혀 있지 않은 예시문은 이름이 같은 운영계획 활동에 모두 연결
  const byName = (b, base) => b.dates.length || b.only ? [] : base.filter(a => !a.noDate && !a.only && (!a.grades || !a.grades.length || a.grades.includes(g)) && IO.similar(a.name, b.name) >= .9 && (!b.term || termOf(a.date) === b.term));
  const oldYear = b => b.dates.length > 0 && b.dates.every(x => x < window.TERMS[1].start || x > window.TERMS[2].end);
  const slots = (b, base) => byName(b, base).length ? byName(b, base).map(act => ({ date: act.date, act })) : b.dates.length ? b.dates.map(date => ({ date, act: IO.matchActivity(base.filter(a => a.area === b.area || (a.area !== '진로' && b.area !== '진로')), { date, name: b.name, sentences: b.sentences }) }))
    : [{ date: window.TERMS[b.term || d.settings.term].start, noDate: true, act: base.find(a => a.noDate && a.area === b.area && a.name === b.name && termOf(a.date) === +(b.term || d.settings.term)) }];
  let mode = 'replace';
  const rows = mine.map(b => {
    const old = oldYear(b), skip = old || b.notes.some(n => /자유학기/.test(n));
    const ck = h('input', { type:'checkbox', checked: !skip });
    const sl = slots(b, live), our = mineOf(b.only);
    const el = h('div.xl-row', ck, h('div',
      h('div.xl-h', h('b', b.name), h('span.tag.gray', `예시문 ${b.sentences.length}개`),
        b.only ? h('span.tag.check', our.length ? `해당 학생만 · 우리 반 ${our.length}명` : '해당 학생만 · 우리 반 없음') : null),
      h('p', sl.map(x => x.noDate ? `${b.term || d.settings.term}학기 (날짜 없음)` : `${fmtDate(x.date, 'short')} ${x.act ? (x.act.date !== x.date ? `→ 운영계획 ${fmtDate(x.act.date, 'short')} 활동에` : '운영계획과 연결') : b.only ? '새 활동' : '새 활동 (교시를 정해 주세요)'}`).join(' · ')),
      b.fixes ? h('p.xl-note', Object.entries(b.fixes).map(([to, x]) => `파일에는 ${fmtDate(x, 'short')}이지만 앞서 고친 ${fmtDate(to, 'short')}로 넣어요.`).join(' ')) : null,
      old ? h('p.xl-warn', '올해 학년도의 날짜가 아니라서 체크를 풀어 두었어요.') : null,
      our.length ? h('p', '우리 반: ' + our.map(p => p.name).join(', ')) : null,
      b.total && b.only && b.total !== b.only.length ? h('p.xl-warn', `명단 제목에는 ${b.total}명인데 ${b.only.length}명을 읽었어요. 확인해 주세요.`) : null,
      b.notes.length ? h('p.xl-note', '파일의 안내: ' + b.notes.map(n => n.replace(/미참가자[\s\S]*$/, '').trim()).filter(Boolean).join(' / ')) : null,
      h('details', h('summary', '예시문 보기'), h('ol', b.sentences.map(t => h('li', t))))));
    return { b, ck, el };
  });
  const groups = ['자율', '자치', '진로'].map(k => [k, rows.filter(r => r.b.area === k)]).filter(x => x[1].length);
  const seg = h('div.seg', [['replace', '이 파일 내용으로 바꾸기'], ['add', '지금 예시문에 더하기']].map(([k, l]) => h('button' + (k === mode ? '.on' : ''), { type:'button', onclick: e => { mode = k; Array.from(e.target.parentNode.children).forEach(x => x.classList.toggle('on', x === e.target)); } }, l)));
  modal('이렇게 읽었어요', h('div.xl-prev',
    fail.length ? h('ul.xl-warn', fail.map(t => h('li', t))) : null,
    h('p', { style:{ marginTop:0 } }, `${g}학년에 해당하는 활동 ${mine.length}개예요. 뺄 것은 체크를 풀고 [넣기]를 눌러 주세요.`),
    h('div.row', { style:{ margin:'0 0 6px' } }, seg),
    h('p.xl-note', '바꾸기: 아래 활동에 지금 들어 있는 예시문을 지우고 이 파일 것만 넣어요. 다른 활동은 그대로예요. 잘못 넣었으면 되돌리기(Ctrl+Z)로 돌아올 수 있어요.'),
    groups.map(([k, list]) => [h('h3', k + '활동'), list.map(r => r.el)]),
    files.some(r => r.personal.length) ? h('p.xl-note', `학생마다 다른 문장이 적힌 탭(${files.flatMap(r => r.personal).join(', ')})은 활동 예시문이 아니라서 넣지 않아요. 해당 학생이 있으면 ③ 학생별 개인 문장에 직접 넣어 주세요.`) : null,
    other.length ? h('p.xl-note', `${Array.from(new Set(other.map(b => b.grade))).sort().join('·')}학년 탭의 활동 ${other.length}개는 우리 반 학년이 아니라서 넣지 않아요.`) : null),
    [{ label:'취소' }, { label:'넣기', primary: true, run: () => {
      const pick = rows.filter(r => r.ck.checked);
      if(!pick.length){ toast('넣을 활동을 골라 주세요'); return false; }
      E.forgetGone();                // 새 파일을 넣으면 처음부터 고르게 다시 배정
      if(mode === 'replace') d.activities = live;
      const wiped = new Set(); let n = 0;
      for(const { b } of pick) for(const x of slots(b, d.activities)){
        let act = x.act;
        if(!act){
          act = { id: uid('act'), area: b.area, date: x.date, name: b.name, periods: [], grades: b.grade ? [b.grade] : [], sentences: [], custom: true };
          if(x.noDate) act.noDate = true;
          if(b.fixes && b.fixes[x.date]) act.dateFrom = b.fixes[x.date];
          d.activities.push(act);
        }else if(!x.noDate && act.date !== x.date){
          const m = `예시문 파일에는 ${fmtDate(x.date, 'short')}로 적혀 있어요.`;
          if(!(act.memo || '').includes(m)) act.memo = [act.memo, m].filter(Boolean).join(' ');
        }
        if(mode === 'replace' && !wiped.has(act)){ act.sentences = []; wiped.add(act); }
        for(const t of b.sentences) if(!act.sentences.some(y => y.text === t)){ act.sentences.push({ id: uid('s'), text: t }); n++; }
        if(b.only) act.only = b.only.slice(); if(b.role) act.role = b.role;
        act.src = b.file;
      }
      S.save(); toast(`활동 ${pick.length}개에 예시문을 넣었어요`); V.rerender();
    } }], true);
}
function editActivity(a, term, defArea){
  const d = S.d, isNew = !a;
  a = a || { id: uid('act'), area: defArea || '자율', date: window.TERMS[term].start, name:'', periods: [], grades: [], sentences: [], custom: true };
  const name = h('input', { type:'text', value: a.name, placeholder:'예: 정보통신 윤리교육' });
  const date = h('input', { type:'date', value: a.date });
  const area = sel(['자율','자치','진로'], a.area, () => {});
  const P = ['조회','1','2','3','4','5','6','7','종례'];
  const chosen = new Set(a.periods.map(String));
  const chips = h('div.chips', P.map(p => { const c = h('span.chip' + (chosen.has(p) ? '.on' : ''), SGB.periodLabel(p)); c.onclick = () => { chosen.has(p) ? chosen.delete(p) : chosen.add(p); c.classList.toggle('on'); }; return c; }));
  const grades = h('input', { type:'text', value: (a.grades || []).join(','), placeholder:'비우면 전 학년 (예: 2 또는 1,2)' });
  // 대상 학생: 전원 또는 정한 학생만 (답사·특강 참가자, 임원)
  const mineSet = new Set(d.students.filter(s => a.only && E.isTarget(s, a)).map(s => s.num));
  let limited = !!a.only;
  const who = h('div.chips', { style:{ marginTop:'8px', display: limited ? '' : 'none' } }, d.students.length ? d.students.map(s => { const c = h('span.chip' + (mineSet.has(s.num) ? '.on' : ''), `${s.num} ${s.name}`); c.onclick = () => { mineSet.has(s.num) ? mineSet.delete(s.num) : mineSet.add(s.num); c.classList.toggle('on'); }; return c; }) : h('span', { style:{ fontSize:'13px', color:'var(--steel)' } }, '명렬표를 올리면 학생을 고를 수 있어요. 지금 명단은 그대로 둬요.'));
  const whoSeg = h('div.seg', [[false, '전원'], [true, '정한 학생만']].map(([v, l]) => h('button' + (v === limited ? '.on' : ''), { type:'button', onclick: e => { limited = v; who.style.display = v ? '' : 'none'; Array.from(e.target.parentNode.children).forEach(x => x.classList.toggle('on', x === e.target)); } }, l)));
  modal(isNew ? '활동 추가' : '활동 고치기', h('div',
    h('label.f', h('div.lab', h('b', '활동명')), name),
    h('div.grid.g2', h('label.f', h('div.lab', h('b', '영역')), area), h('label.f', h('div.lab', h('b', '날짜')), date)),
    h('div.f', { style:{ marginBottom:'18px' } }, h('div.lab', h('b', '교시'), h('span.ask', '출결의 결시교시와 겹치면 문장을 넣지 않아요')), chips),
    h('label.f', h('div.lab', h('b', '대상 학년')), grades),
    h('div.f', h('div.lab', h('b', '대상 학생'), h('span.ask', '정한 학생만으로 두면 그 학생에게만, 늘 넣어요')), whoSeg, who)
  ), [
    !isNew ? { label:'활동 삭제', danger: true, run: async () => { if(!(await confirmBox('활동 삭제', `"${a.name}"과 예시문 ${a.sentences.length}개를 지울까요?`, '삭제'))) return false; E.removeActivity(a); S.save(); V.rerender(); } } : null,
    { label:'취소' },
    { label:'저장', primary: true, run: () => {
      if(!name.value.trim() || !date.value){ toast('활동명과 날짜를 넣어 주세요'); return false; }
      if(!inYear(date.value)){ toast('올해 학년도의 날짜를 골라 주세요'); return false; }
      const moved = !isNew && !a.noDate && a.date !== date.value ? changeDate(a, date.value) : null;
      if(a.noDate && a.date !== date.value) delete a.noDate;
      if(!limited) delete a.only;
      else if(d.students.length || !a.only) a.only = (a.only || []).filter(p => !mineOf([p]).length).concat(d.students.filter(s => mineSet.has(s.num)).map(s => ({ g: +d.settings.grade, c: +d.settings.cls, n: s.num, name: s.name })));
      a.name = name.value.trim(); a.date = date.value; a.area = area.value;
      a.periods = P.filter(p => chosen.has(p)).map(p => /^\d$/.test(p) ? +p : p);
      a.grades = grades.value.split(/[,\s]+/).map(Number).filter(Boolean);
      if(isNew){ E.forgetGone(a.area === '진로' ? 'career' : 'jayul', termOf(a.date)); d.activities.push(a); }
      S.save(); V.rerender(); if(moved) toast(dateToast(a, moved));
    } }
  ].filter(Boolean));
}

/* ════════ 4. 문장 배정 ════════ */
V.assign = function(root, params){
  const d = S.d;
  const group = (params.embed || params.g) === 'career' ? 'career' : 'jayul';
  const term = termFrom(params.term);
  const go = (g, t) => SGB.go('write-' + g, { t:'assign', term: t });
  root.appendChild(h('p.tab-lead', '학생마다 한 학기 활동 전체에서 정한 개수만큼 활동을 골라, 활동마다 예시문을 하나씩 넣어요. 그 시간에 없었던 활동은 고르지 않고, 학생끼리 같은 내용이 되지 않도록 골고루 섞어요. 자동으로 고른 뒤에는 표의 칸이나 문장 옆 ✕, [−]·[+]로 학생마다 넣고 빼고 개수를 바꿀 수 있어요. 뺀 자리는 다른 예시문으로 채워지지 않아요.'));

  if(!d.students.length){ root.appendChild(h('div.empty', h('b', '명렬표가 먼저 필요해요'), h('a', { href:'#class' }, '우리 반 명렬표 올리기 →'))); return; }
  const R = E.assign(group, term);

  const limit = window.LIMITS[group].chars * 3;
  const over = R.rows.filter(r => r.bytes > limit).length;
  const overYear = term ? E.assign(group, 0).rows.filter(r => r.bytes > limit).length : 0;
  const checks = R.rows.reduce((n, r) => n + r.checks, 0);
  const outs = R.rows.reduce((n, r) => n + Object.values(r.cells).filter(c => c.auto === 'out' && c.state === 'out').length, 0);
  const gaps = R.rows.reduce((n, r) => n + r.gap, 0), gapWho = R.rows.filter(r => r.gap).length;

  root.appendChild(h('div.row', { style:{ marginBottom:'16px' } },
    termSeg(term, t => go(group, t)),
    h('span', { style:{ fontSize:'13.5px', color:'var(--slate)' } }, term ? '학생당 예시문' : '학기마다 학생당 예시문'),
    nPick(group, term, term ? R.acts.length : 0),
    h('span.spacer'),
    R.rows.some(r => r.manual) ? h('button.btn.sm', { onclick: backAll }, '자동 배정으로 되돌리기') : null,
    R.rows.some(r => r.items.length) ? h('button.btn.sm.danger', { onclick: clearAll }, '모든 학생 예시문 빼기') : null,
    h('button.btn.sm.dark', { onclick: () => exportCsv(R, group, term) }, '엑셀용 내려받기')));

  // 무작위 배정: 누른 학기만
  if(R.acts.length) root.appendChild(h('div.rand-row', h('b', '무작위 배정'),
    h('div.rand-btns', (term ? [term] : [1, 2, 0]).map(t => h('button.btn.sm', { type:'button', onclick: () => randomize(t) }, t ? `↻ ${t}학기만` : '↻ 1·2학기 모두'))),
    h('span', term ? `${term}학기만 새로 골라요. ${3 - term}학기는 그대로 두고, ${3 - term}학기에 넣은 내용과 겹치지 않게 골라요.` : '누른 학기만 새로 골라요. 다른 학기는 그대로 두고, 거기에 넣은 내용과 겹치지 않게 골라요.')));

  // 요약
  root.appendChild(h('div.grid.g5', { style:{ marginBottom:'16px' } },
    stat(R.acts.length, '예시문 있는 활동'), stat(term ? `${E.defaultPickN(group, term)}개` : [1, 2].every(t => E.defaultPickN(group, t) === E.defaultPickN(group, 1)) ? `${E.defaultPickN(group, 1)}개씩` : [1, 2].map(t => E.defaultPickN(group, t)).join(' · ') + '개', term ? '학생당 예시문' : '학기마다 학생당'), stat(outs, '출결로 뺀 칸'),
    stat(checks, '확인 필요 칸', checks ? 'var(--warn)' : null), stat(over, '1,500 Byte 초과 학생', over ? 'var(--err)' : null)));

  // 특기사항은 학년 단위 500자라, 두 학기를 합쳤을 때 넘는지도 알려 줘요
  if(overYear) root.appendChild(h('div.callout.warn', h('span.ic', '!'), h('div',
    h('p', h('b', `1·2학기를 합치면 ${overYear}명이 1,500 Byte를 넘어요`)),
    h('p', '특기사항은 학년 단위로 500자예요. ', h('a', { href:'#write-' + group, onclick: e => { e.preventDefault(); go(group, 'all'); } }, '1·2학기 통합으로 보기 →')))));

  if(gaps && R.acts.length) root.appendChild(h('div.callout', h('span.ic', 'ⓘ'), h('div',
    h('p', h('b', `${R.acts.some(a => a.was) ? '지운 예시문이나 고친 날짜 때문에' : '①에서 지운 예시문만큼'} ${gapWho}명의 개수가 줄어 있어요. `), h('a', { href:'#write-' + group, onclick: e => { e.preventDefault(); E.fillGaps(group, term); S.save(); V.rerender(true); toast('줄어든 자리를 다른 예시문으로 채웠어요'); } }, '다른 예시문으로 채우기')))));

  // 출결 달 확인
  const missing = R.months.filter(m => !m.have);
  if(missing.length){
    root.appendChild(h('div.callout.warn', h('span.ic', '!'), h('div',
      h('p', h('b', '출결 파일이 없는 달: ' + missing.map(m => `${+m.m.slice(5)}월${m.future ? '(활동 예정)' : ''}`).join(', '))),
      h('p', '이 달의 활동은 지금 모두 "참석"으로 계산돼 있어요. ', h('a', { href:'#attendance' }, '출결 올리기 →')))));
  }
  if(!R.acts.length){
    root.appendChild(h('div.empty', h('b', term ? '이 학기에 예시문이 있는 활동이 없어요' : '예시문이 있는 활동이 없어요'), h('a', { href:'#write-' + group, onclick: e => { e.preventDefault(); SGB.go('write-' + group, { t:'acts', term: term || 'all' }); } }, '① 예시문 넣기 →')));
    return;
  }

  // 대조 격자
  const legend = h('div.row', { style:{ fontSize:'12.5px', color:'var(--slate)', margin:'0 0 8px' } },
    h('span', h('span.cellmark.in', '3'), ' 넣음(예시문 번호)'), h('span', h('span.cellmark.skip', '·'), ' 참석, 이번엔 안 넣음'), h('span', h('span.cellmark.skip', '–'), ' 해당 없음(명단에 없음)'), h('span', h('span.cellmark.out', '✕'), ' 출결로 뺌'),
    h('span', h('span.cellmark.man', '✎'), ' 직접 정함'), h('span', h('span.cellmark.na', '?'), ' 확인 필요(교시 정보 부족)'),
    h('span.spacer'), h('span', '칸을 누르면 넣기 ↔ 빼기 · 맨 위 날짜를 누르면 날짜 고치기'));
  const thead = h('thead', h('tr', h('th', '번호'), h('th', '이름'),
    R.acts.map(a => h('th.c', { title: `${a.name} · ${actDate(a)} ${a.periods.map(SGB.periodLabel).join('·')}` }, dateBtn(a, 'grid'), h('br'), h('span', { style:{ fontWeight:'400', color:'var(--steel)' } }, short(a.name)))),
    h('th', '개수'), h('th', '글자수')));
  const tbody = h('tbody', R.rows.map(r => h('tr',
    h('td.num', r.student.num), h('td', { style:{ whiteSpace:'nowrap' } }, r.student.name),
    R.acts.map(a => {
      const c = r.cells[a.id];
      const no = c.picks.map(p => a.sentences.indexOf(p) + 1).join('·');
      const cls = c.manual ? 'man' : c.chosen ? 'in' : c.state === 'in' || c.state === 'off' ? 'skip' : c.state === 'out' ? 'out' : 'na';
      const mark = c.manual ? (c.chosen ? no || '✓' : '✕') : c.chosen ? no : c.state === 'in' ? '·' : c.state === 'out' ? '✕' : c.state === 'off' ? '–' : '?';
      const tip = [a.name, c.why ? (c.auto === 'off' ? '' : '출결: ') + c.why : '', c.manual ? (c.chosen ? '직접 넣음' : '직접 뺌') : '', c.chosen ? `예시문 ${no}번 — 누르면 빼요` : c.state === 'in' ? '참석했지만 이번엔 고르지 않음 — 누르면 넣어요' : '누르면 넣어요'].filter(Boolean).join('\n');
      return h('td.c', { title: tip, onclick: () => change(() => E.setCell(r, a, !c.chosen)) }, h('span.cellmark.' + cls, String(mark)));
    }),
    h('td', stepper(r)),
    h('td', { style:{ whiteSpace:'nowrap', fontVariantNumeric:'tabular-nums', color: r.bytes > limit ? 'var(--err)' : 'var(--steel)', fontSize:'12.5px' } }, `${r.bytes.toLocaleString()} B`)
  )));
  root.appendChild(h('div.card', { style:{ padding:'18px' } }, h('h2', { style:{ fontSize:'17px' } }, '출결 대조표'), legend,
    h('div.tbl-wrap', h('table.tbl.mini-grid', thead, tbody))));

  // 빠진 학생 목록 (근거)
  const outList = [];
  for(const r of R.rows) for(const a of R.acts){ const c = r.cells[a.id]; if(c.auto !== 'off' && c.auto !== 'in') outList.push({ r, a, c }); }
  if(outList.length){
    root.appendChild(h('div.card', { style:{ marginTop:'16px' } }, h('h2', { style:{ fontSize:'17px' } }, `빠진 칸 근거 ${outList.length}건`),
      h('p.sub', '어떤 출결 기록 때문에 뺐는지 보여 줘요. 학부모·학생 문의 때 그대로 확인할 수 있어요.'),
      h('div.tbl-wrap', h('table.tbl', h('thead', h('tr', h('th', '학생'), h('th', '활동'), h('th', '활동 교시'), h('th', '출결'), h('th', '결과'))),
        h('tbody', outList.map(({ r, a, c }) => h('tr', h('td', `${r.student.num} ${r.student.name}`), h('td', a.name), h('td', `${fmtDate(a.date, 'short')} ${a.periods.map(SGB.periodLabel).join('·')}`),
          h('td', { style:{ fontSize:'13px' } }, c.why || '-'),
          h('td', h('span.tag.' + (c.state === 'in' ? 'ok' : c.state === 'out' ? 'stop' : 'check'), c.manual ? (c.state === 'in' ? '직접 넣음' : '직접 뺌') : c.state === 'out' ? '뺌' : '확인 필요(지금은 뺌)')))))))));
  }

  // 결과
  const L = window.LIMITS[group].chars;
  root.appendChild(h('div.row', { style:{ margin:'28px 0 10px' } }, h('h2', { style:{ fontSize:'22px' } }, term ? '학생별 완성 문장' : '학생별 완성 문장 (1·2학기 통합)'), h('span.spacer'),
    h('label', { style:{ fontSize:'13.5px', display:'flex', gap:'6px', alignItems:'center' } },
      h('input', { type:'checkbox', checked: d.settings.ownFirst !== false, onchange: e => { d.settings.ownFirst = e.target.checked; S.save(); V.rerender(); } }), '개별 문장(임원·개인 특기사항)을 앞에')));
  root.appendChild(h('p', { style:{ margin:'0 0 12px', color:'var(--steel)', fontSize:'14px' } },
    '개별 문장은 [', h('a', { href: '#write-' + group, onclick: e => { e.preventDefault(); SGB.go('write-' + group, { t:'write' }); } }, '③ 학생별 개인 문장'), '] 탭에서 학생별로 저장한 내용이 자동으로 붙어요.'));
  if(R.rows.some(r => [1, 2].some(t => r.items.filter(x => x.term === t).length > 1))) root.appendChild(h('div.rand-row', h('b', '문장 순서'),
    h('div.rand-btns',
      h('button.btn.sm', { type:'button', title:'예시문을 이어 붙이는 순서만 학생마다 다르게 섞어요. 들어간 예시문은 그대로예요', onclick: () => change(() => E.shuffleOrder(group, term), '학생마다 문장 순서를 섞었어요. 누를 때마다 다시 섞여요') }, '⇄ 학생마다 섞기'),
      R.rows.some(r => r.moved) ? h('button.btn.sm', { type:'button', onclick: () => change(() => E.clearOrder(group, term), '문장 순서를 날짜순으로 돌렸어요') }, '날짜순으로') : null),
    h('span', `한 학생만 바꾸려면 문장 사이의 ⇄를 누르세요. ${term ? '앞뒤 문장이 서로 바뀌어요.' : '앞뒤 문장이 서로 바뀌어요. 1학기 다음에 2학기가 오는 것은 그대로예요.'}`)));
  root.appendChild(h('div.tbl-wrap', { style:{ maxHeight:'none' } }, h('table.tbl', h('thead', h('tr', h('th', '번호'), h('th', '이름'), h('th', '문장'), h('th', '분량'), h('th', ''))),
    h('tbody', R.rows.map(r => h('tr',
      h('td.num', r.student.num), h('td', { style:{ whiteSpace:'nowrap' } }, r.student.name),
      h('td.txt', !Object.values(r.cells).some(c => c.auto === 'in' || c.chosen) && R.acts.length >= 3 ? h('div', { style:{ marginBottom:'4px' } }, h('span.tag.check', '모든 활동 불참 — 사유 입력 필요 (예: 장기결석으로 활동 내용이 없음.)'))
        : r.short > 0 && Object.values(r.cells).some(c => c.auto === 'in') ? h('div', { style:{ marginBottom:'4px' } }, h('span.tag.check', `더 넣을 활동이 없어 예시문 ${r.parts.length}개만 넣었어요`)) : null, r.text ? [r.own ? h('span', { style:{ background:'var(--t-lavender)', borderRadius:'3px' } }, r.own) : null, r.own && r.common ? ' ' : null, V.itemList(group, r, { mark: !term })] : h('span.muted', '(넣을 문장 없음)')),
      h('td', { style:{ whiteSpace:'nowrap', fontSize:'12.5px', color: r.bytes > L * 3 ? 'var(--err)' : 'var(--steel)' } }, `${r.bytes.toLocaleString()} / ${(L * 3).toLocaleString()} B`, h('br'), `약 ${Math.ceil(r.bytes / 3)}자`),
      h('td.row-acts', stepper(r), h('button.btn.sm', { onclick: () => copyText(r.text) }, '복사'),
        r.items.length ? h('button.btn.ghost.sm', { onclick: () => change(() => E.clearRow(group, r, term), `${r.student.num}번 ${r.student.name} 학생의 예시문을 모두 뺐어요`) }, '모두 빼기') : null,
        r.manual ? h('button.btn.ghost.sm', { title:'직접 넣고 뺀 것과 개수를 지우고 자동 배정으로 돌아가요', onclick: () => change(() => E.resetManual(group, term, r.student.num), '자동 배정으로 되돌렸어요') }, '자동으로') : null)))))));
  root.appendChild(h('div.callout', { style:{ marginTop:'16px' } }, h('span.ic', '※'), h('div',
    h('p', '분량은 NEIS와 같은 방식(한글 3Byte · 영문·숫자·공백 1Byte)으로 계산해 Byte로 보여 줘요. 1,500 Byte가 한글 500자예요.'),
    h('p', '예시문은 학교가 제공한 공통 문장이에요. 학생 개인의 참여 모습을 덧붙이면 "개별적 특성"이 더 잘 드러나요.'))));

  function change(fn, msg){ fn(); S.save(); V.rerender(true); if(msg) toast(msg); }
  /* 이 학생의 예시문 개수 [−] 2 [+] (통합 화면이면 학기마다) */
  function stepper(r){
    return h('div.ex-steps', (term ? [term] : [1, 2]).map(t => h('span.step-row', term ? null : h('small', `${t}학기`),
      h('button', { type:'button', 'aria-label': `${r.student.name} 예시문 하나 줄이기`, disabled: r.n[t] < 1, onclick: () => change(() => E.bump(group, r, t, -1)) }, '−'),
      h('b', r.n[t]),
      h('button', { type:'button', 'aria-label': `${r.student.name} 예시문 하나 늘리기`, onclick: () => { const ok = E.bump(group, r, t, 1); if(!ok) E.setCount(r.student.num, group, t, r.n[t]); change(() => {}, ok ? '' : '이 학생에게 더 넣을 활동이 없어요'); } }, '+'))));
  }
  /* t = 1 · 2 · 0(둘 다). 그 학기에 직접 정한 것이 있으면 어떻게 할지 물어요 */
  function randomize(t){
    const where = t ? `${t}학기` : '1·2학기', rows = (t ? [t] : [1, 2]).map(x => E.assign(group, x)).filter(x => x.acts.length);
    if(!rows.length) return toast(`${where}에 예시문이 있는 활동이 없어요. ①에서 먼저 넣어 주세요`);
    const hand = new Set(rows.flatMap(x => x.rows.filter(r => r.manual).map(r => r.student.num)));
    const blank = rows.every(x => x.rows.every(r => r.manual && !r.items.length));      // 모두 빼 둔 상태면 물을 것이 없어요
    const run = keep => { const same = E.randomize(group, t, keep); S.save(); V.rerender(true);
      toast(`${where}${t ? '만' : '를'} 새로 배정했어요 · ` + (same.length ? `${same.length > 5 ? same.length + '명' : same.map(n => n + '번').join(', ')}은 활동이 모자라거나 직접 고른 칸이라 두 학기에 같은 활동이 있어요` : '두 학기에 겹치는 활동이 없어요')); };
    if(!hand.size || blank) return run(false);
    modal(`${where}${t ? '만' : ''} 무작위 배정`, h('div', h('p', { style:{ margin:'0 0 8px' } }, `${where}에 직접 넣거나 빼거나 개수를 바꾼 학생이 ${hand.size}명 있어요.`),
      h('ul.must', h('li', h('b', '직접 정한 것은 두기'), ' — 직접 넣거나 뺀 칸과 학생별 개수는 그대로 두고 나머지만 새로 골라요. 0개로 비워 둔 학생은 빈 채로 남아요.'), h('li', h('b', '모두 새로 배정'), ` — 직접 정한 것까지 지우고 ${where} 전체를 새로 골라요.`)),
      h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:0 } }, `${t ? `${3 - t}학기는 바뀌지 않아요. ` : ''}되돌리려면 Ctrl+Z를 누르세요.`)),
      [{ label:'취소' }, { label:'모두 새로 배정', run: () => run(false) }, { label:'직접 정한 것은 두기', primary: true, run: () => run(true) }]);
  }
  async function clearAll(){
    const where = term ? `${term}학기` : '1·2학기';
    if(!(await confirmBox('모든 학생 예시문 빼기', `우리 반 ${R.rows.length}명에게 들어간 ${where} 예시문을 모두 뺄까요? ①에 넣은 예시문과 ③ 개인 문장은 그대로 남아요. 뺀 뒤에는 표의 칸이나 [+]로 필요한 것만 넣을 수 있어요.`, '모두 빼기'))) return;
    change(() => R.rows.forEach(r => E.clearRow(group, r, term)), '모두 뺐어요 · 되돌리려면 Ctrl+Z');
  }
  async function backAll(){
    if(!(await confirmBox('자동 배정으로 되돌리기', `${R.rows.filter(r => r.manual).length}명에게 직접 넣고 뺀 것과 학생마다 바꾼 개수를 지우고, 자동으로 고른 배정으로 돌아갈까요?`, '되돌리기'))) return;
    change(() => E.resetManual(group, term), '자동 배정으로 되돌렸어요');
  }
};
/* 한 학생의 공통 예시문: 문장마다 ✕로 빼기, 문장 사이 ⇄로 앞뒤 바꾸기 (②·③·내가 쓴 글 공통). o.mark = 학기 표시, o.term = 그 학기만, o.paint = 글자 꾸미기 */
V.itemList = function(group, row, o){
  o = o || {}; let last = 0;
  return row.items.filter(x => !o.term || x.term === o.term).map((x, i, all) => {
    const swap = i && all[i - 1].term === x.term ? h('button.ex-x.ex-swap', { type:'button', title:'앞 문장과 자리 바꾸기', 'aria-label':`${x.act.name} 예시문을 앞 문장과 바꾸기`, onclick: () => { E.swapPrev(row, x); S.save(); V.rerender(true); } }, '⇄') : null;
    const text = SGB.joinSentences([x.text]), cut = Math.max(0, text.length - 1), mark = o.mark && x.term !== last ? h('span.term-mark', `${x.term}학기`) : null; last = x.term;
    return h('span.ex-item', mark, swap, o.paint ? o.paint(text.slice(0, cut)) : text.slice(0, cut),
      h('span.nw', text.slice(cut), h('button.ex-x', { type:'button', title:`이 문장 빼기 (${x.act.name})`, 'aria-label':`${x.act.name} 예시문 빼기`, onclick: () => { E.setCell(row, x.act, false); S.save(); V.rerender(true); toast('이 학생에게서만 뺐어요 · 되돌리려면 Ctrl+Z'); } }, '✕')), ' ');
  });
};
/* 학생당 예시문 수: 1~4개 버튼 + 직접 입력. 학기 화면에서는 그 학기만, 통합 화면에서는 두 학기 모두 */
function nPick(group, term, nActs){
  const d = S.d, per = (term ? [term] : [1, 2]).map(t => E.defaultPickN(group, t)), cur = per.every(n => n === per[0]) ? per[0] : null;
  const setN = v => {
    v = Math.max(0, Math.min(10, Math.round(+v))); if(isNaN(v)) return;
    const own = d.students.filter(s => (term ? [term] : [1, 2]).some(t => E.countOf(s.num, group, t) !== null)).length;
    const run = all => { E.setPickN(group, term, v); if(all) E.clearCounts(group, term); E.forgetGone(group, term); S.save(); V.rerender(true); };
    if(!own) return run(false);
    modal(`${term ? term + '학기 ' : ''}학생당 ${v}개로 바꾸기`, h('p', { style:{ margin:0, color:'var(--slate)' } }, `개수를 따로 바꾼 학생이 ${own}명 있어요. 이 학생들도 ${v}개로 바꿀까요? 직접 넣거나 뺀 칸은 그대로 둬요.`),
      [{ label:'취소', run: () => V.rerender(true) }, { label:'그 학생들은 그대로', run: () => run(false) }, { label:'모두 바꾸기', primary: true, run: () => run(true) }]);
  };
  const inp = h('input.len-in', { type:'number', min:0, max:10, step:1, inputmode:'numeric', placeholder:'직접', 'aria-label':'학생당 예시문 수 직접 입력', value: cur === null || [1, 2, 3, 4].includes(cur) ? '' : cur,
    onchange: e => { if(e.target.value !== '') setN(e.target.value); } });
  return h('div.len-pick',
    h('div.seg', [1, 2, 3, 4].map(n => h('button' + (cur === n ? '.on' : ''), { type:'button', onclick: () => setN(n) }, n + '개'))),
    h('span.len-or', '또는'), inp, h('span.len-unit', '개'),
    cur === null ? h('span.tag.gray', `지금은 1학기 ${per[0]}개 · 2학기 ${per[1]}개`) : null,
    nActs && cur > nActs ? h('span.tag.check', `활동이 ${nActs}개뿐이라 최대 ${nActs}개`) : null);
}
function short(n){ const o = n.replace(/^[12]\s*학기\s*/, ''); n = o.replace(/교육|예방|및|\s/g, ''); if(n.length < 2) n = o; return n.length > 6 ? n.slice(0, 6) + '…' : n; }
function stat(v, label, color){ return h('div.card', { style:{ padding:'16px' } }, h('div.stat', h('b', { style: color ? { color } : null }, v), h('span', label))); }
function exportCsv(R, group, term){
  const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  const lines = [['번호', '이름', '특기사항', 'Byte', '글자수(한글 환산)'].map(q).join(',')];
  for(const r of R.rows) lines.push([r.student.num, r.student.name, r.text, r.bytes, Math.ceil(r.bytes / 3)].map(q).join(','));
  download(`${S.d.settings.grade}-${S.d.settings.cls}_${term ? term + '학기' : '1·2학기 통합'}_${group === 'career' ? '진로' : '자율자치'}.csv`, '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}
})();
