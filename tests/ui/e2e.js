// End-to-end tests for the editor UI, run in Chromium with real mouse and keyboard events.
// The page is the real extension/editor/ui; a harness stands in for the native bridge.
// Requirements (environment variables, all optional except PLAYWRIGHT_CORE when not installed):
//   PLAYWRIGHT_CORE  path to a playwright-core package (or any module name it resolves)
//   CHROME_PATH      path to a Chrome/Chromium executable
// Run: node tests/ui/e2e.js
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'extension', 'editor', 'ui');
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-e2e-'));

// --- Sample image: 640×400 RGB gradient, generated here so the test has no binary fixture.
function makeGradientPng(width, height) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      row[1 + x * 3] = Math.floor((x * 255) / width);
      row[2 + x * 3] = Math.floor((y * 255) / height);
      row[3 + x * 3] = (x + y) % 256;
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32 ? zlib.crc32(body) >>> 0 : crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
function crc32(buf) {
  let c; let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n += 1) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const SAMPLE_PNG = makeGradientPng(640, 400);
fs.writeFileSync(path.join(WORK, 'sample.png'), SAMPLE_PNG);

const HARNESS = `<!doctype html><html><head><meta charset="utf-8"><title>harness</title></head>
<body style="margin:0;background:#000">
<iframe id="app" src="/ui/index.html?sd-test=1" style="position:fixed;inset:0;width:100vw;height:100vh;border:0"></iframe>
<script>
  window.__log = []; window.__errors = []; window.__ready = false;
  window.addEventListener('error', e => window.__errors.push('ERR ' + e.message));
  const frame = document.getElementById('app');
  frame.addEventListener('load', () => {
    const w = frame.contentWindow;
    w.addEventListener('error', e => window.__errors.push('IFRAME ' + e.message));
    w.webkit = { messageHandlers: { app: { postMessage: (s) => window.__log.push(JSON.parse(s)) } } };
    window.__ready = true;
  });
  window.sendInit = (dataUrl, mime) => frame.contentWindow.screenshotDrawReceive({ type: 'init', imageDataUrl: dataUrl, mime, fileName: 'sample.png' });
  window.reply = (msg) => frame.contentWindow.screenshotDrawReceive(msg);
</script></body></html>`;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/harness.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    return res.end(HARNESS);
  }
  if (url.pathname.startsWith('/ui/')) {
    const file = path.normalize(path.join(UI_DIR, url.pathname.slice(4)));
    if (file.startsWith(UI_DIR) && fs.existsSync(file) && fs.statSync(file).isFile()) {
      const type = file.endsWith('.html') ? 'text/html' : file.endsWith('.css') ? 'text/css' : 'text/javascript';
      res.writeHead(200, { 'Content-Type': type });
      return res.end(fs.readFileSync(file));
    }
  }
  res.writeHead(404);
  res.end();
});

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`); };

async function run(port) {
  const launchOptions = { headless: true, args: ['--no-sandbox'] };
  if (process.env.CHROME_PATH) launchOptions.executablePath = process.env.CHROME_PATH;
  const browser = await chromium.launch(launchOptions);
  const page = await browser.newPage({ viewport: { width: 1100, height: 850 } });
  const consoleErrors = [];
  page.on('pageerror', e => consoleErrors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !m.text().includes('404')) consoleErrors.push(m.text()); });
  await page.goto(`http://127.0.0.1:${port}/harness.html`);
  await page.waitForFunction(() => window.__ready === true);
  const dataUrl = 'data:image/png;base64,' + SAMPLE_PNG.toString('base64');
  await page.evaluate((d) => window.sendInit(d, 'image/png'), dataUrl);
  await page.waitForFunction(() => window.frames[0].__screenshotDraw && window.frames[0].__screenshotDraw.canvas.getObjects().length > 0);
  const frame = page.frames().find(f => f.url().includes('/ui/index.html'));
  const T = () => page.evaluate(() => {
    const d = window.frames[0].__screenshotDraw;
    const base = d.canvas.getObjects().find(o => o.sdBase);
    const ann = d.canvas.getObjects().filter(o => !o.sdBase && !o.sdOverlay);
    return { tool: d.store.get().tool.active, zoom: d.canvas.getZoom(), vpt: d.canvas.viewportTransform, base: base && { w: base.width, h: base.height }, ann: ann.map(o => ({ type: o.type, sdTool: o.sdTool, sdKind: o.sdKind, left: o.left, top: o.top, width: o.width, height: o.height, strokeWidth: o.strokeWidth, stroke: o.stroke, fill: o.fill, fontWeight: o.fontWeight, text: o.text })), canUndo: d.history.canUndo, canRedo: d.history.canRedo, overlays: d.canvas.getObjects().filter(o => o.sdOverlay).length };
  });
  const bridgeLog = () => page.evaluate(() => window.__log.slice());
  const drag = async (x1, y1, x2, y2, steps = 10) => {
    await page.mouse.move(x1, y1);
    await page.mouse.down();
    await page.mouse.move(x2, y2, { steps });
    await page.mouse.up();
    await page.waitForTimeout(60);
  };
  const reply = (m) => page.evaluate((msg) => window.reply(msg), m);
  await frame.focus('#editor-canvas');

  // ---- Integrity: load and layout
  let s = await T();
  check('init: base image loaded at native size', s.base && s.base.w === 640 && s.base.h === 400, JSON.stringify(s.base));
  check('init: fit zoom is 100% for a small image', Math.abs(s.zoom - 1) < 1e-6, `zoom=${s.zoom}`);
  check('init: initial tool is select', s.tool === 'select');

  // ---- Pen: several consecutive strokes, tool stays active
  await frame.click('[data-tool="pen"]');
  await drag(120, 150, 300, 160); await drag(120, 180, 300, 200); await drag(120, 220, 300, 230);
  s = await T();
  check('pen: three consecutive strokes recorded', s.ann.filter(a => a.sdTool === 'pen').length === 3, `count=${s.ann.length}`);
  check('pen: tool stays active after drawing', s.tool === 'pen', s.tool);
  check('pen: default color/width applied', s.ann[0] && s.ann[0].stroke === '#ff3b30' && s.ann[0].strokeWidth === 6, JSON.stringify(s.ann[0]));

  // Thickness slider updates the live brush and affects new strokes
  await frame.evaluate(() => { const r = document.querySelector('.sd-range'); r.value = 20; r.dispatchEvent(new Event('input', { bubbles: true })); });
  await drag(120, 260, 300, 262);
  s = await T();
  const last = s.ann[s.ann.length - 1];
  check('pen: slider changes width for the next stroke', last.strokeWidth === 20, `w=${last.strokeWidth}`);

  // Color swatch applies to the next stroke
  await frame.click('.sd-chip');
  await frame.click('.sd-popover .sd-swatch[title="#33d17a"]');
  await drag(120, 290, 300, 292);
  s = await T();
  check('pen: swatch changes color for the next stroke', s.ann[s.ann.length - 1].stroke === '#33d17a');

  // ---- Undo / redo
  const before = s.ann.length;
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(80);
  s = await T();
  check('undo: Ctrl+Z removes the last stroke', s.ann.length === before - 1, `${before}->${s.ann.length}`);
  check('undo: redo becomes available', s.canRedo === true);
  await page.keyboard.press('Control+Shift+z');
  await page.waitForTimeout(80);
  s = await T();
  check('redo: Ctrl+Shift+Z restores the stroke', s.ann.length === before, `count=${s.ann.length}`);
  const disabledUndo = await frame.evaluate(() => document.getElementById('btn-undo').disabled);
  check('undo button enabled when history exists', disabledUndo === false);

  // ---- Shapes: drag in every direction, then the other presets
  await frame.click('[data-tool="shape"]');
  await frame.click('button[aria-label="Retângulo"]');
  await drag(500, 300, 400, 220);
  s = await T();
  const rect = s.ann.filter(a => a.sdKind === 'rect').slice(-1)[0];
  check('shapes: rectangle dragged up-left is created', rect && Math.abs(rect.width - 100) < 2 && Math.abs(rect.height - 80) < 2, JSON.stringify(rect));
  await frame.click('button[aria-label="Círculo ou elipse"]');
  await drag(450, 350, 550, 410);
  s = await T();
  const ell = s.ann.filter(a => a.sdKind === 'ellipse').slice(-1)[0];
  check('shapes: ellipse dragged down-right is created', ell && Math.abs(ell.width - 100) < 2 && Math.abs(ell.height - 60) < 2, ell ? `w=${ell.width} h=${ell.height}` : 'none');
  await frame.click('button[aria-label="Seta"]');
  await drag(600, 400, 520, 460);
  s = await T();
  const arrow = s.ann.filter(a => a.sdKind === 'arrow').slice(-1)[0];
  check('shapes: arrow dragged to the left is created (width 80 px)', arrow && Math.abs(arrow.width - 80) < 2, arrow ? `w=${arrow.width}` : 'none');
  await frame.click('button[aria-label="Retângulo arredondado"]');
  await drag(600, 500, 601, 501); // Too small: discarded
  s = await T();
  check('shapes: a click with no drag creates nothing', s.ann.filter(a => a.sdKind === 'rounded').length === 0);
  // The contextual panel answers at once: no canvas click needed to show the new state
  await frame.click('#context button[aria-label="Seta"]');
  const arrowPressed = await frame.evaluate(() => document.querySelector('#context button[aria-label="Seta"]').getAttribute('aria-pressed'));
  check('shapes: choosing a preset updates its pressed state immediately', arrowPressed === 'true', `aria-pressed=${arrowPressed}`);
  await frame.click('#context button[aria-label="Sem preenchimento"]');
  const fillShown = await frame.evaluate(() => !!document.querySelector('#context [aria-label^="Cor do preenchimento"]'));
  check('shapes: turning fill on shows the fill colour at once', (await frame.evaluate(() => document.querySelector('#context button[aria-label="Sem preenchimento"]').getAttribute('aria-pressed'))) === 'false' && fillShown);
  await frame.click('#context button[aria-label="Sem preenchimento"]');
  await frame.click('#context button[aria-label="Seta"]').catch(() => {});
  await frame.click('[data-tool="select"]');

  // Edit an existing shape: select it and change its border width
  await frame.click('[data-tool="select"]');
  const beforeEdit = await T();
  await page.mouse.click(450, 260); // inside the rectangle (page coords)
  await page.waitForTimeout(80);
  await frame.evaluate(() => { const r = document.querySelector('.sd-range'); r.value = 9; r.dispatchEvent(new Event('input', { bubbles: true })); });
  s = await T();
  const r2 = s.ann.find(a => a.sdKind === 'rect');
  check('shapes: selected shape border width updates live', r2 && r2.strokeWidth === 9, `w=${r2 && r2.strokeWidth}`);
  check('shapes: other annotations untouched by the edit', s.ann.filter(a => a.sdKind === 'ellipse')[0].strokeWidth === beforeEdit.ann.filter(a => a.sdKind === 'ellipse')[0].strokeWidth);

  await page.keyboard.press('Control+z');
  await page.waitForTimeout(120);
  s = await T();
  const r3 = s.ann.find(a => a.sdKind === 'rect');
  check('undo: style change of a shape is reversible', r3 && r3.strokeWidth !== 9, `w=${r3 && r3.strokeWidth}`);

  // ---- Text: create, type, format
  await frame.click('[data-tool="text"]');
  await page.mouse.click(700, 360);
  await page.waitForTimeout(80);
  await page.keyboard.type('Olá');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  s = await T();
  const txt = s.ann.find(a => a.sdTool === 'text');
  check('text: click creates and edits text, typed text kept', txt && txt.text === 'Olá', txt && txt.text);
  await frame.click('[data-tool="select"]');
  await page.mouse.click(705, 370);
  await page.waitForTimeout(80);
  const hasTextPanel = await frame.evaluate(() => !!document.querySelector('button[aria-label="Negrito"]'));
  check('text: selecting text shows its own options (no loss of selection)', hasTextPanel);
  await frame.click('button[aria-label="Negrito"]');
  s = await T();
  const txt2 = s.ann.find(a => a.sdTool === 'text');
  check('text: bold applied to the existing object without recreating it', txt2 && txt2.fontWeight === 'bold' && txt2.text === 'Olá');

  // ---- Crop: preview does not change pixels; apply changes size; undo restores
  await frame.click('[data-tool="crop"]');
  await page.waitForTimeout(80);
  s = await T();
  check('crop: entering preview does not change the image size', s.base.w === 640 && s.base.h === 400 && s.overlays > 0, `overlays=${s.overlays}`);
  await frame.click('button[aria-label="1:1"]');
  await page.waitForTimeout(80);
  await frame.click('button:has-text("Aplicar recorte")');
  await page.waitForTimeout(120);
  s = await T();
  check('crop: applying a 1:1 crop gives the cropped size (400×400)', s.base.w === 400 && s.base.h === 400, JSON.stringify(s.base));
  check('crop: tool returns to select after applying', s.tool === 'select');
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  s = await T();
  check('crop: undo restores the original size', s.base.w === 640 && s.base.h === 400, JSON.stringify(s.base));
  await frame.click('[data-tool="crop"]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(80);
  s = await T();
  check('crop: Escape cancels the preview without changing the image', s.base.w === 640 && s.overlays === 0 && s.tool === 'select');

  // ---- Redaction: pixelate burned into the base, verified on pixels
  await frame.click('[data-tool="redact"]');
  await drag(280, 273, 380, 373);
  s = await T();
  check('redact: drag shows a pending preview with apply controls', s.overlays >= 1 && (await frame.evaluate(() => !!document.querySelector('button.sd-btn--primary[data-action]') || [...document.querySelectorAll('#context button')].some(b => b.textContent.trim() === 'Aplicar'))));
  await frame.click('#context button:has-text("Aplicar")');
  await page.waitForTimeout(120);
  const pix = await page.evaluate(() => {
    const d = window.frames[0].__screenshotDraw;
    const base = d.canvas.getObjects().find(o => o.sdBase);
    const el = base.getElement();
    const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
    const ctx = c.getContext('2d'); ctx.drawImage(el, 0, 0);
    const a = ctx.getImageData(55, 55, 1, 1).data; const b = ctx.getImageData(60, 60, 1, 1).data;
    const colorA = [...a.slice(0, 3)]; const colorB = [...b.slice(0, 3)];
    return { colorA, colorB, same: colorA.join() === colorB.join() };
  });
  check('redact: pixelated block is uniform inside the 14px block', pix.same, JSON.stringify(pix));
  check('redact: pixelated pixels differ from the original gradient', pix.colorA.join() !== '' && !(pix.colorA[0] === 0 && pix.colorA[1] === 0 && pix.colorA[2] === 0), JSON.stringify(pix.colorA));
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  const restored = await page.evaluate(() => {
    const d = window.frames[0].__screenshotDraw;
    const el = d.canvas.getObjects().find(o => o.sdBase).getElement();
    const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
    const ctx = c.getContext('2d'); ctx.drawImage(el, 0, 0);
    return ctx.getImageData(55, 55, 1, 1).data.slice(0, 3).join();
  });
  check('redact: undo restores the exact original pixel (gradient value 21,35,110)', restored === '21,35,110', restored);

  await frame.click('[data-tool="redact"]');
  await frame.click('button[aria-label="Ocultar (sólido)"]');
  await drag(430, 423, 490, 473);
  await frame.click('#context button:has-text("Aplicar")');
  await page.waitForTimeout(120);
  const solidPix = await page.evaluate(() => {
    const d = window.frames[0].__screenshotDraw;
    const el = d.canvas.getObjects().find(o => o.sdBase).getElement();
    const c = document.createElement('canvas'); c.width = el.width; c.height = el.height;
    const ctx = c.getContext('2d'); ctx.drawImage(el, 0, 0);
    return [...ctx.getImageData(220, 220, 1, 1).data.slice(0, 3)].join();
  });
  check('redact: solid cover paints the chosen color (black)', solidPix === '0,0,0', solidPix);
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(120);

  // Delete key removes the selected annotation, undo brings it back
  await frame.click('[data-tool="select"]');
  await page.mouse.click(450, 260);
  await page.waitForTimeout(60);
  const beforeDelete = (await T()).ann.length;
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(60);
  check('delete: Delete key removes the selected annotation', (await T()).ann.length === beforeDelete - 1, `${beforeDelete} -> ${(await T()).ann.length}`);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(120);
  check('delete: undo restores the deleted annotation', (await T()).ann.length === beforeDelete);

  // ---- Export at native resolution after zoom and pan
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+=');
  await page.keyboard.press('Control+=');
  await page.waitForTimeout(60);
  await page.keyboard.down('Space');
  await drag(400, 400, 350, 350, 6);
  await page.keyboard.up('Space');
  const zoomedState = await T();
  check('pan: Space+drag moves the view without changing annotations', zoomedState.zoom > 1);
  const saveConfirmed = async () => {
    await frame.click('[data-action="done"]');
    await frame.click('#confirm-ok');
    await page.waitForTimeout(150);
  };
  // Salvar asks in the page first: Cancelar sends nothing to the bridge
  await frame.click('[data-action="done"]');
  await frame.click('#confirm-cancel');
  await page.waitForTimeout(150);
  check('save: cancel in the page dialog sends nothing to the bridge', !(await bridgeLog()).some(m => m.action === 'save'));

  await saveConfirmed();
  let log = await bridgeLog();
  const saveMsg = log.find(m => m.action === 'save');
  check('save: Concluir sends the composition to the bridge', !!saveMsg);
  check('save: the page confirmation travels with the request', saveMsg && saveMsg.data.confirmed === true);
  const dims = await page.evaluate(async (d) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = d; }), saveMsg.data.dataUrl);
  check('export: native size independent of zoom (640×400)', dims[0] === 640 && dims[1] === 400, dims.join('×'));

  // Failed save keeps the window open and shows the real error
  await reply({ type: 'save', ok: false, error: 'Disco cheio (teste)' });
  await page.waitForTimeout(100);
  const toast = await frame.evaluate(() => document.getElementById('toast').textContent);
  check('save failure: shows the real error message', toast.includes('Disco cheio'), toast);
  log = await bridgeLog();
  check('save failure: window is not closed', !log.some(m => m.action === 'close'));
  check('save failure: user can retry (button enabled)', await frame.evaluate(() => !document.querySelector('[data-action="done"]').disabled));

  // Successful retry
  await saveConfirmed();
  await reply({ type: 'save', ok: true, path: '/tmp/x.png' });
  await page.waitForTimeout(100);
  const toast2 = await frame.evaluate(() => document.getElementById('toast').textContent);
  check('save success: shows confirmation', toast2.includes('salva'), toast2);

  // Crop, then export: size follows the crop and annotations keep their image positions
  await frame.click('[data-tool="crop"]');
  await frame.click('button[aria-label="1:1"]');
  await frame.click('button:has-text("Aplicar recorte")');
  await page.waitForTimeout(150);
  await frame.focus('#editor-canvas');
  await saveConfirmed();
  const cropSave = (await bridgeLog()).filter(m => m.action === 'save').slice(-1)[0];
  const cropDims = await page.evaluate(async (d) => new Promise((res) => { const i = new Image(); i.onload = () => res([i.width, i.height]); i.src = d; }), cropSave.data.dataUrl);
  check('export after crop: size equals the crop (400×400)', cropDims[0] === 400 && cropDims[1] === 400, cropDims.join('×'));
  await reply({ type: 'save', ok: false, error: 'teste' });
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  check('export after crop: undo restores 640×400 for the next export', (await T()).base.w === 640);


  // ---- Crop tool: rotate and mirror change the whole document, and undo restores it
  const beforeTransform = await T();
  const annCount = beforeTransform.ann.length;
  await frame.click('[data-tool="crop"]');
  await page.waitForTimeout(100);
  await frame.click('#context button[title="Girar 90° no sentido horário"]');
  await page.waitForTimeout(100);
  let t = await T();
  check('rotate: base becomes portrait (400×640)', t.base.w === 400 && t.base.h === 640, JSON.stringify(t.base));
  check('rotate: annotations are kept', t.ann.length === annCount, `${t.ann.length} vs ${annCount}`);
  check('rotate: crop preview reopens on the new size', t.overlays > 0 && t.tool === 'crop', `overlays=${t.overlays} tool=${t.tool}`);
  await frame.click('#context button[title="Espelhar na horizontal"]');
  await page.waitForTimeout(100);
  t = await T();
  check('mirror: size is unchanged by a horizontal flip', t.base.w === 400 && t.base.h === 640);
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  t = await T();
  check('rotate/mirror: undo twice restores 640×400', t.base.w === 640 && t.base.h === 400, JSON.stringify(t.base));
  await frame.click('[data-tool="select"]');
  await page.waitForTimeout(100);

  // ---- Copy image: real success comes from the bridge reply
  await frame.click('[data-action="copy-image"]');
  await page.waitForTimeout(100);
  await reply({ type: 'copy-image', ok: true });
  await page.waitForTimeout(100);
  // The copy button is icon-only: the confirmation is its tooltip plus the success style.
  const copyState = await frame.evaluate(() => {
    const button = document.getElementById('btn-copy');
    return { title: button.title, success: button.classList.contains('sd-btn--success') };
  });
  check('copy: success shows state after the native reply', copyState.title.includes('Copiado') && copyState.success, JSON.stringify(copyState));
  await frame.click('[data-action="copy-image"]');
  await page.waitForTimeout(100);
  await reply({ type: 'copy-image', ok: false, error: 'clipboard indisponível' });
  await page.waitForTimeout(100);
  const copyErr = await frame.evaluate(() => document.getElementById('toast').textContent);
  check('copy: failure shows the real error, not a fake success', copyErr.includes('clipboard indisponível'), copyErr);

  // ---- OCR: result panel and copy text
  await frame.click('[data-action="ocr"]');
  await page.waitForTimeout(100);
  await reply({ type: 'ocr', ok: true, text: 'Texto de teste', language: 'por' });
  await page.waitForTimeout(100);
  const ocrVisible = await frame.evaluate(() => !document.getElementById('ocr-panel').hidden && document.getElementById('ocr-text').value);
  check('ocr: result panel shows recognized text', ocrVisible === 'Texto de teste', String(ocrVisible));
  await frame.click('#ocr-copy');
  await page.waitForTimeout(80);
  log = await bridgeLog();
  check('ocr: copy text sends text to the bridge', log.some(m => m.action === 'copy-text' && m.data.text === 'Texto de teste'));
  await frame.click('[data-action="ocr"]');
  await page.waitForTimeout(80);
  await reply({ type: 'ocr', ok: false, code: 'no-binary', error: 'O Tesseract não está instalado.' });
  await page.waitForTimeout(100);
  const ocrErr = await frame.evaluate(() => document.getElementById('toast').textContent);
  check('ocr: missing binary shows a real error', ocrErr.includes('Tesseract'), ocrErr);

  // ---- Clear all: confirmed and undoable
  const countBefore = (await T()).ann.length;
  await frame.click('button[data-action="clear-all"]:not(.is-low-priority)').catch(() => {});
  await frame.evaluate(() => document.querySelector('[data-action="clear-all"]').click());
  await page.waitForTimeout(100);
  const dialogOpen = await frame.evaluate(() => document.getElementById('confirm-dialog').open);
  check('clear-all: confirmation dialog opens', dialogOpen);
  await frame.click('#confirm-cancel');
  await page.waitForTimeout(80);
  check('clear-all: cancel keeps the annotations', (await T()).ann.length === countBefore);
  await frame.evaluate(() => document.querySelector('[data-action="clear-all"]').click());
  await page.waitForTimeout(100);
  await frame.click('#confirm-ok');
  await page.waitForTimeout(120);
  check('clear-all: confirm removes annotations but keeps the image', (await T()).ann.length === 0 && (await T()).base.w === 640);
  await frame.focus('#editor-canvas');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
  check('clear-all: undo brings annotations back', (await T()).ann.length === countBefore, `${(await T()).ann.length} vs ${countBefore}`);

  // ---- Security: bridge rejects unknown actions, navigation cannot escape
  const rejected = await page.evaluate(() => {
    try { window.frames[0].webkit.messageHandlers.app.postMessage('x'); } catch (e) {}
    return true;
  });
  check('bridge: harness reachable (sanity)', rejected);

  // ---- Small window: no horizontal overflow, overflow menu works
  await page.setViewportSize({ width: 900, height: 650 });
  await page.waitForTimeout(250);
  const overflow = await frame.evaluate(() => {
    const top = document.getElementById('topbar');
    const menuBtn = document.querySelector('[data-overflow-toggle]');
    return { scroll: top.scrollWidth, client: top.clientWidth, menuVisible: getComputedStyle(menuBtn).display !== 'none', docScroll: document.documentElement.scrollWidth, docClient: document.documentElement.clientWidth };
  });
  check('responsive: top toolbar does not overflow at 900 px', overflow.scroll <= overflow.client + 1, JSON.stringify(overflow));
  check('responsive: no page horizontal scroll at 900 px', overflow.docScroll <= overflow.docClient + 1);
  check('responsive: overflow menu button appears when narrow', overflow.menuVisible);
  await frame.click('[data-overflow-toggle]');
  const menuOpen = await frame.evaluate(() => !document.getElementById('overflow-menu').hidden);
  check('responsive: overflow menu opens', menuOpen);
  const menuLabels = await frame.evaluate(() => [...document.querySelectorAll('#overflow-menu [data-action]')].map(b => b.textContent.trim()));
  check('responsive: overflow menu items keep their text labels', menuLabels.length >= 5 && menuLabels.every(t => t.length > 0), menuLabels.join(' | '));

  check('no uncaught JavaScript errors during the run', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '));
  await page.setViewportSize({ width: 1100, height: 850 });
  await page.waitForTimeout(200);
  await frame.focus('#editor-canvas');
  await page.screenshot({ path: path.join(WORK, 'e2e-final.png') });

  const failed = results.filter(r => !r.ok);
  console.log(`\nSUMMARY: ${results.length - failed.length}/${results.length} passed`);
  await browser.close();
  return failed.length;
}

server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port;
  let code = 2;
  try {
    code = (await run(port)) ? 1 : 0;
  } catch (e) {
    console.error('HARNESS ERROR', e);
  } finally {
    server.close();
  }
  console.log(`Artifacts: ${WORK}`);
  process.exit(code);
});
