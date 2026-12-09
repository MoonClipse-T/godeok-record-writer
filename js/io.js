/* 파일 읽기 — XLSX(라이브러리 없이), 명렬표(PDF·엑셀·붙여넣기), 출결, 활동 예시문 */
(function(){
'use strict';
const { normDate, parsePeriods, uid } = SGB;

/* ───────── ZIP + XLSX ───────── */
async function inflateRaw(bytes){
  if(typeof DecompressionStream === 'undefined') throw new Error('이 브라우저는 압축 해제를 지원하지 않아요. 최신 크롬·엣지에서 열어 주세요.');
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function unzip(buf){
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  let eocd = -1;
  for(let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--){ if(dv.getUint32(i, true) === 0x06054b50){ eocd = i; break; } }
  if(eocd < 0) throw new Error('엑셀(xlsx) 파일이 아니에요. 오래된 .xls 파일이면 엑셀에서 "다른 이름으로 저장 → xlsx"로 바꿔 주세요.');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = {};
  const dec = new TextDecoder();
  for(let i = 0; i < n; i++){
    if(dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = { method, csize, off };
    p += 46 + nl + el + cl;
  }
  return {
    names: Object.keys(files),
    async text(name){
      const f = files[name]; if(!f) return null;
      const lnl = dv.getUint16(f.off + 26, true), lel = dv.getUint16(f.off + 28, true);
      const start = f.off + 30 + lnl + lel;
      const data = u8.subarray(start, start + f.csize);
      const out = f.method === 0 ? data : await inflateRaw(data);
      return dec.decode(out);
    }
  };
}
function xml(s){ return new DOMParser().parseFromString(s, 'application/xml'); }
function tags(node, name){ return Array.from(node.getElementsByTagNameNS('*', name)); }
function colIdx(ref){ const m = ref.match(/^([A-Z]+)(\d+)$/); let c = 0; for(const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64; return [c - 1, +m[2] - 1]; }
function siText(si){ // 후리가나(rPh) 제외
  return tags(si, 't').filter(t => !(t.parentNode && t.parentNode.localName === 'rPh')).map(t => t.textContent).join('');
}
/* 반환: [{name, rows: string[][]}] — 병합 셀은 왼쪽 위 값으로 채움 */
async function readXlsx(file){
  const z = await unzip(await file.arrayBuffer());
  const sst = [];
  const ss = await z.text('xl/sharedStrings.xml');
  if(ss) for(const si of tags(xml(ss), 'si')) sst.push(siText(si));
  const wb = xml(await z.text('xl/workbook.xml') || '<w/>');
  const rels = xml(await z.text('xl/_rels/workbook.xml.rels') || '<r/>');
  const relMap = {};
  for(const r of tags(rels, 'Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
  let sheets = tags(wb, 'sheet').map(s => {
    const rid = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    let t = relMap[rid] || ''; t = t.replace(/^\//, ''); if(!t.startsWith('xl/')) t = 'xl/' + t;
    return { name: s.getAttribute('name'), path: t };
  });
  if(!sheets.length) sheets = z.names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).map((p, i) => ({ name: 'Sheet' + (i + 1), path: p }));
  const out = [];
  for(const sh of sheets){
    const s = await z.text(sh.path); if(!s) continue;
    const doc = xml(s); const rows = [];
    for(const c of tags(doc, 'c')){
      const ref = c.getAttribute('r'); if(!ref) continue;
      const [ci, ri] = colIdx(ref), t = c.getAttribute('t');
      const v = tags(c, 'v')[0];
      let val = '';
      if(t === 's') val = v ? (sst[+v.textContent] || '') : '';
      else if(t === 'inlineStr') val = tags(c, 't').map(x => x.textContent).join('');
      else if(v) val = v.textContent;
      (rows[ri] = rows[ri] || [])[ci] = String(val).trim();
    }
    for(const mc of tags(doc, 'mergeCell')){
      const [a, b] = mc.getAttribute('ref').split(':'); if(!b) continue;
      const [c1, r1] = colIdx(a), [c2, r2] = colIdx(b);
      const v = (rows[r1] || [])[c1] || '';
      for(let r = r1; r <= r2; r++) for(let c = c1; c <= c2; c++){ if(r === r1 && c === c1) continue; (rows[r] = rows[r] || [])[c] = v; }
    }
    const norm = []; for(let i = 0; i < rows.length; i++){ const r = rows[i] || []; const a = []; for(let j = 0; j < r.length; j++) a[j] = r[j] || ''; norm.push(a); }
    out.push({ name: sh.name, rows: norm });
  }
  return out;
}

/* ───────── 명렬표 ───────── */
const LABELS = new Set(['성명','이름','번호','비고','학년','반','학년도','학생명렬표','명렬표','성별','남','여']);
const isName = t => /^[가-힣]{2,5}$/.test(t) && !LABELS.has(t) && !/(학교|학년|학기|명렬|반$)/.test(t);
const isNum = t => /^\d{1,2}$/.test(t);
/* lines: string[][] (한 줄의 칸들) → [{num, name}] */
function rosterFromLines(lines){
  const res = new Map();
  const put = (num, name) => { num = +num; if(num > 0 && num < 100 && name && !res.has(num)) res.set(num, name); };
  // 1) 세로표: 머리줄에 번호·성명
  for(let i = 0; i < lines.length; i++){
    const L = lines[i].map(x => String(x||'').trim());
    const ni = L.findIndex(x => x === '번호'), si = L.findIndex(x => x === '성명' || x === '이름');
    if(ni >= 0 && si >= 0 && lines.length - i > 2){
      let got = 0;
      for(let j = i + 1; j < lines.length; j++){
        const r = lines[j]; const num = String(r[ni]||'').trim(), name = String(r[si]||'').trim().replace(/\s+/g, '');
        if(isNum(num) && (isName(name) || /^[A-Za-z][A-Za-z ]{1,30}$/.test(name))){ put(num, name); got++; }
      }
      if(got) return sortRoster(res);
    }
  }
  // 2) 가로표: 이름 줄 + 번호 줄 (NEIS 명렬표)
  const nameRows = [], numRows = [];
  lines.forEach((L, i) => {
    const toks = L.map(x => String(x||'').trim()).filter(Boolean);
    const names = toks.filter(isName), nums = toks.filter(isNum);
    if((toks.includes('성명') || toks.includes('이름')) && names.length) nameRows.push({ i, names });
    else if(names.length >= 3 && names.length >= toks.length * 0.6) nameRows.push({ i, names });
    if(nums.length >= 1 && (toks.includes('번호') || (nums.length >= 3 && nums.length >= toks.length * 0.8))){
      const asc = nums.every((n, k) => k === 0 || +n > +nums[k-1]);
      if(asc) numRows.push({ i, nums });
    }
  });
  for(const nr of nameRows){
    let best = null;
    for(const r of numRows) if(r.nums.length === nr.names.length && (!best || Math.abs(r.i - nr.i) < Math.abs(best.i - nr.i))) best = r;
    if(best) nr.names.forEach((nm, k) => put(best.nums[k], nm));
  }
  if(res.size) return sortRoster(res);
  // 3) 줄마다 "번호 이름"
  for(const L of lines){
    const toks = L.join(' ').split(/[\s,\t]+/).filter(Boolean);
    for(let k = 0; k < toks.length - 1; k++){
      if(isNum(toks[k]) && isName(toks[k+1])){ put(toks[k], toks[k+1]); k++; }
      else if(isName(toks[k]) && isNum(toks[k+1]) && !isNum(toks[k-1]||'')){ /* 이름 번호 순 */ put(toks[k+1], toks[k]); k++; }
    }
  }
  return sortRoster(res);
}
function sortRoster(map){ return Array.from(map, ([num, name]) => ({ num, name })).sort((a, b) => a.num - b.num); }

async function rosterFromPdf(file){
  let lib = null, base = '';
  // 1) 함께 들어 있는 파일(로컬) → 2) jsDelivr CDN (claude.ai 버전)
  for(const b of [new URL('vendor/pdfjs/', location.href).href, 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/']){
    try{ lib = await import(b + 'pdf.min.mjs'); base = b; break; }catch(e){ lib = null; }
  }
  if(!lib) throw new Error('PDF 읽기 도구를 불러오지 못했어요. 명렬표 내용을 복사해 아래 "직접 붙여넣기" 칸에 넣어 주세요.');
  lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  for(let p = 1; p <= pdf.numPages; p++){
    const tc = await (await pdf.getPage(p)).getTextContent();
    pages.push(tc.items.filter(it => it.str && it.str.trim()).map(it => ({ s: it.str, x: it.transform[4], y: it.transform[5] })));
  }
  // 쪽마다 가로로 놓인 표(y로 줄 묶기)와 세로로 돌아간 표(x로 줄 묶기)를 모두 시도해 더 많이 읽힌 쪽을 씀
  const all = new Map();
  for(const items of pages){
    let best = [];
    for(const axis of ['y', 'x']){
      const other = axis === 'y' ? 'x' : 'y';
      const groups = [];
      for(const it of items.slice().sort((a, b) => b[axis] - a[axis])){
        const g = groups.find(g => Math.abs(g.k - it[axis]) < 3);
        if(g) g.items.push(it); else groups.push({ k: it[axis], items: [it] });
      }
      const lines = groups.map(g => g.items.sort((a, b) => a[other] - b[other]).flatMap(it => it.s.split(/\s+/)).filter(Boolean));
      const r = rosterFromLines(lines);
      if(r.length > best.length) best = r;
    }
    for(const s of best) if(!all.has(s.num)) all.set(s.num, s.name);
  }
  return sortRoster(all);
}
/* ───────── 수업·활동 자료 → 글자 (AI가 읽고 쓰도록) ───────── */
async function loadPdfLib(){
  for(const b of [new URL('vendor/pdfjs/', location.href).href, 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/']){
    try{ const lib = await import(b + 'pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = b + 'pdf.worker.min.mjs'; return lib; }catch(e){}
  }
  throw new Error('PDF 읽기 도구를 불러오지 못했어요. 내용을 복사해 직접 붙여넣어 주세요.');
}
async function pdfText(file){
  const lib = await loadPdfLib();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const out = [];
  for(let p = 1; p <= Math.min(pdf.numPages, 60); p++){
    const tc = await (await pdf.getPage(p)).getTextContent();
    let line = '', lastY = null;
    const lines = [];
    for(const it of tc.items){
      if(!it.str) continue;
      const y = Math.round(it.transform[5]);
      if(lastY !== null && Math.abs(y - lastY) > 3){ lines.push(line); line = ''; }
      line += it.str; lastY = y;
    }
    if(line) lines.push(line);
    out.push(lines.join('\n'));
  }
  return out.join('\n\n');
}
/* 오피스·한글(hwpx) 문서: 압축 안의 XML에서 글자만 */
function xmlText(s, paraTags){
  const doc = xml(s), out = [];
  const paras = paraTags.flatMap(t => tags(doc, t));
  if(!paras.length) return doc.documentElement ? doc.documentElement.textContent : '';
  const own = t => { let n = t.parentNode; while(n && n.localName !== 'p') n = n.parentNode; return n; };
  for(const p of paras){
    // 표 칸 안의 문단은 따로 한 줄씩 (바깥 문단에 섞이지 않게)
    const t = tags(p, 't').filter(x => own(x) === p).map(x => x.textContent).join('').trim();
    if(t) out.push(t);
  }
  return out.join('\n');
}
const byNum = (a, b) => (+(a.match(/(\d+)\D*$/) || [0, 0])[1]) - (+(b.match(/(\d+)\D*$/) || [0, 0])[1]);
async function officeText(file, kind){
  let z;
  try{ z = await unzip(await file.arrayBuffer()); }catch(e){ throw new Error(`${file.name}: 파일을 열지 못했어요.`); }
  if(kind === 'docx') return xmlText(await z.text('word/document.xml') || '', ['p']);
  if(kind === 'pptx'){
    const slides = z.names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(byNum);
    const out = [];
    for(const [i, n] of slides.entries()){ const t = xmlText(await z.text(n), ['p']); if(t.trim()) out.push(`[${i + 1}쪽]\n${t}`); }
    return out.join('\n\n');
  }
  if(kind === 'hwpx'){
    const secs = z.names.filter(n => /^Contents\/section\d+\.xml$/i.test(n)).sort(byNum);
    const out = [];
    for(const n of secs) out.push(xmlText(await z.text(n), ['p']));
    return out.join('\n\n');
  }
  return '';
}
const MATERIAL_ACCEPT = '.pdf,.docx,.pptx,.hwpx,.xlsx,.txt,.md,.csv';
async function readMaterial(file){
  const n = file.name.toLowerCase(), ext = (n.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  let text = '';
  if(ext === 'pdf') text = await pdfText(file);
  else if(['docx', 'pptx', 'hwpx'].includes(ext)) text = await officeText(file, ext);
  else if(ext === 'xlsx') text = (await readXlsx(file)).map(sh => `[${sh.name}]\n` + sh.rows.map(r => r.map(c => String(c == null ? '' : c).trim()).filter(Boolean).join(' | ')).filter(Boolean).join('\n')).join('\n\n');
  else if(['txt', 'md', 'csv'].includes(ext)) text = await file.text();
  else if(ext === 'hwp') throw new Error(`${file.name}: 예전 한글(.hwp)은 읽지 못해요. 한글에서 [다른 이름으로 저장 → HWPX 또는 PDF]로 바꿔 올려 주세요.`);
  else if(['ppt', 'doc', 'xls'].includes(ext)) throw new Error(`${file.name}: 예전 형식이에요. pptx·docx·xlsx나 PDF로 저장해 올려 주세요.`);
  else if(/^(png|jpe?g|gif|webp|heic|bmp)$/.test(ext)) throw new Error(`${file.name}: 사진은 아직 읽지 못해요. 글자가 있는 PDF·문서로 올리거나 내용을 적어 주세요.`);
  else throw new Error(`${file.name}: PDF, 한글(hwpx), 워드, 파워포인트, 엑셀, 텍스트 파일만 읽을 수 있어요.`);
  text = String(text || '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if(text.length < 20) throw new Error(`${file.name}: 글자를 거의 찾지 못했어요. 스캔한 PDF(사진)이면 읽을 수 없어요.`);
  return { name: file.name, text };
}
/* 파일 하나 → 명렬표 */
async function readRoster(file){
  const n = file.name.toLowerCase();
  if(n.endsWith('.pdf')) return rosterFromPdf(file);
  if(n.endsWith('.xlsx')){
    const sheets = await readXlsx(file);
    for(const sh of sheets){ const r = rosterFromLines(sh.rows); if(r.length) return r; }
    return [];
  }
  if(n.endsWith('.csv') || n.endsWith('.txt')){
    const t = await file.text();
    return rosterFromLines(t.split(/\r?\n/).map(l => l.split(/[,\t]/)));
  }
  throw new Error('PDF, XLSX, CSV 파일만 읽을 수 있어요.');
}
function rosterFromText(t){ return rosterFromLines(String(t||'').split(/\r?\n/).map(l => l.split(/\t|,|\s{2,}/))); }

/* ───────── 출결 (NEIS 월별 출결 현황) ───────── */
function findHeader(rows, need){
  for(let i = 0; i < Math.min(rows.length, 15); i++){
    const r = (rows[i]||[]).map(x => String(x||'').replace(/\s/g, ''));
    if(need.every(n => r.some(c => c === n || c.includes(n)))) return i;
  }
  return -1;
}
async function readAttendance(file){
  const sheets = await readXlsx(file);
  const out = { records: [], skipped: 0, sheet: null };
  for(const sh of sheets){
    const rows = sh.rows;
    const hi = findHeader(rows, ['일자', '출결구분']);
    if(hi < 0) continue;
    const H = rows[hi].map(x => String(x||'').replace(/\s/g, ''));
    const col = k => H.findIndex(c => c === k || c.includes(k));
    const C = { date: col('일자'), num: col('번호'), name: col('성명'), type: col('출결구분'), per: col('결시교시'), why: col('사유') };
    let prev = null;
    for(let i = hi + 1; i < rows.length; i++){
      const r = rows[i] || [];
      const g = k => C[k] >= 0 ? String(r[C[k]] || '').trim() : '';
      if(!r.some(x => String(x||'').trim())) continue;
      let date = normDate(g('date')), num = g('num'), name = g('name');
      const type = g('type'), per = g('per');
      if(!type && !per){ out.skipped++; continue; }
      // 병합 셀이 풀려 비어 있는 경우 바로 윗줄 학생으로 이어 받음
      if(!date && prev) date = prev.date;
      if(!num && !name && prev){ num = String(prev.num); name = prev.name; }
      if(!date){ out.skipped++; continue; }
      const rec = { date, num: +num || 0, name, type, periods: parsePeriods(per), reason: g('why'), src: file.name };
      out.records.push(rec); prev = rec;
    }
    out.sheet = sh.name;
    break;
  }
  if(!out.sheet) throw new Error('출결 표의 머리줄(일자 · 번호 · 성명 · 출결구분 · 결시교시)을 찾지 못했어요. NEIS [월별 출결 현황]을 엑셀로 저장한 파일인지 확인해 주세요.');
  return out;
}
function recKey(r){ return [r.date, r.num, r.name, r.type, r.periods.join(',')].join('|'); }

/* ───────── 활동 예시문 파일 (부서별 자율·진로 특기사항 예시) ───────── */
const DATE_RE = /\(?\s*(20\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?\s*\)?/;
async function readSentenceFile(file){
  const sheets = await readXlsx(file);
  const blocks = []; let title = '';
  for(const sh of sheets){
    let cur = null;
    sh.rows.forEach((r, ri) => {
      const cells = r.map(x => String(x||'').trim());
      const filled = cells.filter(Boolean);
      if(!filled.length) return;
      if(ri === 0 && filled.length === 1 && !DATE_RE.test(filled[0])){ title = title || filled[0]; return; }
      const head = cells.find(c => DATE_RE.test(c) && c.length < 80);
      if(head){
        const m = head.match(DATE_RE);
        const date = `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
        const name = head.replace(DATE_RE, '').replace(/\s+/g, ' ').trim();
        if(!cur || cur.head !== head){ cur = { head, name, date, sentences: [] }; blocks.push(cur); }
      }
      const sent = cells.filter(c => c !== head && c.length >= 15 && !DATE_RE.test(c.slice(0, 14)));
      if(cur) for(const s of sent) if(!cur.sentences.includes(s)) cur.sentences.push(s);
    });
  }
  return { title, blocks: blocks.filter(b => b.sentences.length) };
}

/* 활동명 유사도 (글자 2개씩 비교) */
function normName(s){ return String(s||'').replace(/[\s·.,/()\-_및]/g, '').replace(/예방교육|교육/g, m => m); }
function similar(a, b){
  a = normName(a); b = normName(b);
  if(!a || !b) return 0; if(a === b) return 1;
  if(a.includes(b) || b.includes(a)) return 0.9;
  const bg = s => { const o = []; for(let i = 0; i < s.length - 1; i++) o.push(s.slice(i, i + 2)); return o; };
  const A = bg(a), B = bg(b); let hit = 0; const used = new Set();
  for(const x of A){ const k = B.findIndex((y, j) => y === x && !used.has(j)); if(k >= 0){ used.add(k); hit++; } }
  return (2 * hit) / (A.length + B.length || 1);
}
/* 예시문 블록을 기존 활동(운영계획)에 맞추기 */
function matchActivity(acts, block){
  let best = null, score = 0;
  for(const a of acts){
    if(a.date !== block.date) continue;
    const s = similar(a.name, block.name);
    if(s > score){ score = s; best = a; }
  }
  return score >= 0.45 ? best : null;
}
function guessArea(text){ if(/진로/.test(text)) return '진로'; if(/자치/.test(text)) return '자치'; return '자율'; }

window.SGB_IO = { readXlsx, readMaterial, MATERIAL_ACCEPT, readRoster, rosterFromText, rosterFromLines, readAttendance, recKey, readSentenceFile, matchActivity, similar, guessArea, uid };
})();
