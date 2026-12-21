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
/* 압축 뒤에 덧붙은 바이트가 있어도(예전 한글 파일) 풀린 데까지는 씀 */
async function inflateLoose(bytes){
  const r = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const parts = []; let n = 0;
  try{ for(;;){ const { done, value } = await r.read(); if(done) break; parts.push(value); n += value.length; } }
  catch(e){ if(!n) throw e; }
  const out = new Uint8Array(n); let k = 0; for(const p of parts){ out.set(p, k); k += p.length; }
  return out;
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
  let buf;
  try{ buf = await file.arrayBuffer(); }
  catch(e){ throw new Error('파일을 열 수 없어요. 이 파일이 엑셀에서 열려 있으면 엑셀을 닫고 다시 올려 주세요.'); }
  const z = await unzip(buf);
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
/* 예전 한글(.hwp, HWP 5.0): OLE 복합 파일 안 BodyText/Section* 를 풀어 문단 글자(PARA_TEXT)만 꺼냄 */
function cfbOpen(buf){
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  if(dv.getUint32(0, true) !== 0xE011CFD0 || dv.getUint32(4, true) !== 0xE11AB1A1) return null;
  const ss = 1 << dv.getUint16(30, true), mss = 1 << dv.getUint16(32, true);
  const nFat = dv.getUint32(44, true), dir0 = dv.getUint32(48, true), cutoff = dv.getUint32(56, true);
  const mf0 = dv.getUint32(60, true), dif0 = dv.getUint32(68, true);
  const off = s => (s + 1) * ss;
  const fatSecs = [];
  for(let i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(76 + i * 4, true));
  for(let s = dif0, guard = 0; s < 0xFFFFFFFA && fatSecs.length < nFat && guard++ < 10000; ){
    for(let i = 0; i < ss / 4 - 1 && fatSecs.length < nFat; i++) fatSecs.push(dv.getUint32(off(s) + i * 4, true));
    s = dv.getUint32(off(s) + ss - 4, true);
  }
  const fat = [];
  for(const s of fatSecs) for(let i = 0; i < ss / 4; i++) fat.push(dv.getUint32(off(s) + i * 4, true));
  const chain = s => { const out = []; for(let g = 0; s < 0xFFFFFFFA && g < fat.length; g++){ out.push(s); s = fat[s]; } return out; };
  const readChain = (s, size) => { const c = chain(s), out = new Uint8Array(c.length * ss); c.forEach((x, i) => out.set(u8.subarray(off(x), off(x) + ss), i * ss)); return size == null ? out : out.subarray(0, size); };
  const dirB = readChain(dir0), ddv = new DataView(dirB.buffer, dirB.byteOffset, dirB.byteLength);
  const ents = [];
  for(let p = 0; p + 128 <= dirB.length; p += 128){
    const nl = ddv.getUint16(p + 64, true);
    let name = ''; for(let i = 0; i < Math.max(0, nl / 2 - 1); i++) name += String.fromCharCode(ddv.getUint16(p + i * 2, true));
    ents.push({ name, type: dirB[p + 66], left: ddv.getUint32(p + 68, true), right: ddv.getUint32(p + 72, true), child: ddv.getUint32(p + 76, true), start: ddv.getUint32(p + 116, true), size: ddv.getUint32(p + 120, true) });
  }
  const root = ents[0];
  const mini = root ? readChain(root.start, root.size) : new Uint8Array(0);
  const mfat = [];
  if(mf0 < 0xFFFFFFFA){ const b = readChain(mf0), v = new DataView(b.buffer, b.byteOffset, b.byteLength); for(let i = 0; i < b.length / 4; i++) mfat.push(v.getUint32(i * 4, true)); }
  const kids = e => { const out = [], walk = i => { if(i >= ents.length || i === 0xFFFFFFFF || !ents[i]) return; const x = ents[i]; walk(x.left); out.push(x); walk(x.right); }; walk(e.child); return out; };
  const data = e => {
    if(e.size < cutoff){
      const out = new Uint8Array(Math.ceil(e.size / mss) * mss); let k = 0;
      for(let s = e.start, g = 0; s < 0xFFFFFFFA && g < mfat.length + 1; g++){ out.set(mini.subarray(s * mss, s * mss + mss), k * mss); k++; s = mfat[s]; }
      return out.subarray(0, e.size);
    }
    return readChain(e.start, e.size);
  };
  return { root, kids, data, find: (parent, name) => kids(parent).find(x => x.name.toLowerCase() === name.toLowerCase()) };
}
async function hwpText(file){
  const cf = cfbOpen(await file.arrayBuffer());
  if(!cf || !cf.root) throw new Error(`${file.name}: 한글 파일을 열지 못했어요. PDF로 저장해 올려 주세요.`);
  const fh = cf.find(cf.root, 'FileHeader');
  const flags = fh ? new DataView(cf.data(fh).buffer, cf.data(fh).byteOffset).getUint32(36, true) : 1;
  if(flags & 2) throw new Error(`${file.name}: 암호가 걸린 한글 파일이에요. 암호를 풀고 올려 주세요.`);
  if(flags & 4) throw new Error(`${file.name}: 배포용 한글 문서는 읽지 못해요. PDF로 저장해 올려 주세요.`);
  const body = cf.find(cf.root, 'BodyText');
  if(!body) throw new Error(`${file.name}: 본문을 찾지 못했어요. PDF로 저장해 올려 주세요.`);
  const secs = cf.kids(body).filter(x => /^Section\d+$/i.test(x.name)).sort((a, b) => +a.name.slice(7) - +b.name.slice(7));
  const out = [];
  for(const sec of secs){
    let b = cf.data(sec);
    if(flags & 1) b = await inflateLoose(b);
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for(let p = 0; p + 4 <= b.length; ){
      const hd = v.getUint32(p, true); p += 4;
      const tag = hd & 0x3FF; let size = hd >>> 20;
      if(size === 0xFFF){ if(p + 4 > b.length) break; size = v.getUint32(p, true); p += 4; }
      if(tag === 67){   // HWPTAG_PARA_TEXT
        let t = '';
        for(let i = p, end = Math.min(p + size, b.length - 1); i < end; ){
          const c = v.getUint16(i, true);
          if(c >= 32){ t += String.fromCharCode(c); i += 2; continue; }
          if(c === 10 || c === 13){ t += '\n'; i += 2; continue; }
          if(c === 0 || (c >= 24 && c <= 31)){ if(c >= 30) t += ' '; i += 2; continue; }
          i += 16;   // 표·그림·각주 같은 조판 부호(8글자 크기)는 건너뜀
        }
        t = t.trim(); if(t) out.push(t);
      }
      p += size;
    }
  }
  return out.join('\n');
}
/* 웹 문서(.html) 수업 자료: 스크립트·스타일·그림 데이터는 빼고 화면 글자만 (숨겨진 슬라이드 포함) */
const BLOCK = new Set(['ADDRESS','ARTICLE','ASIDE','BLOCKQUOTE','BR','DD','DETAILS','DIV','DL','DT','FIGCAPTION','FIGURE','FOOTER','FORM','H1','H2','H3','H4','H5','H6','HEADER','HR','LI','MAIN','NAV','OL','P','PRE','SECTION','SUMMARY','TABLE','TBODY','TD','TFOOT','TH','THEAD','TR','UL','LABEL','BUTTON','OPTION','CAPTION']);
function htmlText(src){
  const doc = new DOMParser().parseFromString(String(src).replace(/data:[^"'\s)]{200,}/g, ''), 'text/html');
  doc.querySelectorAll('script,style,noscript,template,canvas,iframe,object,embed,audio,video,link,meta,defs,clipPath,mask,pattern,symbol').forEach(x => x.remove());   // 그림(svg) 안 글자는 남겨요
  const slides = Array.from(doc.querySelectorAll('section.slide, .slide, section')).filter((x, i, all) => !all.some(y => y !== x && y.contains(x)));
  const walk = (n, out) => {
    if(n.nodeType === 3){ out.push(n.nodeValue.replace(/\s+/g, ' ')); return; }
    if(n.nodeType !== 1) return;
    if(n.tagName === 'IMG'){ const alt = (n.getAttribute('alt') || '').trim(); if(alt) out.push(` [그림: ${alt}] `); return; }
    const blk = BLOCK.has(n.tagName) || /^(text|tspan|title)$/i.test(n.tagName) && !!n.closest('svg');
    if(blk) out.push('\n');
    for(const c of n.childNodes) walk(c, out);
    if(blk) out.push('\n');
    if(n.tagName === 'TD' || n.tagName === 'TH') out.push(' | ');
  };
  const tidy = t => t.split('\n').map(l => l.replace(/\s+/g, ' ').replace(/^\s*\|\s*|\s*\|\s*$/g, '').trim()).filter(Boolean).join('\n');
  const title = (doc.querySelector('title') || {}).textContent || '';
  let body;
  if(slides.length >= 2){
    body = slides.map((sl, i) => { const o = []; walk(sl, o); const t = tidy(o.join('')); return t ? `[${i + 1}쪽]\n${t}` : ''; }).filter(Boolean).join('\n\n');
  }else{ const o = []; walk(doc.body || doc.documentElement, o); body = tidy(o.join('')); }
  return (title.trim() ? `〔${title.trim()}〕\n` : '') + body;
}
/* html 자료를 실제로 띄워 보고(스크립트까지 실행) 화면에 만들어진 내용을 읽음.
   봉인된 창(sandbox, 다른 출처)에서 돌려서 이 사이트의 저장 내용·키에는 손대지 못해요. 안 되면 null. */
function htmlRendered(src, wait){
  return new Promise(resolve => {
    let done = false, fr = null, url = '';
    const finish = v => { if(done) return; done = true; removeEventListener('message', onMsg); try{ fr && fr.remove(); }catch(e){} if(url) URL.revokeObjectURL(url); resolve(v); };
    const tag = 'sgb-render-' + Math.random().toString(36).slice(2);
    const probe = `<script>addEventListener('load',function(){setTimeout(function(){try{var c=document.documentElement.cloneNode(true);c.querySelectorAll('script,style,link,noscript').forEach(function(x){x.remove()});c.querySelectorAll('[src^="data:"]').forEach(function(x){x.removeAttribute('src')});parent.postMessage({tag:'${tag}',html:'<!doctype html>'+c.outerHTML},'*')}catch(e){parent.postMessage({tag:'${tag}',html:null},'*')}},${wait || 2000})});<\/script>`;
    const html = /<\/body>/i.test(src) ? src.replace(/<\/body>(?![\s\S]*<\/body>)/i, probe + '</body>') : src + probe;
    const onMsg = e => { if(e.data && e.data.tag === tag) finish(typeof e.data.html === 'string' ? e.data.html : null); };
    addEventListener('message', onMsg);
    try{
      url = URL.createObjectURL(new Blob([html], { type:'text/html;charset=utf-8' }));
      fr = document.createElement('iframe');
      fr.setAttribute('sandbox', 'allow-scripts');   // allow-same-origin 없음 → 이 사이트 저장소에 접근 불가
      fr.setAttribute('aria-hidden', 'true'); fr.tabIndex = -1;
      fr.style.cssText = 'position:fixed;left:-4000px;top:0;width:1280px;height:720px;border:0;visibility:hidden';
      fr.src = url;
      document.body.appendChild(fr);
    }catch(e){ finish(null); }
    setTimeout(() => finish(null), 9000);
  });
}
/* 게임·시뮬레이터처럼 화면 글자가 적은 페이지: 프로그램(스크립트) 안에 적어 둔 우리말 문구(안내·문제·대사·피드백)를 꺼내요.
   어떤 게임인지 AI가 알 수 있게 하려는 것. 따옴표 안에 한글이 든 글만, 겹치는 것은 빼고. */
const STR_CAP = 6000;
function scriptStrings(js){
  const out = [], seen = new Set(); let n = 0;
  const re = /(["'`])((?:\\[\s\S]|(?!\1)[^\\]){4,400}?)\1/g;
  for(let m; (m = re.exec(String(js || ''))) && n < STR_CAP; ){
    if(!/[가-힣]{2,}/.test(m[2])) continue;
    const t = m[2].replace(/\\n/g, ' ').replace(/\\(.)/g, '$1').replace(/\$\{[^}]*\}/g, '○').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if(t.length < 4 || seen.has(t)) continue;
    // 프로그램 조각(따옴표 사이에 낀 코드·태그)은 버리고 사람이 읽는 우리말 문장만: 한글이 글자의 절반 가까이
    if(/[{}=;<>\\]|\bfunction\b|\bclass\b/.test(t) || (t.match(/[가-힣]/g) || []).length < t.replace(/\s/g, '').length * .45) continue;
    seen.add(t); out.push(t); n += t.length;
  }
  return out;
}
async function htmlMaterial(src){
  let text = htmlText(src);
  try{
    const r = await htmlRendered(src);
    if(r){ const t2 = htmlText(r); if(t2.replace(/\s/g, '').length > text.replace(/\s/g, '').length) text = t2; }
  }catch(e){}
  // 소개(검색용 설명)와 프로그램 속 문구 — 화면 글자만으로는 무슨 활동인지 알기 어려운 게임·시뮬레이터용
  try{
    const doc = new DOMParser().parseFromString(String(src), 'text/html');
    const desc = ((doc.querySelector('meta[name="description"]') || {}).content || '').trim();
    if(desc && !text.includes(desc)) text = text.replace(/^(〔[^\n]*〕\n)?/, (m) => m + `[소개] ${desc}\n`);
    const has = text.replace(/\s+/g, ' ');
    const strs = scriptStrings(Array.from(doc.querySelectorAll('script')).filter(x => !/json|importmap/i.test(x.type || '')).map(x => x.textContent).join('\n')).filter(t => !has.includes(t));
    if(strs.length >= 3) text += '\n\n[프로그램 안에 들어 있는 글 — 진행하면서 화면에 나오는 안내·문제·대사]\n' + strs.join('\n');
  }catch(e){}
  return text;
}
const MATERIAL_ACCEPT = '';   // 파일 고르기 창에 모든 파일이 보이게 (못 읽는 파일은 올릴 때 이유를 알려 줘요)
async function readMaterial(file){
  const n = file.name.toLowerCase(), ext = (n.match(/\.([a-z0-9]+)$/) || [])[1] || '';
  let text = '';
  if(ext === 'pdf') text = await pdfText(file);
  else if(['docx', 'pptx', 'hwpx'].includes(ext)) text = await officeText(file, ext);
  else if(ext === 'xlsx') text = (await readXlsx(file)).map(sh => `[${sh.name}]\n` + sh.rows.map(r => r.map(c => String(c == null ? '' : c).trim()).filter(Boolean).join(' | ')).filter(Boolean).join('\n')).join('\n\n');
  else if(['txt', 'md', 'csv'].includes(ext)) text = await file.text();
  else if(['html', 'htm', 'xhtml'].includes(ext)) text = await htmlMaterial(await file.text());
  else if(ext === 'hwp') text = await hwpText(file);
  else if(['ppt', 'doc', 'xls'].includes(ext)) throw new Error(`${file.name}: 예전 형식이에요. pptx·docx·xlsx나 PDF로 저장해 올려 주세요.`);
  else if(/^(png|jpe?g|gif|webp|heic|bmp)$/.test(ext)) throw new Error(`${file.name}: 사진은 아직 읽지 못해요. 글자가 있는 PDF·문서로 올리거나 내용을 적어 주세요.`);
  else throw new Error(`${file.name}: PDF, 한글(hwp·hwpx), 워드, 파워포인트, 엑셀, 웹 문서(html), 텍스트 파일만 읽을 수 있어요.`);
  text = String(text || '').replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if(text.length < 20) throw new Error(`${file.name}: 글자를 거의 찾지 못했어요. 스캔한 PDF(사진)이면 읽을 수 없어요.`);
  return { name: file.name, text };
}
/* (화면에는 버튼이 없어요 — data/archive.js의 [내 아카이브]를 다시 꺼내 담을 때 쓰는 도구)
   사이트 주소 → 자료 파일. 브라우저가 직접 그 주소를 읽어 와요 (서버를 거치지 않음).
   깃허브 페이지처럼 다른 사이트에서 읽기를 허용한 곳만 돼요. 막힌 곳은 저장(Ctrl+S)해서 html 파일로 올리도록 안내. */
async function urlFile(u){
  let url;
  try{ url = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); }catch(e){ throw new Error(`${u}: 주소를 확인해 주세요`); }
  // claude.ai 아티팩트 안에서는 다른 사이트에 접속하는 것 자체가 막혀 있어요
  if(window.SGB_AI && window.SGB_AI.inClaudeSite()) throw new Error('claude.ai 안에서는 다른 사이트를 읽을 수 없어요. 깃허브 사이트(moonclipse-t.github.io/godeok-record-writer)에서 열어 쓰거나, 그 페이지를 Ctrl+S로 저장한 html 파일을 올려 주세요.');
  const get = u => fetch(u, { credentials:'omit' });
  let res;
  try{ res = await get(url.href); }
  catch(e){
    // 폴더 주소 끝의 / 를 빼먹으면 깃허브 페이지가 다른 주소로 넘기면서 읽기가 막혀요 → / 를 붙여 한 번 더
    const slash = !/\/$|\.[a-z0-9]+$/i.test(url.pathname);
    try{ if(!slash) throw e; url.pathname += '/'; res = await get(url.href); }
    catch(e2){ throw new Error(`${url.host}: 이 주소는 여기서 바로 읽을 수 없어요 (주소가 틀렸거나 그 사이트가 막아 둠). 주소의 대문자·소문자까지 맞는지 확인하거나, 그 페이지를 Ctrl+S로 저장한 html 파일을 올려 주세요.`); }
  }
  if(!res.ok) throw new Error(`${url.href}: 페이지를 찾지 못했어요 (${res.status})`);
  const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || url.host);
  if(!/html/i.test(res.headers.get('content-type') || '')) return new File([await res.blob()], last);   // PDF·문서 파일 주소면 그 파일 그대로
  let src = await res.text();
  // 띄워 볼 때 그 사이트의 스크립트·자료를 제 주소에서 불러오도록
  const base = `<base href="${url.href.replace(/"/g, '&quot;')}">`;
  src = /<head[^>]*>/i.test(src) ? src.replace(/<head[^>]*>/i, m => m + base) : base + src;
  const title = ((src.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const quiet = async (u, cap) => { try{ const r = await get(u); return r.ok ? (await r.text()).slice(0, cap) : ''; }catch(e){ return ''; } };
  const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  let extra = '';
  // 같은 사이트의 따로 떨어진 스크립트 파일: 그 안의 문구도 읽을 수 있게 붙여 둠 (실행은 하지 않아요)
  const srcs = Array.from(new DOMParser().parseFromString(src, 'text/html').querySelectorAll('script[src]')).map(x => { try{ return new URL(x.getAttribute('src'), url.href); }catch(e){ return null; } }).filter(x => x && x.host === url.host).slice(0, 8);
  for(const js of await Promise.all(srcs.map(x => quiet(x.href, 600000)))) if(js) extra += `<script type="text/x-sgb-source">${js.replace(/<\/script/gi, '<\\/script')}</script>`;
  // 깃허브 페이지면 저장소에 적어 둔 설명과 README (무슨 자료·게임인지 가장 잘 적혀 있는 곳)
  const gh = url.host.match(/^([^.]+)\.github\.io$/i), repo = url.pathname.split('/').filter(Boolean)[0];
  if(gh && repo){
    let about = '';
    try{ about = String(JSON.parse(await quiet(`https://api.github.com/repos/${gh[1]}/${repo}`, 200000) || '{}').description || ''); }catch(e){}
    const readme = (await quiet(`https://raw.githubusercontent.com/${gh[1]}/${repo}/HEAD/README.md`, 4000)).replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim();
    if(about || readme) extra += `<section><p>[만든 사람이 적어 둔 소개]</p>${about ? `<p>${esc(about)}</p>` : ''}${readme.split(/\n+/).map(l => `<p>${esc(l)}</p>`).join('')}</section>`;
  }
  if(extra) src = /<\/body>/i.test(src) ? src.replace(/<\/body>(?![\s\S]*<\/body>)/i, extra + '</body>') : src + extra;
  return new File([src], (title || last).slice(0, 60) + '.html', { type:'text/html' });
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
const DATE_ALL = new RegExp(DATE_RE.source, 'g');
const flat = s => String(s || '').replace(/\s+/g, '');
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
/* 명사형 끝맺음(~함, ~임, ~가짐 …): 마지막 글자 받침이 ㅁ */
function endsM(t){
  const m = String(t).replace(/[\s.,'"’”)\]]+$/, '').slice(-1), c = m.charCodeAt(0) - 0xAC00;
  return c >= 0 && c <= 11171 && [10, 16].includes(c % 28);
}
/* 교사에게 하는 안내말 (학생부 문장이 아님) */
const isNote = t => /(주세요|하세요|시오|바랍니다|부탁드립니다|(확인|입력|수정|작성)\s*바람)[\s.!)]*$/.test(t) || /입력해\s*주세요|미참가자|미입력/.test(t) || /^[※*]/.test(t);
function isSentence(t){
  if(isNote(t)) return false;
  const core = oneLine(t.replace(DATE_ALL, ' ')).replace(/[\s/.,]+$/, '');
  if(core.length >= 20 && endsM(core)) return true;
  return core.length >= 60;
}
/* '학교폭력 예방교육\n2026.07.22./\n2026.12.21.' → {name, dates[], notes[]} */
function readLabel(raw){
  const dates = [], notes = [];
  // '(3학년은 2026.01.08.까지)' 같은 덧붙임은 활동 날짜가 아니라 안내
  const raw0 = String(raw).replace(/\([^()]*까지[^()]*\)/g, x => { notes.push(oneLine(x.slice(1, -1))); return ' '; });
  let t = raw0.replace(DATE_ALL, (x, y, m, d) => {
    if(+m >= 1 && +m <= 12 && +d >= 1 && +d <= 31){ const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`; if(!dates.includes(iso)) dates.push(iso); }
    return ' ';
  });
  t = t.replace(/\(([^()]*입력[^()]*)\)/g, (x, n) => { notes.push(oneLine(n)); return ' '; });
  t = t.replace(/\(\s*창체[^()]*\)/g, ' ').replace(/생기부\s*기재\s*(내용|문구|예시)?/g, ' ').replace(/^\s*20\d{2}(학년도)?\s+/, '');
  t = oneLine(t).replace(/^[\s/,.]+|[\s/,.]+$/g, '');
  return { name: t, dates: dates.sort(), notes };
}
/* 좁은 칸 때문에 줄이 나뉜 이름('고등\n학교\n입학\n안내')은 예시문에 적힌 띄어쓰기를 따라요 */
function respell(name, sentences){
  const re = new RegExp(Array.from(flat(name)).map(c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s*'));
  const cnt = {};
  for(const s of sentences){ const m = s.match(re); if(m) cnt[oneLine(m[0])] = (cnt[oneLine(m[0])] || 0) + 1; }
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : name;
}
const ID_RE = /^([1-3])(\d{2})(\d{2})$/;                     // 학번 21204 → 2학년 12반 4번
const personName = t => /^[가-힣]{2,}(\s*\([^)]*\))?$/.test(oneLine(t)) ? oneLine(t).replace(/\s*\(.*$/, '') : '';
const absentMark = t => /^\s*[xX×✕]/.test(String(t || ''));
/* 한 줄에서 '학번 이름 (참여여부)' 짝 모두 꺼내기 */
function idPeople(cells){
  const out = [];
  cells.forEach((c, i) => { const m = c.match(ID_RE), nm = m && personName(cells[i + 1] || ''); if(nm && !absentMark(cells[i + 2])) out.push({ g: +m[1], c: +m[2], n: +m[3], name: nm }); });
  return out;
}
/* '○○ 명단' 탭: 학번-이름 표와, 반 × (학년 · 회장/부회장) 표 */
function readRosterSheet(sh){
  const people = []; let clsCol = -1, gradeAt = {}, roleAt = {};
  for(const r of sh.rows){
    const cells = r.map(oneLine), f = cells.map(flat);
    const bi = f.indexOf('반');
    if(bi >= 0 && bi !== clsCol){ clsCol = bi; gradeAt = {}; roleAt = {}; }
    if(clsCol >= 0){
      let head = false;
      f.forEach((c, i) => { if(i <= clsCol) return; const g = c.match(/^([1-3])학년$/); if(g){ gradeAt[i] = +g[1]; head = true; } if(/^부?회장$/.test(c)){ roleAt[i] = c; head = true; } });
      if(!head && /^\d{1,2}$/.test(f[clsCol] || '')) for(const k of Object.keys(roleAt)){
        const nm = personName(cells[k] || '');
        if(nm && gradeAt[k] && !absentMark(cells[+k + 1])) people.push({ g: gradeAt[k], c: +f[clsCol], name: nm, role: roleAt[k] });
      }
    }
    people.push(...idPeople(cells));
  }
  const t = sh.name.match(/([12])\s*학기/);
  return { sheet: sh.name, term: t ? +t[1] : 0, key: flat(sh.name).replace(/[·.]/g, ''), people };
}
/* 예시문 탭: 왼쪽 칸(활동명 + 날짜 여러 개, 병합) — 오른쪽 칸(예시문 한 줄씩).
   답사·특강처럼 '제목(날짜) / 예시문 / 참가자 명단'이 위아래로 놓인 탭도 읽어요 */
function readSentenceSheet(sh){
  const blocks = []; let cur = null, section = '', roster = false;
  const top = oneLine((sh.rows.find(r => r.some(Boolean)) || []).find(Boolean) || '');
  const gm = (sh.name + ' ' + top).match(/([1-3])\s*학년(?!도)/);
  const grade = gm && !/공통/.test(sh.name) ? +gm[1] : 0;
  let people = 0;
  const isSection = t => /^[가-하]\s*\.\s/.test(t) || /^[1-3]\s*학년$/.test(t) || /활동별\s*입력\s*내용/.test(t);
  const open = raw => { cur = Object.assign({ raw, sheet: sh.name, grade, section, sentences: [], only: null }, readLabel(raw)); blocks.push(cur); roster = false; };
  for(const r of sh.rows){
    const cells = r.map(x => String(x || '').trim()), uniq = [];
    cells.forEach(c => { if(c && !uniq.includes(c)) uniq.push(c); });
    if(!uniq.length) continue;
    if(uniq.length === 1 && /명단/.test(uniq[0]) && !isSentence(uniq[0])){ if(cur){ cur.only = cur.only || []; const m = uniq[0].match(/총\s*(\d+)\s*명/); if(m) cur.total = +m[1]; } roster = true; continue; }
    const ids = idPeople(cells.map(oneLine));
    if(roster || ids.length){ if(cur && ids.length) cur.only = (cur.only || []).concat(ids); continue; }
    const sec = uniq.find(isSection); if(sec) section = oneLine(sec);
    // 학생마다 다른 문장이 적힌 줄(학년·반·번호·이름 옆 문장)은 활동 예시문이 아니에요
    if(uniq.some(isSentence) && uniq.some(c => /^[가-힣]{2,4}$/.test(c)) && cells.filter(c => /^\d{1,2}$/.test(c)).length >= 2){ people++; continue; }
    const rest = uniq.filter(c => !isSection(c));
    const body = rest.filter(c => isSentence(c) || isNote(c));
    const labels = (body.length ? rest.slice(0, rest.indexOf(body[0])) : rest).filter(c => !body.includes(c));
    const label = labels.slice().reverse().find(c => DATE_RE.test(c)) || (body.length ? labels[labels.length - 1] : uniq.length === 1 && /생기부\s*기재|\(\s*창체/.test(uniq[0]) ? uniq[0] : '');
    if(label && (!cur || cur.raw !== label)) open(label);
    if(!cur) continue;
    for(const c of body){ const t = oneLine(c); if(isNote(c)){ if(!cur.notes.includes(t)) cur.notes.push(t); } else if(!cur.sentences.includes(t)) cur.sentences.push(t); }
  }
  const out = blocks.filter(b => b.sentences.length && b.name); out.people = people; return out;
}
function blockArea(b, file){
  if(/진로/.test(b.sheet) || (!/자율|자치/.test(b.sheet) && /진로/.test(b.name))) return '진로';
  const sec = flat(b.section).replace(/자율·?자치/g, '');
  if(/자치/.test(sec) || /자치회|임원|회장|리더십/.test(flat(b.name))) return '자치';
  if(/자율/.test(b.sheet + sec) || /창체\s*자율/.test(b.raw)) return '자율';
  return guessArea(file + ' ' + b.sheet + ' ' + b.name);
}
/* 반환 블록: {name, area, grade(0=전 학년), dates[], term(날짜 없을 때 학기), sentences[], notes[], only(null=전원 | [{g,c,n?,name}]), role, sheet} */
async function readSentenceFile(file){
  const sheets = await readXlsx(file), rosters = [], raw = [], personal = [];
  for(const sh of sheets) if(/명단/.test(sh.name)) rosters.push(readRosterSheet(sh)); else{ const bs = readSentenceSheet(sh); raw.push(...bs); if(bs.people) personal.push(sh.name); }
  const blocks = [];
  for(const b of raw){
    // 제목에 날짜가 없으면, 모든 예시문에 똑같이 적힌 날짜를 활동 날짜로 ('독서 골든벨(2026.09.11.)에서 …')
    if(!b.dates.length){ const ds = b.sentences.map(t => readLabel(t).dates); if(ds.length > 1 && ds.every(x => x.length === 1 && x[0] === ds[0][0])) b.dates = ds[0].slice(); }
    b.name = respell(b.name, b.sentences); b.area = blockArea(b, file.name);
    const tOf = s => +((s.match(/^([12])\s*학기/) || [])[1] || 0);
    const terms = Array.from(new Set(b.sentences.map(tOf))).sort();
    const nameTerm = +((b.name.match(/([12])\s*학기/) || [])[1] || 0);
    // '1학기 …' 문장과 '2학기 …' 문장이 한 칸에 섞여 있으면 학기별로 나눠요
    if(!nameTerm && terms.length === 2 && terms[0] === 1 && terms[1] === 2 && (b.dates.length === 2 || !b.dates.length))
      terms.forEach((t, i) => blocks.push(Object.assign({}, b, { name: `${t}학기 ${b.name}`, term: t, dates: b.dates.length ? [b.dates[i]] : [], sentences: b.sentences.filter(s => tOf(s) === t) })));
    else blocks.push(Object.assign(b, { term: nameTerm || (terms.length === 1 ? terms[0] : 0) }));
  }
  // 임원·참가자만 해당하는 활동에 명단 탭 잇기
  const used = new Set();
  for(const b of blocks){
    const nm = flat(b.name).replace(/\([12]학기\)/g, '').replace(/^[12]학기/, '');
    const rm = nm.match(/^학급(부?회장)$/);
    if(rm){
      b.role = rm[1]; b.only = b.only || [];
      const r = rosters.find(x => /정부회장/.test(x.key) && x.term === b.term);
      if(r){ b.only = r.people.filter(p => p.role === b.role); used.add(r.sheet); }
    }else if(!b.dates.length || b.notes.some(n => /해당\s*학생/.test(n)) || /참[여가]자/.test(nm)){
      const r = rosters.find(x => x.key.includes(nm) && (!x.term || !b.term || x.term === b.term));
      if(r){ b.only = r.people.slice(); used.add(r.sheet); }
      else if(b.notes.some(n => /해당\s*학생/.test(n)) || /참[여가]자/.test(nm)) b.only = b.only || [];
    }
    if(b.only){
      const no = [];
      for(const n of b.notes) if(/미참가|미입력/.test(n)) for(const m of n.matchAll(/([가-힣]{2,})\s*\((\d)\s*-\s*(\d{1,2})\)/g)) no.push(m);
      b.only = b.only.filter((p, i, all) => !no.some(m => m[1] === p.name && +m[2] === p.g && +m[3] === p.c)
        && all.findIndex(q => q.g === p.g && q.c === p.c && q.name === p.name) === i)
        .map(p => p.n ? { g: p.g, c: p.c, n: p.n, name: p.name } : { g: p.g, c: p.c, name: p.name });
    }
  }
  return { title: file.name, blocks, personal, rosters: rosters.map(r => ({ sheet: r.sheet, used: used.has(r.sheet) })) };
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
  // 활동 이름끼리 비교하고, 예시문 안에 운영계획의 활동 이름이 들어 있는지도 봐요 ('학급 임원 선출' = '1학기 학급 정·부회장 선출 및 …')
  const inside = nm => { const k = normName(nm), t = normName((block.sentences || []).join(' ')); if(k.length < 6) return 0; let hit = 0; for(let i = 0; i < k.length - 1; i++) if(t.includes(k.slice(i, i + 2))) hit++; return hit / (k.length - 1); };
  for(const a of acts){
    if(a.noDate || a.date !== block.date) continue;
    const nm = similar(a.name, block.name), s = nm >= 0.45 ? nm : inside(a.name) >= 0.95 ? 0.45 : 0;
    if(s > score){ score = s; best = a; }
  }
  if(best) return best;
  // 파일과 운영계획의 날짜가 하루 이틀 다르게 적힌 경우: 이름이 같으면 같은 활동으로 봐요
  const day = x => Date.parse(x + 'T00:00:00Z') / 864e5;
  return acts.filter(a => !a.noDate && !a.custom && Math.abs(day(a.date) - day(block.date)) <= 2 && similar(a.name, block.name) === 1)[0] || null;
}
function guessArea(text){ if(/진로/.test(text)) return '진로'; if(/자치/.test(text)) return '자치'; return '자율'; }

window.SGB_IO = { DATE_RE, readXlsx, readMaterial, urlFile, MATERIAL_ACCEPT, readRoster, rosterFromText, rosterFromLines, readAttendance, recKey, readSentenceFile, matchActivity, similar, guessArea, uid };
})();
