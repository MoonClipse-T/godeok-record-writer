/* AI와 함께 쓰기 — 5개 영역 작성 화면 */
(function(){
'use strict';
const { S, h, clear, toast, modal, copyText, neisBytes } = SGB;
const E = SGB_ENGINE, AI = SGB_AI;
const V = window.SGB_VIEWS = window.SGB_VIEWS || {};

const TARGETS = { seteuk:[250, 350, 450], haengteuk:[200, 250, 290], club:[250, 350, 450], jayul:null, career:null };
let lastPrompt = null;
/* AI 작업은 다른 화면으로 가도 계속돼요 (학생·과목마다 따로). 끝나면 저장하고, 그 화면이 열려 있으면 다시 그려요 */
const busy = new Map();   // '영역§열쇠' → AbortController
let liveKey = null;       // 지금 ④ 한 명씩 쓰기에 열려 있는 글

V.write = function(root, params){
  const d = S.d;
  const area = params.area in window.AREAS ? params.area : 'seteuk';
  const A = window.AREAS[area], F = window.FIELDS[area], LIM = window.LIMITS[area].chars;
  const subject = area === 'seteuk' ? (params.subj || d.settings.lastSubject || '과학') : '';
  const twoPart = area === 'jayul' || area === 'career';
  const bankArea = area === 'seteuk' || area === 'club' || area === 'haengteuk';
  if(bankArea && V.bankSync) V.bankSync();          // ②에서 고른 문장을 ④·내가 쓴 글로
  const ownList = SGB.ownRoster(area);              // 교과 세특·동아리: 반 명렬표 대신 학생을 따로 넣어요
  const students = peopleFor(area, subject, bankArea);
  const multiCls = students.some(s => !s.home);
  const B = SGB.byteTxt;       // 분량은 NEIS처럼 Byte로
  const numTxt = SGB.numTxt;   // 번호 없이 넣은 학생은 번호를 보여 주지 않아요
  const label = s => `${multiCls && s.cls !== '' ? s.cls + '반 ' : ''}${numTxt(s.num) ? numTxt(s.num) + '번 ' : ''}${s.name}`;
  const student = params.s === '' ? null : (params.s === undefined ? students[0] : students.find(s => s.sid === String(params.s))) || null;
  const key = student ? (area === 'seteuk' ? `${student.sid}|${subject}` : student.sid) : (area === 'seteuk' ? `_|${subject}` : '_');
  const bucket = d.drafts[area] = d.drafts[area] || {};
  const dr = bucket[key] = bucket[key] || { fields:{}, subj:{}, officer:[], checks:{}, text:'', notes:'' };
  if(student && !student.home) dr.who = { cls: student.cls, num: student.num, name: student.name };
  const save = () => { dr.at = new Date().toISOString(); S.save(); };
  const nav = (p) => { const q = Object.assign({ s: student ? student.sid : '', subj: subject || undefined, t:'write' }, p); SGB.go('write-' + area, q); };
  lastPrompt = null; liveKey = null;
  const jk = area + '§' + key;

  // 공통 예시문 (자율·자치 / 진로)
  let common = '', commonBytes = 0, comRow = null;
  if((area === 'jayul' || area === 'career') && student){
    const R = E.assign(area, 0);          // 특기사항은 학년 단위라 1·2학기 예시문을 함께
    const row = R.rows.find(r => r.student.num === student.num);
    if(row){ common = row.common; comRow = row; commonBytes = neisBytes(common); }
  }
  const ownLimitChars = (area === 'jayul' || area === 'career') ? Math.max(0, LIM - Math.ceil(commonBytes / 3) - 1) : LIM;

  /* 머리 */
  root.appendChild(h('header.ph',
    h('div.crumbs', 'AI와 함께 쓰기 · ', h('span.tag.' + A.tint, A.name), ' · 입력: ', A.who),
    h('h1', A.full), h('p.lead', A.lead)));

  /* 자율·자치 / 진로: ① 예시문 넣기 → ② 문장 배정 → ③ 학생별 개인 문장 */
  if(twoPart){
    const hasActs = E.activitiesFor(area, 0).some(a => a.sentences.length);
    const tab = ['acts', 'assign', 'write'].includes(params.t) ? params.t : (hasActs ? 'write' : 'acts');
    root.appendChild(h('div.tabs.step-tabs', [['acts', '1', '예시문 넣기'], ['assign', '2', '문장 배정'], ['write', '3', '학생별 개인 문장']].map(([k, n, l]) =>
      h('button' + (k === tab ? '.on' : ''), { onclick: () => SGB.go('write-' + area, { t: k, s: student ? student.sid : '', term: params.term }) }, h('span.step-n', n), l))));
    if(tab === 'acts'){ V.activities(root, { embed: area, term: params.term }); return; }
    if(tab === 'assign'){ V.assign(root, { embed: area, term: params.term }); return; }
  }

  /* 교과 세특 · 동아리 · 행특: ① 활동과 표현 → ② 학생별 고르기 → ③ 완성 문장 → ④ 한 명씩 쓰기 (엑셀 입력 양식과 같은 흐름) */
  if(bankArea){
    const mine = V.bankSets ? V.bankSets(area) : [];
    const tab = ['items', 'students', 'result', 'write'].includes(params.t) ? params.t : (mine.length || area === 'haengteuk' ? 'write' : 'items');   // 행특은 학생마다 따로 쓰는 글이라 ④부터 열어요
    const cur = mine.find(x => x.id === params.set) || null;
    const nVar = mine.reduce((n, x) => n + x.items.reduce((m, it) => m + it.vars.filter(v => String(v.text || '').trim()).length, 0), 0);
    root.appendChild(h('div.tabs.step-tabs', [['items', '1', '활동과 표현', mine.length ? `표현 ${nVar}` : ''], ['students', '2', '학생별 고르기', ''], ['result', '3', '완성 문장', ''], ['write', '4', '한 명씩 쓰기', '']].map(([k, n, l, c]) =>
      h('button' + (k === tab ? '.on' : ''), { onclick: () => SGB.go('write-' + area, { t: k, s: student ? student.sid : '', subj: subject || undefined, set: cur ? cur.id : params.set, g: params.g }) }, h('span.step-n', n), l, c ? h('span.tab-n', c) : null))));
    if(tab !== 'write'){ V.bank(root, { embed: area, t: tab, set: params.set, g: params.g, subj: subject }); return; }
  }

  liveKey = jk;

  /* 학생 고르기 */
  const idx = student ? students.indexOf(student) : -1;
  const opt = s => h('option', { value: s.sid, selected: s === student || undefined }, `${ownList ? students.indexOf(s) + 1 + '. ' : ''}${label(s)}${hasText(area, s, subject) ? ' ✓' : ''}`);
  const classes = [...new Set(students.map(s => String(s.cls)))];
  const bar = h('div.student-bar',
    h('b', { style:{ fontSize:'14px', color:'var(--ink)' } }, '학생'),
    h('select', { onchange: e => nav({ s: e.target.value }) },
      h('option', { value:'' }, students.length ? '선택 안 함 (연습용)' : '학생 없음 (연습용)'),
      multiCls && classes.length > 1
        ? classes.map(c => h('optgroup', { label: c === '' ? '반 없음' : `${c}반${students.some(s => s.home && String(s.cls) === c) ? ' (우리 반)' : ''}` }, students.filter(s => String(s.cls) === c).map(opt)))
        : students.map(opt)),
    h('button.btn.sm', { disabled: idx <= 0 || undefined, onclick: () => nav({ s: students[idx - 1].sid }) }, '← 이전'),
    h('button.btn.sm', { disabled: idx < 0 || idx >= students.length - 1 || undefined, onclick: () => nav({ s: students[idx + 1].sid }) }, '다음 →'),
    h('button.btn.sm', { onclick: () => addPeople() }, '+ 학생 추가'),
    student && bankArea && (ownList || !student.home) ? h('button.btn.ghost.sm', { onclick: () => removeStudent() }, '이 학생 빼기') : null,
    h('span.spacer'),
    h('span', { style:{ fontSize:'12.5px', color:'var(--steel)' } }, dr.at ? '저장됨 · ' + new Date(dr.at).toLocaleString('ko-KR', { month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit' }) : '입력하면 자동 저장돼요'));
  root.appendChild(bar);

  /* 학생 빼기: 잘못 넣은 학생을 이 영역(세특은 과목) 목록에서 통째로 빼요 */
  async function removeStudent(){
    const inG = V.bankGroupCount ? V.bankGroupCount(area, subject, student.sid) : 0;
    const where = area === 'seteuk' ? `${subject} 세특` : A.name;
    const ok = await SGB.confirmBox('이 학생 빼기', `${label(student)}을(를) ${where} 학생 목록에서 뺄까요? 이 학생의 완성 문장${inG ? `, ② 학생별 고르기(묶음 ${inG}개)에서 고른 표현과 개인 문장` : ''}도 함께 지워져요. 우리 반 명렬표와 다른 영역의 글은 그대로예요.`, '빼기');
    if(!ok) return;
    const next = students[idx + 1] || students[idx - 1] || null;
    if(V.bankRemovePerson) V.bankRemovePerson(area, subject, student.sid);
    else { delete bucket[key]; S.save(); }
    toast(`${label(student)}을(를) 뺐어요`);
    nav({ s: next ? next.sid : '' });
  }

  /* 학생 추가: 반 이름(번호는 없어도 됨)으로 ④에 바로 넣기 */
  function addPeople(){
    const home = d.settings.cls === undefined || d.settings.cls === null ? '' : String(d.settings.cls);
    const box = SGB.peopleBox(bankArea ? { rows: 6, noNum: true, needCls: ownList } : { rows: 5, seq: Math.max(0, ...d.students.map(s => s.num)), placeholder:'한 줄에 한 명씩: 이름\n예)\n김○○\n또는 번호와 함께: 12 이○○' });
    const note = bankArea
      ? `${ownList ? '' : `우리 반${home ? `(${home}반)` : ''} 학생은 이름만, 다른 반 학생은 `}반과 이름만 적으면 돼요 (9 김○○ · 9반 김○○). 번호가 있는 명단이나 학번 이름을 그대로 붙여넣어도 읽어요. 순서는 반·번호 오름차순으로 맞춰요.`
      : `${A.name}은 우리 반 학생만 써요. 이름만 적으면 맨 끝 번호 다음으로 번호를 매기고, 명렬표에도 함께 들어가요.`;
    modal('학생 추가', h('div', h('p', { style:{ margin:'0 0 10px', fontSize:'13.5px', color:'var(--slate)' } }, note), box.el), [{ label:'취소' }, { label:'추가', primary: true, run: () => {
      const list = box.get().list;
      if(!list.length){ toast('읽은 학생이 없어요. 한 줄에 한 명씩 적어 주세요'); return false; }
      const isHome = x => x.cls === '' ? !ownList : String(x.cls) === home;
      if(bankArea){ if(!ownList) list.forEach(x => { if(x.cls === '' && home) x.cls = +home; }); SGB.autoNum(area, list); }
      const added = [];
      let first = null, skip = 0, other = 0;
      for(const x of list){
        if(!ownList && isHome(x) && d.students.some(s => s.num === x.num)){ skip++; if(!first) first = String(x.num); continue; }
        if(bankArea){
          // 세특·동아리·행특: 명렬표는 그대로 두고 이 영역에만 학생을 올려요 (열쇠 "반-번호", 세특·동아리의 우리 반 학생은 번호)
          const cls = String(x.cls);
          const mine = ownList && isHome(x) && d.students.find(s => s.num === x.num && (!x.name || s.name === x.name));
          const sid = mine ? String(x.num) : `${cls || 0}-${x.num}`;
          const k = area === 'seteuk' ? `${sid}|${subject}` : sid;
          const who = { cls, num: x.num, name: x.name };
          if(bucket[k] || students.some(p => p.sid === sid)){ skip++; if(bucket[k] && !bucket[k].who && !mine) bucket[k].who = who; if(bucket[k] && mine) bucket[k].keep = true; if(!first) first = sid; continue; }
          bucket[k] = Object.assign(V.bankBlank ? V.bankBlank() : { fields:{}, subj:{}, officer:[], checks:{}, text:'', notes:'' }, mine ? { keep: true } : { who });
          added.push(x); if(!first) first = sid;
        }else{
          if(!isHome(x)){ other++; continue; }
          d.students.push({ num: x.num, name: x.name, per:{}, memo:'' });
          added.push(x); if(!first) first = String(x.num);
        }
      }
      d.students.sort((p, q) => p.num - q.num);
      S.save();
      if(!added.length){ toast(other ? `${A.name}은 우리 반 학생만 넣을 수 있어요` : '이미 있는 학생이에요'); if(first) nav({ s: first }); return; }
      toast(`${added.length}명 추가했어요${skip ? ` · 이미 있던 ${skip}명은 그대로` : ''}${other ? ` · 다른 반 ${other}명은 뺐어요` : ''}`);
      nav({ s: first });
    } }]);
    setTimeout(() => box.ta.focus(), 30);
  }
  if(!students.length) root.appendChild(h('div.callout.info', h('span.ic', 'ⓘ'), h('p',
    ownList ? [`${area === 'seteuk' ? '교과 세특은' : '동아리는'} 우리 반 명렬표를 쓰지 않아요. 위의 [+ 학생 추가]나 [② 학생별 고르기]에 ${area === 'seteuk' ? '세특을 써 줄' : '동아리'} 학생을 반과 이름으로 넣으면(번호는 없어도 돼요), 학생별로 저장하며 이어서 쓸 수 있어요. `,
      h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'students', subj: subject || undefined }); } }, '② 학생 명단 넣기 →')]
    : bankArea ? ['[② 학생별 고르기]에 학생 명단(반 이름)을 넣거나 우리 반 명렬표를 올리면, 학생별로 저장하며 이어서 쓸 수 있어요. ',
      h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'students', subj: subject || undefined }); } }, '② 학생 명단 넣기 →'), ' · ', h('a', { href:'#class' }, '명렬표 올리기 →')]
      : ['명렬표를 올리면 학생별로 저장하며 이어서 쓸 수 있어요. ', h('a', { href:'#class' }, '명렬표 올리기 →')])));

  /* 왼쪽: 입력 칸 */
  const left = h('div');
  left.appendChild(h('div.must-card',
    h('div.must-h', h('b', '꼭 지킬 것'), h('a', { href:'#guide', onclick: e => { e.preventDefault(); SGB.go('guide', { a: area }); } }, '기재 기준 자세히 →')),
    h('ul.must', A.musts.map(m => h('li', m))),
    window.SAME_ACT && window.SAME_ACT[area] ? h('div.must-same', h('b', '같은 활동을 한 학생이 여럿이면'), h('span', window.SAME_ACT[area].short),
      window.SAME_ACT[area].bank ? h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'items', subj: subject || undefined }); } }, '① 활동과 표현 →')
        : h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'assign' }); } }, '② 문장 배정 →')) : null));
  let secNo = 0;
  const secHead = (title, sub) => h('div.sec-h', h('span.sec-n', String(++secNo)), h('b', title), sub ? h('span', sub) : null);

  if(area === 'seteuk'){
    left.appendChild(secHead('과목 고르기', '과목마다 확인할 칸이 달라져요'));
    left.appendChild(h('div.f', { style:{ marginBottom:'26px' } },
      h('div.chips', Object.keys(window.SUBJECTS).map(k => h('span.chip' + (k === subject ? '.on' : ''), { onclick: () => { d.settings.lastSubject = k; S.save(); nav({ subj: k }); } }, k)))));
  }
  const tgts = TARGETS[area];
  if(!dr.target) dr.target = tgts ? tgts[area === 'haengteuk' ? 2 : 1] : Math.min(250, ownLimitChars);

  left.appendChild(secHead(area === 'seteuk' ? '수업에서 본 장면' : '관찰한 내용', '칸마다 한두 줄, 완성된 문장이 아니어도 돼요'));
  for(const f of F){
    if(f.type === 'subject'){ left.appendChild(subjectBox(subject, dr, save)); continue; }
    left.appendChild(fieldEl(f, dr, save));
  }
  // 예시 글 (선택): 잘 쓴 글을 넣어 두면 AI가 그 느낌을 따라 써요
  left.appendChild(secHead('예시 글', '선택 · 이런 느낌으로 써 달라고 보여 주는 글'));
  left.appendChild(V.sampleBox(area));
  // 참고 자료 (선택): 이 학생의 보고서·활동지나 수업 자료를 올리면 AI가 함께 읽어요
  left.appendChild(secHead('참고 자료', '선택 · 이 학생의 보고서·활동지나 수업 자료'));
  dr.materials = dr.materials || [];
  left.appendChild(h('div.f', { style:{ marginBottom:'26px' } },
    h('div.lab', h('span.ask', '올리면 AI가 읽고 활동 내용을 정확히 써요. 이 학생이 한 일은 위 칸과 이 학생의 결과물에 있는 것만 써요.')),
    SGB.materialsBox(dr.materials, () => save())));
  left.appendChild(secHead(tgts ? '원하는 분량' : '개별 문장 분량'));

  // 분량: 자주 쓰는 길이 + 글자 수 직접 입력
  let lenEl;
  if(tgts){
    lenEl = SGB.lenPick({ presets: tgts.map(t => [t]), value: +dr.target, min: 30, max: LIM, onChange: v => { dr.target = v; save(); } });
    left.appendChild(h('div.f', { style:{ marginBottom:'18px' } }, h('div.lab', h('span.ask', `NEIS 한도 ${B(LIM * 3)} (한글 ${LIM}자) · 한글 1자 = 3Byte · 직접 적어도 돼요`)), lenEl));
  }else{
    const sugg = Math.max(0, Math.min(ownLimitChars - 10, 200));
    dr.target = Math.min(+dr.target || sugg, ownLimitChars) || sugg;
    lenEl = SGB.lenPick({ presets: [100, 150, 200].filter(v => v <= ownLimitChars).map(v => [v]), value: +dr.target, min: 30, max: Math.max(30, ownLimitChars), onChange: v => { dr.target = v; save(); } });
    left.appendChild(h('div.f', { style:{ marginBottom:'18px' } },
      h('div.lab', h('span.ask', common ? `공통 예시문이 ${B(commonBytes)}라서 개별 문장은 ${B(ownLimitChars * 3)}까지 쓸 수 있어요` : `학년 단위 ${B(LIM * 3)} (한글 ${LIM}자) · 직접 적어도 돼요`)), lenEl));
  }

  /* 오른쪽: 결과 */
  const ta = h('textarea.result', { placeholder:'왼쪽 칸을 채우고 [AI로 초안 쓰기]를 눌러 보세요.\n\n직접 써 넣어도 되고, AI가 쓴 문장을 여기서 바로 고쳐도 돼요.', value: dr.text || '' });
  const meterBar = h('i'); const meterTxt = h('div.meter-txt');
  const lintBox = h('div.lint');
  const notesBox = h('div');
  const modeTag = h('span.tag.gray', AI.modeLabel());
  // 그동안 AI에게 고쳐 달라고 했던 요청: 다음 초안부터 알아서 반영 (누르면 목록을 보고 지울 수 있어요)
  const nAsk = AI.myAsks({ area }).length;
  const styleTag = nAsk ? h('button.tag.sky', { type:'button', style:{ border:0, cursor:'pointer' }, title:'선생님이 그동안 AI에게 고쳐 달라고 했던 요청을 기억해 두고, 처음부터 반영해 써요. 눌러서 확인하고 지울 수 있어요.', onclick: () => showAsks() }, `내 요청 반영 · ${nAsk}`) : null;
  const nMine = AI.myStyle({ area, subj: subject, skip: [dr.text] }).length;
  const mineTag = nMine ? h('span.tag.sky', { title:'선생님이 이 기기에서 확정해 둔 완성 문장과 표현 중 가까운 것을 AI가 알아서 찾아 문체를 따라 써요. 내용은 가져오지 않아요. 무엇을 보내는지는 [AI에게 보내는 내용]에서 볼 수 있어요.' }, `내 글 반영 · ${nMine}`) : null;
  function showAsks(){
    const box = h('div');
    const draw = () => {
      const list = AI.myAsks({ area });
      clear(box).append(h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, 'AI에게 고쳐 달라고 적었던 말을 이 기기에 모아 두고, 다음 초안부터 처음부터 반영해요. 자주 한 요청부터 최대 8개를 보내요. 더는 반영하지 않을 요청은 지워 주세요.'),
        ...(list.length ? list.map(x => h('div.row', { style:{ gap:'8px', padding:'6px 0', borderTop:'1px solid var(--hair)', flexWrap:'nowrap' } },
          h('span', { style:{ flex:1, fontSize:'14px' } }, x.t), x.n > 1 ? h('span.tag.gray', x.n + '번') : null,
          h('button.btn.ghost.sm', { title:'이 요청 잊기', onclick: () => { AI.forgetAsk(x.t); draw(); } }, '✕'))) : [h('p.muted', '기억해 둔 요청이 없어요.')]));
    };
    draw();
    modal('내 요청 반영', box, [{ label:'닫기', primary: true, run: () => { V.rerender(true); } }]);
  }
  const genBtn = h('button.btn.primary', { style:{ flex:'1' } }, dr.text ? 'AI로 다시 쓰기' : 'AI로 초안 쓰기');
  const refineIn = h('textarea', { rows: 1, placeholder:'예: 협력하는 모습을 조금 더 살려 줘' });
  if(!(window.CSS && CSS.supports('field-sizing', 'content'))) refineIn.addEventListener('input', () => { refineIn.style.height = 'auto'; refineIn.style.height = refineIn.scrollHeight + 2 + 'px'; });   // 길게 쓰면 줄이 내려오며 칸이 늘어나요 (최신 브라우저는 CSS만으로)
  refineIn.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); doRefine(refineIn.value); } });   // Enter 보내기 · Shift+Enter 줄 바꿈
  const lintCount = h('span.tag.gray');
  // 지금 문장을 원하는 글자 수로 맞추기
  const fitIn = h('input.len-in', { type:'number', min: 90, max: ownLimitChars * 3, step: 30, inputmode:'numeric', placeholder: String((+dr.target || 0) * 3 || ''), 'aria-label':'맞출 분량(Byte)' });
  const fitRow = h('div.ask-len', h('span', '지금 문장을'), fitIn, h('span', 'Byte로'),
    h('button.btn.sm', { onclick: () => {
      const n = Math.round(+fitIn.value / 3 || +dr.target);   // 화면은 Byte, AI에게는 한글 글자 수로
      if(!n || n < 30) return toast('90 Byte 이상으로 적어 주세요');
      if(n > ownLimitChars) return toast(`이 칸은 ${B(ownLimitChars * 3)}까지예요`);
      dr.target = n; save(); lenEl && lenEl.set(n); lastPrompt = null;
      doRefine(`전체 분량을 띄어쓰기 포함 약 ${AI.charsFor(n)}자(${n * 3} Byte)로 맞춰 주세요. 내용은 유지하고, 늘릴 때는 입력에 있는 사실만 더 자세히 써 주세요.`);
    } }, '맞추기'));
  const verify = h('details.verify', h('summary', '입력 전 확인 ', h('span', '기재요령 19쪽 · 스스로 점검')),
    [['fact', '학생의 실제 수행과 다른 허위·과장 내용이 없어요'], ['rule', '기재요령 유의사항(금지 항목·명사형 종결 등)을 지켰어요'], ['mine', '교사인 내가 관찰한 사실로 직접 확인했어요']].map(([k, l]) =>
      h('label', h('input', { type:'checkbox', checked: !!dr.checks[k], onchange: e => { dr.checks[k] = e.target.checked; save(); } }), h('span', l))));

  const paper = h('div.paper',
    h('div.paper-head', h('b', '완성 문장'), h('span.spacer', { style:{ flex:1 } }), mineTag, styleTag, modeTag),
    ta,
    h('div.meter', h('div.meter-bar', meterBar), meterTxt),
    notesBox,
    h('div.paper-act', genBtn, h('button.btn', { onclick: () => doCopy() }, '복사')),
    h('div.paper-tools',
      h('button', { onclick: () => SGB_SPELL.open(() => ta.value, t => { ta.value = t; dr.text = t; save(); refresh(); }) }, '맞춤법 검사'),
      h('button', { onclick: () => { SGB.go('mine', { a: area, sel: area + '§' + key }); } }, '내가 쓴 글에서 보기'),
      h('button', { onclick: () => showPrompt() }, 'AI에게 보내는 내용')),
    h('div.paper-sec', h('div.paper-sec-h', h('b', 'AI에게 고쳐 달라고 하기')),
      h('div.ask-ai', refineIn, h('button.btn', { onclick: () => doRefine(refineIn.value) }, '고쳐 쓰기')),
      h('div.chips.sm', (area === 'haengteuk' ? ['이 학생다운 느낌을 더 살려서', '더 담담하게', '칭찬을 줄이고 장면 위주로', '첫 문장을 다르게', '성장한 모습을 앞에', '조금 더 짧게'] : ['조금 더 짧게', '조금 더 구체적으로', '문장을 더 자연스럽게', '성장·변화를 더 드러나게', '평가어를 줄이고 행동 위주로']).map(q => h('span.chip', { onclick: () => doRefine(q) }, q))),
      fitRow),
    h('div.paper-sec', h('div.paper-sec-h', h('b', '자동 점검'), lintCount), lintBox),
    verify);

  const right = h('div.out-pane', paper);
  if(common){
    right.appendChild(h('div.card', { style:{ marginTop:'14px', padding:'16px' } },
      h('div.row', h('b', { style:{ fontSize:'13.5px', color:'var(--ink)' } }, '함께 들어갈 공통 예시문'), h('span.spacer'), h('span.tag.lavender', B(commonBytes))),
      h('p', { style:{ fontSize:'13.5px', lineHeight:'1.75', margin:'8px 0 0', color:'var(--slate)' } }, V.itemList(area, comRow, { mark: true })),
      h('a', { href: '#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'assign', term:'all' }); }, style:{ fontSize:'12.5px' } }, '② 문장 배정에서 바꾸기 →')));
  }else if((area === 'jayul' || area === 'career') && student){
    right.appendChild(h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', marginTop:'10px' } }, '배정된 공통 예시문이 없어요. ', h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'acts' }); } }, '① 예시문 넣기 →')));
  }
  if(area === 'career') right.appendChild(hopeBox(dr));
  if(['seteuk', 'club', 'haengteuk'].includes(area)) right.appendChild(bankBox());

  function bankBox(){
    const got = student && V.bankFor ? V.bankFor(area, student.sid, subject) : [];
    if(!got.length) return h('div.bank-hint', h('b', '같은 활동을 한 학생이 여럿이면'),
      h('p', '활동마다 표현을 여러 개 만들어 두고 학생마다 다르게 고르는 '), h('a', { href:'#write-' + area, onclick: e => { e.preventDefault(); SGB.go('write-' + area, { t:'items', subj: subject || undefined }); } }, '① 활동과 표현 →'));
    const texts = [];
    got.forEach(g => { if(!texts.includes(g.text)) texts.push(g.text); });
    const full = SGB.joinSentences(texts);
    const fix = h('button.btn.ghost.sm', { onclick: () => SGB.go('write-' + area, { t:'students', set: got[0].set.id, g: got[0].group.id, subj: subject || undefined }) }, '② 학생별 고르기에서 고치기');
    const head = h('div.row', h('b', '② 학생별 고르기에서 만든 문장'), got.map(g => h('span.tag.gray', V.bankSetLabel(g.set))), h('span.spacer'), h('span.tag.sky', B(neisBytes(full))));
    if(String(dr.text || '') === full) return h('div.card.bank-card', h('div.bank-got', head,
      h('p.bank-in', '이 문장이 위 완성 문장 칸에 들어가 있어요. ②에서 표현을 바꾸면 여기도 함께 바뀌어요. 완성 문장 칸에서 직접 고치면 그때부터는 고친 글을 그대로 둬요.'),
      h('div.row', fix)));
    return h('div.card.bank-card', h('div.bank-got', head,
      h('p', full),
      h('p.bank-in', dr.bankOff && !String(dr.text || '').trim() ? '완성 문장 칸의 글을 지워서 자동으로 다시 채우지 않아요. 다시 쓰려면 아래 [완성 문장에 넣기]를 눌러 주세요.' : String(dr.text || '').trim() ? '완성 문장 칸의 글을 직접 고쳐서, ②의 문장으로 자동으로 바뀌지 않아요.' : ''),
      h('div.row', { style:{ gap:'8px' } },
        h('button.btn.sm.dark', { onclick: () => {
          const cur = ta.value.trim();
          const put = (t, follow) => { ta.value = t; dr.text = t; delete dr.bankOff; if(follow) dr.fromBank = t; save(); refresh(); toast('완성 문장 칸에 넣었어요'); V.rerender(true); };
          if(!cur) return put(full, true);
          modal('완성 문장 칸에 이미 글이 있어요', h('p', { style:{ margin:0, color:'var(--slate)' } }, '②의 문장으로 바꿀까요, 지금 글 뒤에 붙일까요? 바꾸면 다시 ②와 함께 바뀌어요.'),
            [{ label:'취소' }, { label:'뒤에 붙이기', run: () => put(SGB.joinSentences([cur, full]), false) }, { label:'바꾸기', primary: true, run: () => put(full, true) }]);
        } }, '완성 문장에 넣기'),
        fix)));
  }

  root.appendChild(h('div.writer', left, right));

  /* 작성 현황 */
  if(students.length){
    root.appendChild(h('div.card', { style:{ marginTop:'28px' } }, h('h2', { style:{ fontSize:'17px' } }, '작성 현황'),
      h('p.sub', area === 'seteuk' ? `${subject} 과목 기준` : '학생 이름을 누르면 바로 이동해요'),
      h('div.chips', students.map(s => h('span.chip' + (s === student ? '.on' : ''), {
        style: hasText(area, s, subject) && s !== student ? { background:'var(--t-mint)', borderColor:'transparent', color:'var(--d-mint)' } : null,
        onclick: () => nav({ s: s.sid }) }, numTxt(s.num) ? (multiCls && s.cls !== '' ? `${s.cls}-${s.num} ${s.name}` : `${s.num} ${s.name}`) : `${s.cls !== '' ? s.cls + '반 ' : ''}${s.name}`)))));
  }

  /* 동작 */
  const refresh = () => {
    const t = ta.value;
    const b = neisBytes(t), L = ownLimitChars * 3;
    const pct = L ? Math.min(100, b / L * 100) : 0;
    meterBar.style.width = pct + '%';
    meterBar.className = b > L ? 'over' : pct > 90 ? 'near' : '';
    clear(meterTxt).append(
      h('span', { style:{ color: b > L ? 'var(--err)' : 'var(--ink)', fontWeight: 700 } }, `${b.toLocaleString()} / ${L.toLocaleString()} Byte`),
      h('span', common ? `개별 ${B(b)} + 공통 ${B(commonBytes)}` : `${t.length}자 (공백 포함)`));
    const items = E.lint(t, area, { limitChars: ownLimitChars }).concat(AI.copiedFrom(area, t).map(x => ({ level:'check', hit: x.length > 40 ? x.slice(0, 40) + '…' : x, why:'넣어 둔 예시 글의 문장과 거의 같아요. 이 학생의 말로 바꿔 주세요.' })));
    const nStop = items.filter(x => x.level === 'stop').length;
    lintCount.className = 'tag ' + (!t.trim() ? 'gray' : nStop ? 'stop' : items.length ? 'check' : 'ok');
    lintCount.textContent = !t.trim() ? '대기' : nStop ? `입력 불가 ${nStop}` : items.length ? `확인 ${items.length}` : '통과';
    clear(lintBox);
    if(!t.trim()) lintBox.appendChild(h('p', { style:{ fontSize:'12.5px', color:'var(--stone)', margin:'6px 0' } }, '문장이 생기면 금지 표현·종결 어미·분량을 바로 점검해요.'));
    else if(!items.length) lintBox.appendChild(h('div.lint-item', h('span.tag.ok', '통과'), h('div', '자동 점검에서 걸린 곳이 없어요. 그래도 마지막 확인은 선생님 눈으로!')));
    else for(const it of items) lintBox.appendChild(h('div.lint-item', h('span.tag.' + it.level, it.level === 'stop' ? '입력 불가' : '확인'), h('div', h('q', it.hit), h('small', it.why))));
  };
  let tmr;
  ta.addEventListener('input', () => { dr.text = ta.value; if(!ta.value.trim() && dr.fromBank) dr.bankOff = true; clearTimeout(tmr); tmr = setTimeout(() => { save(); refresh(); }, 250); });
  refresh();
  renderNotes();

  function renderNotes(){
    clear(notesBox);
    if(dr.notes) notesBox.appendChild(h('div.callout.warn', { style:{ margin:'0 16px 12px', fontSize:'13px' } }, h('span.ic', '!'), h('div', h('b', area === 'haengteuk' ? 'AI가 바꾸거나 뺀 내용 · 확인할 점' : 'AI가 규칙 때문에 뺀 내용'), h('p', { style:{ whiteSpace:'pre-wrap' } }, dr.notes))));
  }
  function collect(){
    const lines = [];
    if(area === 'seteuk'){
      lines.push(['과목', subject]);
      const sj = window.SUBJECTS[subject];
      lines.push(['이 과목에서 드러나야 할 특성', sj.focus]);
      lines.push(['기재 관점', sj.group === 'arts' ? '성취수준의 특성, 실기능력, 교과적성, 참여도 및 태도 (체육·예술 교과)' : '성취기준에 따른 성취수준의 특성, 학습활동 참여도 및 태도, 활동 내역']);
    }
    for(const f of F){
      if(f.type === 'subject'){
        const sj = window.SUBJECTS[subject];
        for(const it of sj.items){ const v = dr.subj[subject + ':' + it.id]; lines.push([`${subject} · ${it.label}`, Array.isArray(v) ? v.join(', ') : v]); }
        continue;
      }
      if(f.type === 'officer'){ const t = officerText(dr.officer); if(t) lines.push(['임원 문구(이 문구를 그대로 문장 맨 앞에)', t]); continue; }
      if(f.id === 'hope') continue;
      if(f.type === 'select'){ if(f.id === 'semester' && dr.fields.semester === f.options[1]) lines.push(['형식', '(1학기), (2학기)로 나누어 각 학기 내용을 따로 쓰기. 입력 내용에서 학기를 구분할 수 없으면 구분하지 말 것']); continue; }
      const v = dr.fields[f.id];
      lines.push([f.label, Array.isArray(v) ? v.join(', ') : v]);
    }
    return lines;
  }
  function hasInput(lines){ return lines.some(([k, v]) => String(v || '').trim() && !/^(과목|이 과목에서|기재 관점)/.test(k)); }
  function makePrompt(extra){
    return AI.buildPrompt({ area, subj: area === 'seteuk' ? subject : '', targetChars: +dr.target || 300, limitChars: ownLimitChars, lines: collect(), common, extra, refs: SGB.materialsText(dr.materials), current: dr.text, others: area === 'haengteuk' ? AI.htOthers(key) : null });
  }
  async function generate(){
    const lines = collect();
    if(!hasInput(lines) && !SGB.materialsText(dr.materials)){ toast('왼쪽 칸을 하나 이상 채우거나 참고 자료를 올려 주세요'); return; }
    const p = makePrompt();
    await runAI(p, () => { lastPrompt = p; });
  }
  async function doRefine(ask){
    ask = String(ask || '').trim();
    if(!ask) return toast('어떻게 고칠지 적어 주세요');
    if(!ta.value.trim()) return toast('먼저 문장을 만들어 주세요');
    AI.learnAsk(ask, area, subject);   // 다음 초안부터는 처음부터 반영
    const base = lastPrompt || makePrompt();
    await runAI(AI.refinePrompt(base, ta.value, ask), () => { refineIn.value = ''; });
  }
  async function runAI(prompt, after){
    if(busy.has(jk)) busy.get(jk).abort();
    const ctl = new AbortController(); busy.set(jk, ctl);
    const old = ta.value;
    showBusy();
    try{
      const out = await AI.run(prompt, { signal: ctl.signal, onText: t => { ta.value = AI.splitResult(t).text; } });
      let r = AI.splitResult(out);
      // NEIS 한도를 넘으면 한 번만 알아서 줄여요 (AI는 Byte를 정확히 세지 못해요)
      const over = neisBytes(r.text) - ownLimitChars * 3;
      if(r.text && over > 0 && AI.mode() !== 'copy'){
        const base = prompt.messages ? { system: prompt.system, user: prompt.messages[0].content } : prompt;
        const r2 = AI.splitResult(await AI.run(AI.refinePrompt(base, r.text, `지금 글이 ${neisBytes(r.text)} Byte라서 한도 ${ownLimitChars * 3} Byte를 넘습니다. 사실은 되도록 남기고 군더더기를 줄여 ${ownLimitChars * 3 - 20} Byte 안쪽(띄어쓰기 포함 ${Math.max(30, Math.round((ownLimitChars * 3 - 20) / 2.6))}자 이하)으로 맞춰 주세요.`), { signal: ctl.signal, onText: t => { ta.value = AI.splitResult(t).text; } }));
        if(r2.text && neisBytes(r2.text) < neisBytes(r.text)) r = { text: r2.text, notes: r.notes || r2.notes };
      }
      if(!r.text) throw new Error('빈 답이 왔어요. 다시 시도해 주세요.');
      ta.value = r.text; dr.text = r.text; dr.aiText = r.text; dr.notes = r.notes; dr.checks = {};   // aiText: AI가 쓴 그대로인지(고쳤는지) 가리는 데 써요
      Array.from(verify.querySelectorAll('input')).forEach(i => i.checked = false);
      save(); refresh(); renderNotes(); after && after();
      toast(ta.isConnected ? '초안이 준비됐어요. 꼭 읽고 고쳐 주세요' : `${student ? label(student) + ' ' : ''}${A.name} 초안이 준비됐어요. 저장해 뒀어요`);
    }catch(e){
      ta.value = old;
      if(!e.cancel && e.name !== 'AbortError') modal('AI 작성 실패', h('p', e.message), [{ label:'설정 열기', run: () => SGB.go('prefs') }, { label:'닫기', primary: true }]);
    }finally{
      if(busy.get(jk) === ctl) busy.delete(jk);
      if(!busy.has(jk)){ ta.readOnly = false; genBtn.disabled = false; clear(genBtn).append(dr.text ? 'AI로 다시 쓰기' : 'AI로 초안 쓰기'); }
      modeTag.textContent = AI.modeLabel();
      // 다른 화면에 다녀온 사이 끝났으면, 지금 열린 같은 글 화면에 결과를 보여 줘요
      if(!ta.isConnected && liveKey === jk && location.hash === '#write-' + area) V.rerender(true);
    }
  }
  function showBusy(){ genBtn.disabled = true; clear(genBtn).append(h('span.spin'), ' 쓰는 중…'); ta.readOnly = true; }
  if(busy.has(jk)) showBusy();   // 다른 화면에 다녀와도 쓰는 중이면 그대로 표시
  genBtn.addEventListener('click', generate);
  function doCopy(){
    if(!ta.value.trim()) return toast('복사할 문장이 없어요');
    // 체크하지 않아도 바로 복사 (입력 전 확인 목록은 스스로 점검용으로 남겨 둠)
    const stop = E.lint(ta.value, area, { limitChars: ownLimitChars }).filter(x => x.level === 'stop');
    copyText(ta.value).then(ok => { if(ok && stop.length) toast(`복사했어요 · 입력 불가 표시 ${stop.length}건은 한 번 더 확인해 주세요`); });
  }
  function showPrompt(){
    const p = lastPrompt || makePrompt();
    const txt = AI.promptAsText(p, [{ role:'user', content: p.user }]);
    modal('AI에게 보내는 내용', h('div',
      h('p', { style:{ fontSize:'13.5px', color:'var(--slate)', marginTop:0 } }, '학생 이름·번호는 보내지 않아요. 명렬표의 이름이 입력 칸에 들어 있으면 ○○으로 바꿔서 보내요. 기재요령·연수자료 원문 발췌가 함께 전달돼 규칙을 지키도록 해요.'),
      h('details.src', { open: true }, h('summary', '교사 입력 부분'), h('pre', p.user)),
      h('details.src', h('summary', '작성 원칙 · 기재요령 원문'), h('pre', p.system))),
      [{ label:'프롬프트 복사', run: () => { copyText(txt); return false; } }, { label:'닫기', primary: true }]);
  }
};

/* 예시 글 칸: ④와 ①에서 함께 써요. 영역마다 따로 모으고, 이 브라우저에만 저장해요 */
V.sampleBox = function(area){
  const line = h('div.row', { style:{ gap:'10px', alignItems:'center' } });
  const draw = () => {
    const n = AI.samplesOf(area).length;
    clear(line).append(h('button.btn.sm', { type:'button', onclick: open }, n ? '예시 글 보기 · 더 넣기' : '+ 예시 글 넣기'),
      n ? h('span.tag.sky', `${n}편`) : null,
      h('span', { style:{ fontSize:'13px', color:'var(--steel)' } }, n ? '지금 쓰는 내용과 가까운 것부터 8편까지 AI에게 보여 줘요' : '넣어 두면 AI가 글의 흐름과 말투를 따라 써요'));
  };
  function open(){
    const name = window.AREAS[area].name || window.AREAS[area].full;
    const ta = h('textarea', { rows: 6, placeholder:'잘 쓴 글을 여기에 붙여넣으세요. 여러 편이면 사이를 한 줄 띄워 주세요.\n엑셀에서 여러 칸을 복사해 붙여도 돼요.', style:{ width:'100%', fontSize:'14px', lineHeight:'1.65' } });
    const rows = h('div', { style:{ maxHeight:'34vh', overflow:'auto', marginTop:'8px' } }), head = h('div.row', { style:{ marginTop:'18px' } });
    const said = r => toast(r.added ? `예시 글 ${r.added}편을 넣었어요${r.dropped ? ` · 짧거나 겹치는 ${r.dropped}줄은 뺐어요` : ''}` : '넣을 글을 찾지 못했어요. 30자가 넘는 문장만 넣을 수 있어요');
    const list = () => {
      const all = AI.samplesOf(area);
      clear(head).append(h('b', `넣어 둔 예시 글 ${all.length}편`), h('span.spacer'),
        all.length ? h('button.btn.ghost.sm', { type:'button', onclick: () => { AI.dropSample(area); list(); draw(); toast('예시 글을 모두 지웠어요 · Ctrl+Z로 되돌릴 수 있어요'); } }, '모두 지우기') : null);
      clear(rows).append(...all.slice().reverse().map(x => h('div.row', { style:{ gap:'8px', padding:'8px 0', borderTop:'1px solid var(--hair)', flexWrap:'nowrap', alignItems:'flex-start' } },
        h('span', { style:{ flex:1, fontSize:'13.5px', lineHeight:'1.65' } }, x.text),
        h('button.btn.ghost.sm', { type:'button', title:'이 예시 지우기', 'aria-label':'이 예시 지우기', onclick: () => { AI.dropSample(area, x.id); list(); draw(); } }, '✕'))));
    };
    const put = () => { if(!ta.value.trim()) return toast('예시 글을 붙여넣어 주세요'); const r = AI.addSamples(area, ta.value); if(r.added) ta.value = ''; list(); draw(); said(r); };
    const file = async () => {
      const fs = await SGB.pickFile(window.SGB_IO.MATERIAL_ACCEPT, true); let raw = '';
      for(const f of fs){ try{ raw += '\n\n' + (await window.SGB_IO.readMaterial(f)).text; }catch(e){ toast(e.message || `${f.name}을 읽지 못했어요`); } }
      if(!raw.trim()) return;
      ta.value = (ta.value.trim() ? ta.value.trim() + '\n\n' : '') + raw.trim(); toast('파일의 글을 꺼냈어요. 필요 없는 부분과 이름을 지운 뒤 [넣기]를 눌러 주세요');
    };
    list();
    modal(`예시 글 · ${name}`, h('div',
      h('p', { style:{ marginTop:0, fontSize:'13.5px', color:'var(--slate)' } }, '글의 흐름, 말투, 구체적인 정도만 따라 하고 내용은 가져오지 않아요. 이 브라우저에만 저장하고, 글을 쓸 때 가까운 것만 AI에게 보내요. 명렬표에 없는 이름은 자동으로 가려지지 않으니 학생 이름은 지우고 넣어 주세요.'),
      ta, h('div.row', { style:{ gap:'8px', marginTop:'8px' } }, h('button.btn.primary.sm', { type:'button', onclick: put }, '넣기'), h('button.btn.sm', { type:'button', onclick: file }, '파일에서 꺼내기')),
      head, rows), [{ label:'닫기', primary: true }]);
    setTimeout(() => ta.focus(), 30);
  }
  draw();
  return h('div.f', { style:{ marginBottom:'26px' } }, line);
};

function hasText(area, s, subject){
  const b = S.d.drafts[area] || {};
  const dr = b[area === 'seteuk' ? `${s.sid}|${subject}` : s.sid];
  return !!(dr && dr.text && dr.text.trim());
}

/* ④ 학생 목록: 우리 반 명렬표 + (행특) ②에 넣은 다른 반 학생 + ④에 글이 남아 있는 학생. 교과 세특·동아리는 명렬표 없이 따로 넣은 학생만
   sid: 우리 반은 번호("4"), 다른 반은 "반-번호"("9-4") — 저장 열쇠와 같아요 */
function peopleFor(area, subject, bankArea){
  const d = S.d, home = d.settings.cls === undefined || d.settings.cls === null ? '' : d.settings.cls;
  const seteuk = area === 'seteuk', own = SGB.ownRoster(area);
  // 교과 세특은 반마다 몇 명만, 동아리는 여러 반·학년이 섞여 있어서 우리 반 명렬표를 넣지 않아요
  const wrote = x => String(x.text || x.notes || '').trim() || !seteuk && Object.values(x.fields || {}).some(v => Array.isArray(v) ? v.length : String(v || '').trim());
  const list = own ? [] : d.students.map(s => ({ sid: String(s.num), cls: home, num: s.num, name: s.name, home: true }));
  const has = new Set(list.map(s => s.sid));
  const put = p => { if(!has.has(p.sid)){ has.add(p.sid); list.push(Object.assign({ home: false }, p)); } };
  if(bankArea){
    (V.bankPeople ? V.bankPeople(area, subject, own) : []).forEach(put);
    for(const [k, x] of Object.entries(d.drafts[area] || {})){
      if(!x) continue;
      const [sid, sj] = seteuk ? k.split('|') : [k, ''];
      if(seteuk && sj !== subject) continue;
      if(x.who){ put({ sid, cls: x.who.cls, num: +x.who.num, name: x.who.name }); continue; }
      // 세특·동아리: 우리 반 학생이라도 ④에서 추가했거나 글이 있는 학생만
      if(own && /^[0-9]+$/.test(sid) && (x.keep || wrote(x))){
        const r = d.students.find(s => s.num === +sid);
        put({ sid, cls: home, num: +sid, name: r ? r.name : '', home: true });
      }
    }
  }
  return list.sort((a, b) => (a.cls === '' ? 0 : +a.cls) - (b.cls === '' ? 0 : +b.cls) || a.num - b.num);
}

/* 입력 칸 하나 */
function fieldEl(f, dr, save){
  const lab = h('div.lab', h('b', f.label), f.ask ? h('span.ask', f.ask) : null);
  const hint = f.hint ? h('div.hint', f.hint) : null;
  if(f.type === 'chips'){
    const cur = new Set(dr.fields[f.id] || []);
    return h('div.f', { style:{ marginBottom:'18px' } }, lab, h('div.chips', f.options.map(o => {
      const c = h('span.chip' + (cur.has(o) ? '.on' : ''), o);
      c.onclick = () => { cur.has(o) ? cur.delete(o) : cur.add(o); c.classList.toggle('on'); dr.fields[f.id] = Array.from(cur); save(); };
      return c;
    })), hint);
  }
  if(f.type === 'select'){
    const v = dr.fields[f.id] || f.options[0];
    return h('div.f', { style:{ marginBottom:'18px' } }, lab, h('div.seg', f.options.map(o => h('button' + (o === v ? '.on' : ''), { onclick: e => { dr.fields[f.id] = o; save(); Array.from(e.target.parentNode.children).forEach(b => b.classList.toggle('on', b === e.target)); } }, o))), hint);
  }
  if(f.type === 'officer') return officerEl(f, dr, save);
  if(f.id === 'hope') return h('div');  // 진로: 오른쪽 희망분야 칸에서 따로 입력
  const inp = f.type === 'area' ? h('textarea', { rows: 2, placeholder: f.ph ? '예) ' + f.ph : '' }) : h('input', { type:'text', placeholder: f.ph ? '예) ' + f.ph : '' });
  inp.value = dr.fields[f.id] || '';
  inp.addEventListener('input', () => { dr.fields[f.id] = inp.value; save(); });
  if(f.type === 'area'){ const grow = () => { inp.style.height = 'auto'; inp.style.height = Math.max(64, inp.scrollHeight + 2) + 'px'; }; inp.addEventListener('input', grow); setTimeout(grow, 0); }
  return h('label.f', lab, inp, hint);
}

/* 교과별 확인 칸 */
function subjectBox(subject, dr, save){
  const sj = window.SUBJECTS[subject];
  const box = h('div.subj-box',
    h('div.row', h('span.tag.sky', subject), h('b', { style:{ fontSize:'14px', color:'var(--ink)' } }, '교과별 확인 칸'),
      h('span.tag.gray', sj.group === 'arts' ? '체육·예술 교과' : '일반 교과')),
    h('p.focus', '이 과목에서 보이면 좋은 것: ' + sj.focus));
  if(sj.science && window.SCIENCE_GUIDE) box.appendChild(window.SCIENCE_GUIDE.tips(true));
  for(const it of sj.items){
    const k = subject + ':' + it.id;
    if(it.type === 'select'){
      const sel = h('select', h('option', { value:'' }, '고르지 않음'), it.options.map(o => h('option', { value:o }, o)));
      sel.value = dr.subj[k] || '';
      sel.addEventListener('change', () => { dr.subj[k] = sel.value; save(); });
      box.appendChild(h('label.f', { style:{ marginBottom:'12px' } }, h('div.lab', h('b', it.label)), sel));
      continue;
    }
    if(it.type === 'chips'){
      const cur = new Set(dr.subj[k] || []);
      const tip = new Map(it.tip || []);
      box.appendChild(h('div.f', { style:{ marginBottom:'12px' } }, h('div.lab', h('b', it.label), it.tip ? h('span', { style:{ fontWeight:400, color:'var(--steel)', fontSize:'12.5px', marginLeft:'6px' } }, '직접 본 것만 · 눌러서 고르기') : null), h('div.chips', it.options.map(o => {
        const c = h('span.chip' + (cur.has(o) ? '.on' : ''), { title: tip.get(o) || '' }, o);
        c.onclick = () => { cur.has(o) ? cur.delete(o) : cur.add(o); c.classList.toggle('on'); dr.subj[k] = Array.from(cur); save(); };
        return c;
      }))));
    }else{
      const ta = h('textarea', { rows: 2, placeholder: it.ph ? '예) ' + it.ph : '' });
      ta.value = dr.subj[k] || '';
      ta.addEventListener('input', () => { dr.subj[k] = ta.value; save(); });
      box.appendChild(h('label.f', { style:{ marginBottom:'12px' } }, h('div.lab', h('b', it.label)), ta));
    }
  }
  if(sj.group === 'arts') box.appendChild(h('div.hint', '체육·예술(음악·미술) 교과는 성취수준의 특성, 실기능력, 교과적성, 참여도 및 태도 등을 문장으로 입력해요 (기재요령 102쪽).'));
  return box;
}

/* 임원 문구 만들기 */
function officerText(list){
  return (list || []).filter(o => o.role).map(o => {
    if(o.term === '기간 직접 입력') return `${o.label ? o.label + ' ' : ''}${o.scope} ${o.role}(${o.start || '____.__.__.'}-${o.end || '____.__.__.'})`;
    const t = window.OFFICERS.terms[o.term] || {};
    const termWord = o.term.startsWith('1년') ? '' : o.term.replace(/\(.*\)/, '') + ' ';
    return `${termWord}${o.scope} ${o.role}(${t.start}-${t.end})`;
  }).join(', ');
}
function officerEl(f, dr, save){
  dr.officer = dr.officer || [];
  const wrap = h('div.f', { style:{ marginBottom:'18px' } });
  const draw = () => {
    clear(wrap).append(h('div.lab', h('b', f.label), h('span.ask', f.ask)));
    dr.officer.forEach((o, i) => {
      const role = h('select', { onchange: e => { o.role = e.target.value === '기타(직접 입력)' ? '' : e.target.value; o.custom = e.target.value === '기타(직접 입력)'; save(); draw(); } },
        window.OFFICERS.roles.map(r => h('option', { selected: (o.custom ? r === '기타(직접 입력)' : r === o.role) || undefined }, r)));
      wrap.appendChild(h('div.row', { style:{ marginBottom:'8px', flexWrap:'nowrap' } },
        h('select', { style:{ width:'auto' }, onchange: e => { o.term = e.target.value; save(); draw(); } }, Object.keys(window.OFFICERS.terms).concat(['기간 직접 입력']).map(t => h('option', { selected: t === o.term || undefined }, t))),
        h('select', { style:{ width:'auto' }, onchange: e => { o.scope = e.target.value; save(); draw(); } }, window.OFFICERS.scopes.map(t => h('option', { selected: t === o.scope || undefined }, t))),
        role,
        o.custom ? h('input', { type:'text', value: o.role, placeholder:'직책명', style:{ width:'120px' }, onchange: e => { o.role = e.target.value.trim(); save(); draw(); } }) : null,
        h('button.btn.ghost.sm', { onclick: () => { dr.officer.splice(i, 1); save(); draw(); } }, '✕')));
      if(o.term === '기간 직접 입력') wrap.appendChild(h('div.row', { style:{ marginBottom:'8px' } },
        h('input', { type:'text', value: o.label || '', placeholder:'학기 표기 (예: 2학기)', style:{ width:'150px' }, onchange: e => { o.label = e.target.value.trim(); save(); draw(); } }),
        h('input', { type:'text', value: o.start || '', placeholder:'시작 2026.09.01.', style:{ width:'150px' }, onchange: e => { o.start = e.target.value.trim(); save(); draw(); } }),
        h('span', '-'),
        h('input', { type:'text', value: o.end || '', placeholder:'끝 2026.12.31.', style:{ width:'150px' }, onchange: e => { o.end = e.target.value.trim(); save(); draw(); } })));
    });
    wrap.appendChild(h('button.btn.sm', { onclick: () => { dr.officer.push({ term: '1학기', scope: '학급', role: '회장' }); save(); draw(); } }, '+ 임원 추가'));
    const t = officerText(dr.officer);
    if(t) wrap.appendChild(h('div.callout', { style:{ marginTop:'10px', marginBottom:0 } }, h('span.ic', '→'), h('div', h('b', t), h('p', { style:{ fontSize:'12.5px', color:'var(--steel)' } }, '이 문구가 문장 맨 앞에 그대로 들어가요. 임원은 모두 3월 1일부터 입력, 임기 도중 그만두면 실제 종료일까지, 학기 중 새로 뽑힌 임원은 재선출일부터 (연수자료 26쪽).'))));
    wrap.appendChild(h('div.hint', f.hint));
  };
  draw();
  return wrap;
}

/* 진로 희망분야 (특기사항과 별도) */
function hopeBox(dr){
  const inp = h('input', { type:'text', value: dr.fields.hope || '', placeholder:'예) 생명과학분야(수의사)' });
  const out = h('div', { style:{ fontSize:'13.5px', marginTop:'8px' } });
  const show = () => { clear(out).append(h('span', { style:{ color:'var(--steel)' } }, 'NEIS 희망분야 칸: '), h('b', inp.value.trim() || '진로탐색 중임.')); };
  inp.addEventListener('input', () => { dr.fields.hope = inp.value; S.save(); show(); });
  show();
  return h('div.card', { style:{ marginTop:'14px', padding:'16px' } },
    h('b', { style:{ fontSize:'13.5px', color:'var(--ink)' } }, '진로희망분야 (특기사항과 별도 칸)'),
    h('p', { style:{ fontSize:'12.5px', color:'var(--steel)', margin:'4px 0 8px' } }, '"분야", "직업", "분야(직업)" 중 하나. 정하지 못했으면 비워 두세요. 상급학교에는 제공되지 않아요.'),
    inp, out, h('button.btn.sm', { style:{ marginTop:'8px' }, onclick: () => copyText(inp.value.trim() || '진로탐색 중임.') }, '희망분야 복사'));
}

V.officerText = officerText;
})();
