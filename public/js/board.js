// The Lavender whiteboard. Works with a stylus, a finger or a mouse.
// Each page has a background layer (blank, diagram, picture or PDF page) and
// a separate ink layer, so the cleaner only ever removes ink.
// Imported files are read in the browser and never uploaded.
import { DIAGRAMS } from './board-diagrams.js';

const COLORS = [
  { value: '#2B1856', name: 'Dark purple' },
  { value: '#D0343F', name: 'Red' },
  { value: '#1F63C6', name: 'Blue' },
  { value: '#5E7A1F', name: 'Green' },
  { value: '#E07A10', name: 'Orange' },
];
const SIZES = [{ value: 3, name: 'Thin' }, { value: 7, name: 'Medium' }, { value: 14, name: 'Thick' }];
const ERASER_FACTOR = 4;
const PAGE_W = 1600;
const PAGE_H = 1000;
const MAX_FILE_BYTES = 60 * 1024 * 1024;
const MAX_PDF_PAGES = 150;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const ICONS = {
  pen: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z',
  eraser: 'M7 21h10M5.5 13.5l6-6a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L12 19H8.5l-3-3a1.8 1.8 0 0 1 0-2.5zM9 10l5 5',
  undo: 'M9 14L4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'M15 14l5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  clear: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6',
  prev: 'M15 18l-6-6 6-6',
  next: 'M9 18l6-6-6-6',
  add: 'M12 5v14M5 12h14',
  file: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M12 12v6M9 15l3-3 3 3',
  camera: 'M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  save: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  present: 'M3 4h18v12H3zM8 20h8M12 16v4',
  exit: 'M9 9l6 6M15 9l-6 6M3 4h18v12H3z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.7M12 17h.01',
};

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}

function h(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.filter(Boolean));
  return n;
}

function toolButton(iconName, label, extra = {}) {
  return h('button', { type: 'button', class: 'tb-btn', 'aria-label': label, title: label, ...extra }, icon(iconName), h('span', { class: 'tb-text', text: label }));
}

let pdfjsPromise = null;
function loadPdfJs() {
  // Bundled copy, served from our own site (see scripts/copy-vendor.js).
  pdfjsPromise ||= import('/vendor/pdfjs/pdf.min.mjs').then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    return lib;
  });
  return pdfjsPromise;
}

export function mountBoard(root, { presentTarget = document.body, helpText = 'meet' } = {}) {
  root.classList.add('board-root');

  /* ---------- State ---------- */
  const newPage = (w = PAGE_W, hgt = PAGE_H, bg = null) => ({ w, h: hgt, bg, strokes: [], undo: [], redo: [] });
  const pages = [newPage()];
  let current = 0;
  let tool = 'pen';
  let color = COLORS[0].value;
  let size = SIZES[1].value;
  let penSeen = false; // once a stylus is used, finger and palm touches are ignored
  let active = null; // the stroke being drawn
  const pdfCache = new Map(); // page object -> rendered canvas (small LRU)

  /* ---------- Toolbar ---------- */
  const penBtn = toolButton('pen', 'Pencil', { 'aria-pressed': 'true', 'aria-keyshortcuts': 'P' });
  const eraserBtn = toolButton('eraser', 'Cleaner', { 'aria-pressed': 'false', 'aria-keyshortcuts': 'E' });
  const colorBtns = COLORS.map((c, i) => {
    const b = h('button', { type: 'button', class: 'swatch', 'aria-label': `${c.name} ink`, title: `${c.name} ink`, 'aria-pressed': String(i === 0) });
    b.style.setProperty('--swatch', c.value);
    b.dataset.color = c.value;
    return b;
  });
  const sizeBtns = SIZES.map((s, i) => {
    const b = h('button', { type: 'button', class: 'size-btn', 'aria-label': `${s.name} line`, title: `${s.name} line`, 'aria-pressed': String(i === 1) }, h('i'));
    b.dataset.size = String(s.value);
    b.style.setProperty('--dot', `${4 + i * 5}px`);
    return b;
  });
  const undoBtn = toolButton('undo', 'Undo', { 'aria-keyshortcuts': 'Control+Z' });
  const redoBtn = toolButton('redo', 'Redo', { 'aria-keyshortcuts': 'Control+Y' });
  const clearBtn = toolButton('clear', 'Clear page');
  const prevBtn = toolButton('prev', 'Previous page', { 'aria-keyshortcuts': 'PageUp' });
  const nextBtn = toolButton('next', 'Next page', { 'aria-keyshortcuts': 'PageDown' });
  const addBtn = toolButton('add', 'New blank page');
  const pageLabel = h('span', { class: 'page-label', 'aria-live': 'polite' });
  const fileInput = h('input', { type: 'file', class: 'sr-only', accept: 'application/pdf,.pdf,image/png,image/jpeg,image/webp,image/gif', multiple: '', tabindex: '-1' });
  const photoInput = h('input', { type: 'file', class: 'sr-only', accept: 'image/*', capture: 'environment', tabindex: '-1' });
  const importBtn = toolButton('file', 'Import PDF or picture');
  const photoBtn = toolButton('camera', 'Take a photo');
  const diagramSelect = h('select', { class: 'tb-select', 'aria-label': 'Add a diagram page' },
    h('option', { value: '', text: 'Add a diagram…' }),
    ...Object.entries(DIAGRAMS).map(([k, d]) => h('option', { value: k, text: d.name })));
  const saveBtn = toolButton('save', 'Save page as image');
  const presentBtn = toolButton('present', 'Present mode', { 'aria-pressed': 'false' });
  const helpBtn = toolButton('help', 'Help', { 'aria-expanded': 'false' });

  const group = (label, ...kids) => h('div', { class: 'tb-group', role: 'group', 'aria-label': label }, ...kids);
  const toolbar = h('div', { class: 'board-toolbar', role: 'toolbar', 'aria-label': 'Whiteboard tools' },
    group('Tools', penBtn, eraserBtn),
    group('Ink colour', ...colorBtns),
    group('Line size', ...sizeBtns),
    group('History', undoBtn, redoBtn, clearBtn),
    group('Pages', prevBtn, pageLabel, nextBtn, addBtn),
    group('Insert', importBtn, photoBtn, diagramSelect, fileInput, photoInput),
    group('Share', saveBtn, presentBtn, helpBtn));

  const status = h('p', { class: 'board-status', role: 'status', 'aria-live': 'polite' });
  const help = h('div', { class: 'board-help', hidden: '' });
  buildHelp(help, helpText);

  const bgCanvas = h('canvas', { class: 'layer-bg', 'aria-hidden': 'true' });
  const inkCanvas = h('canvas', { class: 'layer-ink', role: 'img', 'aria-label': 'Whiteboard drawing area. Draw with a stylus, finger or mouse.' });
  const sheet = h('div', { class: 'board-sheet' }, bgCanvas, inkCanvas);
  const stage = h('div', { class: 'board-stage' }, sheet, h('div', { class: 'drop-hint', text: 'Drop your file to add it as a new page' }));
  root.replaceChildren(toolbar, help, status, stage);

  const bgCtx = bgCanvas.getContext('2d');
  const inkCtx = inkCanvas.getContext('2d');
  let scale = 1;
  let dpr = 1;

  /* ---------- Rendering ---------- */
  const page = () => pages[current];

  function layout() {
    const p = page();
    const box = stage.getBoundingClientRect();
    const availW = Math.max(100, box.width - 16);
    const availH = Math.max(100, box.height - 16);
    scale = Math.min(availW / p.w, availH / p.h);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.floor(p.w * scale);
    const cssH = Math.floor(p.h * scale);
    sheet.style.width = `${cssW}px`;
    sheet.style.height = `${cssH}px`;
    for (const c of [bgCanvas, inkCanvas]) {
      c.width = Math.max(1, Math.round(cssW * dpr));
      c.height = Math.max(1, Math.round(cssH * dpr));
    }
    drawBackground();
    drawInk();
  }

  function drawBackground() {
    const p = page();
    const k = scale * dpr;
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    bgCtx.clearRect(0, 0, bgCanvas.width, bgCanvas.height);
    bgCtx.setTransform(k, 0, 0, k, 0, 0);
    bgCtx.fillStyle = '#fff';
    bgCtx.fillRect(0, 0, p.w, p.h);
    if (!p.bg) return;
    if (p.bg.kind === 'diagram') DIAGRAMS[p.bg.name].draw(bgCtx, p.w, p.h);
    else if (p.bg.kind === 'image') bgCtx.drawImage(p.bg.bitmap, 0, 0, p.w, p.h);
    else if (p.bg.kind === 'pdf') {
      const cached = pdfCache.get(p);
      if (cached) bgCtx.drawImage(cached, 0, 0, p.w, p.h);
      else renderPdfPage(p);
    }
  }

  async function renderPdfPage(p) {
    try {
      const pdfPage = await p.bg.doc.getPage(p.bg.num);
      const base = pdfPage.getViewport({ scale: 1 });
      // Render at about 2x the page width for crisp text.
      const viewport = pdfPage.getViewport({ scale: (p.w * 2) / base.width });
      const c = document.createElement('canvas');
      c.width = Math.ceil(viewport.width);
      c.height = Math.ceil(viewport.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await pdfPage.render({ canvasContext: ctx, viewport, annotationMode: 0 }).promise;
      pdfCache.set(p, c);
      // Keep only a few rendered pages in memory.
      if (pdfCache.size > 6) pdfCache.delete(pdfCache.keys().next().value);
      if (page() === p) drawBackground();
    } catch (err) {
      console.error(err);
      say('Sorry, this PDF page could not be shown.');
    }
  }

  function strokePath(ctx, s) {
    ctx.globalCompositeOperation = s.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.strokeStyle = s.tool === 'eraser' ? '#000' : s.color;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = s.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pts = s.points;
    if (pts.length === 2) {
      ctx.beginPath();
      ctx.arc(pts[0], pts[1], s.size / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    // Smooth the line through midpoints.
    for (let i = 2; i < pts.length - 2; i += 2) {
      const mx = (pts[i] + pts[i + 2]) / 2;
      const my = (pts[i + 1] + pts[i + 3]) / 2;
      ctx.quadraticCurveTo(pts[i], pts[i + 1], mx, my);
    }
    ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
    ctx.stroke();
  }

  function drawInkOn(ctx, p, k) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const s of p.strokes) strokePath(ctx, s);
    ctx.globalCompositeOperation = 'source-over';
  }

  function drawInk() {
    drawInkOn(inkCtx, page(), scale * dpr);
    if (active) strokePath(inkCtx, active);
    inkCtx.globalCompositeOperation = 'source-over';
  }

  function update() {
    const p = page();
    pageLabel.textContent = `Page ${current + 1} of ${pages.length}`;
    prevBtn.disabled = current === 0;
    nextBtn.disabled = current === pages.length - 1;
    undoBtn.disabled = p.undo.length === 0;
    redoBtn.disabled = p.redo.length === 0;
  }

  function goTo(i) {
    current = Math.max(0, Math.min(pages.length - 1, i));
    resetClear();
    layout();
    update();
  }

  function say(msg) {
    status.textContent = msg;
    clearTimeout(say.t);
    if (msg) say.t = setTimeout(() => { status.textContent = ''; }, 6000);
  }

  /* ---------- Drawing ---------- */
  function toPage(e) {
    const r = inkCanvas.getBoundingClientRect();
    const p = page();
    return [((e.clientX - r.left) / r.width) * p.w, ((e.clientY - r.top) / r.height) * p.h];
  }

  inkCanvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'pen') penSeen = true;
    // Palm rejection: with a stylus in use, ignore touches from the hand.
    if (e.pointerType === 'touch' && penSeen) return;
    if (active || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    // Capture keeps the line going if the pen slips off the board edge.
    try { inkCanvas.setPointerCapture(e.pointerId); } catch { /* not supported for this pointer */ }
    const isEraser = tool === 'eraser' || (e.pointerType === 'pen' && (e.buttons & 32) === 32);
    active = {
      pointerId: e.pointerId,
      tool: isEraser ? 'eraser' : 'pen',
      color,
      size: isEraser ? size * ERASER_FACTOR : size,
      points: toPage(e),
    };
    drawInk();
  });

  inkCanvas.addEventListener('pointermove', (e) => {
    if (!active || e.pointerId !== active.pointerId) return;
    const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    for (const ev of events.length ? events : [e]) active.points.push(...toPage(ev));
    drawInk();
  });

  function finish(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    const s = active;
    active = null;
    delete s.pointerId;
    const p = page();
    p.strokes.push(s);
    p.undo.push({ type: 'stroke' });
    p.redo = [];
    drawInk();
    update();
  }
  inkCanvas.addEventListener('pointerup', finish);
  inkCanvas.addEventListener('pointercancel', finish);
  inkCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

  function undo() {
    const p = page();
    const a = p.undo.pop();
    if (!a) return;
    if (a.type === 'stroke') p.redo.push({ type: 'stroke', stroke: p.strokes.pop() });
    else if (a.type === 'clear') {
      p.redo.push({ type: 'clear', strokes: p.strokes });
      p.strokes = a.strokes;
    }
    drawInk();
    update();
  }

  function redo() {
    const p = page();
    const a = p.redo.pop();
    if (!a) return;
    if (a.type === 'stroke') {
      p.strokes.push(a.stroke);
      p.undo.push({ type: 'stroke' });
    } else if (a.type === 'clear') {
      p.undo.push({ type: 'clear', strokes: p.strokes });
      p.strokes = a.strokes;
    }
    drawInk();
    update();
  }

  // Clear needs a second click within a few seconds.
  let clearArmed = null;
  function resetClear() {
    clearTimeout(clearArmed);
    clearArmed = null;
    clearBtn.classList.remove('armed');
    clearBtn.querySelector('.tb-text').textContent = 'Clear page';
    clearBtn.setAttribute('aria-label', 'Clear page');
  }
  clearBtn.addEventListener('click', () => {
    if (!clearArmed) {
      clearBtn.classList.add('armed');
      clearBtn.querySelector('.tb-text').textContent = 'Click again to clear';
      clearBtn.setAttribute('aria-label', 'Click again to clear the drawing on this page');
      say('Click "Clear" again to remove the drawing on this page.');
      clearArmed = setTimeout(resetClear, 4000);
      return;
    }
    resetClear();
    const p = page();
    if (p.strokes.length) {
      p.undo.push({ type: 'clear', strokes: p.strokes });
      p.strokes = [];
      p.redo = [];
    }
    drawInk();
    update();
    say('Drawing cleared. Press Undo to bring it back.');
  });

  /* ---------- Tool buttons ---------- */
  function setTool(t) {
    tool = t;
    penBtn.setAttribute('aria-pressed', String(t === 'pen'));
    eraserBtn.setAttribute('aria-pressed', String(t === 'eraser'));
    root.classList.toggle('erasing', t === 'eraser');
  }
  penBtn.addEventListener('click', () => setTool('pen'));
  eraserBtn.addEventListener('click', () => setTool('eraser'));
  for (const b of colorBtns) {
    b.addEventListener('click', () => {
      color = b.dataset.color;
      colorBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      setTool('pen');
    });
  }
  for (const b of sizeBtns) {
    b.addEventListener('click', () => {
      size = Number(b.dataset.size);
      sizeBtns.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    });
  }
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  prevBtn.addEventListener('click', () => goTo(current - 1));
  nextBtn.addEventListener('click', () => goTo(current + 1));
  addBtn.addEventListener('click', () => insertPages([newPage()]));

  function insertPages(list) {
    pages.splice(current + 1, 0, ...list);
    goTo(current + 1);
  }

  diagramSelect.addEventListener('change', () => {
    const name = diagramSelect.value;
    diagramSelect.value = '';
    if (!DIAGRAMS[name]) return;
    insertPages([newPage(PAGE_W, PAGE_H, { kind: 'diagram', name })]);
    say(`${DIAGRAMS[name].name} added as a new page.`);
  });

  /* ---------- Importing (stays in this browser) ---------- */
  importBtn.addEventListener('click', () => fileInput.click());
  photoBtn.addEventListener('click', () => photoInput.click());
  fileInput.addEventListener('change', () => { importFiles([...fileInput.files]); fileInput.value = ''; });
  photoInput.addEventListener('change', () => { importFiles([...photoInput.files]); photoInput.value = ''; });

  function kindOf(file) {
    const name = (file.name || '').toLowerCase();
    if (file.type === 'application/pdf' || name.endsWith('.pdf')) return 'pdf';
    if (IMAGE_TYPES.includes(file.type) || /\.(png|jpe?g|webp|gif)$/.test(name)) return 'image';
    // Phone cameras may give HEIC and others; try them as pictures.
    if (file.type.startsWith('image/')) return 'image';
    return null;
  }

  async function importFiles(files) {
    for (const file of files) {
      const kind = kindOf(file);
      if (!kind) { say(`"${file.name}" is not a PDF or picture, so it was skipped.`); continue; }
      if (file.size > MAX_FILE_BYTES) { say(`"${file.name}" is too large (over 60 MB).`); continue; }
      try {
        if (kind === 'pdf') await importPdf(file);
        else await importImage(file);
      } catch (err) {
        console.error(err);
        say(`Sorry, "${file.name}" could not be opened.`);
      }
    }
  }

  async function importImage(file) {
    const bitmap = await createImageBitmap(file);
    const hgt = Math.max(200, Math.min(PAGE_W * 3, Math.round((PAGE_W * bitmap.height) / bitmap.width)));
    insertPages([newPage(PAGE_W, hgt, { kind: 'image', bitmap })]);
    say('Picture added as a new page.');
  }

  async function importPdf(file) {
    say('Opening PDF…');
    const lib = await loadPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await lib.getDocument({
      data,
      isEvalSupported: false,
      wasmUrl: '/vendor/pdfjs/wasm/',
      standardFontDataUrl: '/vendor/pdfjs/standard_fonts/',
      cMapUrl: '/vendor/pdfjs/cmaps/',
      cMapPacked: true,
    }).promise;
    const count = Math.min(doc.numPages, MAX_PDF_PAGES);
    const list = [];
    for (let n = 1; n <= count; n++) {
      const vp = (await doc.getPage(n)).getViewport({ scale: 1 });
      list.push(newPage(PAGE_W, Math.round((PAGE_W * vp.height) / vp.width), { kind: 'pdf', doc, num: n }));
    }
    insertPages(list);
    say(`PDF added: ${count} page${count === 1 ? '' : 's'}${doc.numPages > count ? ` (first ${MAX_PDF_PAGES} only)` : ''}.`);
  }

  // Paste a screenshot (Ctrl+V) anywhere on the page.
  document.addEventListener('paste', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) {
      e.preventDefault();
      importFiles(files);
    }
  });

  // Drop files onto the board.
  stage.addEventListener('dragover', (e) => {
    if ([...(e.dataTransfer?.types || [])].includes('Files')) {
      e.preventDefault();
      stage.classList.add('dragging');
    }
  });
  stage.addEventListener('dragleave', () => stage.classList.remove('dragging'));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    stage.classList.remove('dragging');
    importFiles([...(e.dataTransfer?.files || [])]);
  });

  /* ---------- Save, present, help ---------- */
  saveBtn.addEventListener('click', async () => {
    const p = page();
    const k = 1.5;
    const out = document.createElement('canvas');
    out.width = Math.round(p.w * k);
    out.height = Math.round(p.h * k);
    const ctx = out.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, p.w, p.h);
    if (p.bg?.kind === 'diagram') DIAGRAMS[p.bg.name].draw(ctx, p.w, p.h);
    else if (p.bg?.kind === 'image') ctx.drawImage(p.bg.bitmap, 0, 0, p.w, p.h);
    else if (p.bg?.kind === 'pdf' && pdfCache.get(p)) ctx.drawImage(pdfCache.get(p), 0, 0, p.w, p.h);
    // Ink is drawn on its own layer first so the cleaner never cuts the background.
    const ink = document.createElement('canvas');
    ink.width = out.width;
    ink.height = out.height;
    drawInkOn(ink.getContext('2d'), p, k);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(ink, 0, 0);
    out.toBlob((blob) => {
      if (!blob) return say('Sorry, the image could not be saved.');
      const url = URL.createObjectURL(blob);
      const a = h('a', { href: url, download: `lavender-board-page-${current + 1}.png` });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      say('Page saved as an image.');
    }, 'image/png');
  });

  function setPresent(on) {
    presentTarget.classList.toggle('presenting', on);
    presentBtn.setAttribute('aria-pressed', String(on));
    presentBtn.querySelector('.tb-text').textContent = on ? 'Exit present mode' : 'Present mode';
    presentBtn.setAttribute('aria-label', on ? 'Exit present mode' : 'Present mode');
    presentBtn.replaceChild(icon(on ? 'exit' : 'present'), presentBtn.querySelector('svg'));
    requestAnimationFrame(layout);
  }
  presentBtn.addEventListener('click', () => setPresent(!presentTarget.classList.contains('presenting')));

  helpBtn.addEventListener('click', () => {
    const open = help.hidden;
    help.hidden = !open;
    helpBtn.setAttribute('aria-expanded', String(open));
    requestAnimationFrame(layout);
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
    else if (!mod && e.key.toLowerCase() === 'p') setTool('pen');
    else if (!mod && e.key.toLowerCase() === 'e') setTool('eraser');
    else if (e.key === 'PageDown') { e.preventDefault(); goTo(current + 1); }
    else if (e.key === 'PageUp') { e.preventDefault(); goTo(current - 1); }
    else if (e.key === 'Escape' && presentTarget.classList.contains('presenting')) setPresent(false);
  });

  new ResizeObserver(() => layout()).observe(stage);
  layout();
  update();

  // Small hooks used by the automated browser check.
  return { pages: () => pages.length, current: () => current, importFiles };
}

function buildHelp(box, mode) {
  const steps = mode === 'classroom'
    ? [
      'Draw here while you talk. Your student sees the board when you share it.',
      'In the video panel, press "Share screen".',
      'Choose "This tab" or "Chrome tab", pick this Lavender tab, then press "Share".',
      'Tip: Present mode hides everything except the board and the tools.',
    ]
    : [
      'Keep this board open in its own browser tab.',
      'In Google Meet, click "Present now" (the screen icon at the bottom).',
      'Choose "A tab", pick the Lavender board tab, then click "Share".',
      'Tip: turn on Present mode so your student sees only the board.',
    ];
  box.append(
    h('h2', { class: 'h3', text: mode === 'classroom' ? 'How to show the board to your student' : 'How to share this board in Google Meet' }),
    h('ol', {}, ...steps.map((s) => h('li', { text: s }))),
    h('p', { class: 'hint', text: 'Add pages: Import a PDF or picture, take a photo, paste a screenshot (Ctrl+V) or drop a file on the board. Files stay on this device and are never uploaded. With a stylus, finger touches are ignored so your palm can rest on the screen. Shortcuts: P pencil, E cleaner, Ctrl+Z undo, Ctrl+Y redo, Page Up/Down to change pages.' }),
  );
}
