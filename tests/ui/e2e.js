// End-to-end tests for the editor page, run in Chromium with real mouse and keyboard events.
// The page is the real extension/editor/ui. Only the native bridge (window.webkit) is faked.
// Requirements:
//   PLAYWRIGHT_CORE  module name or path of playwright-core (default: "playwright-core")
//   CHROME_PATH      Chrome/Chromium executable (default: /usr/bin/google-chrome)
// Run: PLAYWRIGHT_CORE=/path/to/playwright-core node tests/ui/e2e.js
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const ROOT = path.resolve(__dirname, '..', '..');
const UI_DIR = path.join(ROOT, 'extension', 'editor', 'ui');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const W = 640;
const H = 400;

// ---- Sample capture: a deterministic gradient, so exported pixels can be checked exactly.
const expectedPixel = (x, y) => [Math.floor((x * 255) / W), Math.floor((y * 255) / H), (x + y) % 256];

function makePng(width, height) {
  const rows = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(1 + width * 3);
    for (let x = 0; x < width; x += 1) {
      const [r, g, b] = expectedPixel(x, y);
      row[1 + x * 3] = r;
      row[2 + x * 3] = g;
      row[3 + x * 3] = b;
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body) >>> 0);
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const CAPTURE_URL = `data:image/png;base64,${makePng(W, H).toString('base64')}`;

const MIME_TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };

function serve() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (urlPath === '/favicon.ico') {
        res.writeHead(204).end(); // Chrome asks for it on every page load.
        return;
      }
      if (!urlPath.startsWith('/ui/')) {
        res.writeHead(404).end();
        return;
      }
      const file = path.join(UI_DIR, urlPath.slice('/ui/'.length));
      if (!file.startsWith(UI_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream' });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}

// ---- Harness ----
let failed = 0;
let passed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// The fake native bridge: records every message and answers the ones that wait for a reply.
const FAKE_BRIDGE = () => {
  window.__sent = [];
  window.webkit = {
    messageHandlers: {
      app: {
        postMessage(raw) {
          const message = JSON.parse(raw);
          window.__sent.push(message);
          if (message.action === 'copy-image') {
            setTimeout(() => window.screenshotDrawReceive({ type: 'copied', ok: true }), 0);
          }
          if (message.action === 'save') {
            setTimeout(() => window.screenshotDrawReceive({ type: 'saved', ok: true, path: '/tmp/out.png' }), 0);
          }
        },
      },
    },
  };
};

async function main() {
  const server = await serve();
  const base = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'], headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1100, height: 800 } })).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.addInitScript(FAKE_BRIDGE);
  await page.goto(`${base}/ui/index.html?sd-test=1`);
  await page.waitForFunction(() => typeof window.screenshotDrawReceive === 'function');
  await page.evaluate((url) => window.screenshotDrawReceive({ type: 'init', imageDataUrl: url, mime: 'image/png', fileName: 'Screenshot.png' }), CAPTURE_URL);
  await page.waitForFunction(() => window.__sdTest && window.__sdTest.canvas());

  // Screen position of an image pixel, through the current viewport.
  const toScreen = (x, y) => page.evaluate(([px, py]) => {
    const c = window.__sdTest.canvas();
    const v = c.viewportTransform;
    const r = c.upperCanvasEl.getBoundingClientRect();
    return { x: r.left + v[0] * px + v[4], y: r.top + v[3] * py + v[5] };
  }, [x, y]);

  const drag = async (from, to, steps = 10) => {
    const a = await toScreen(from.x, from.y);
    const b = await toScreen(to.x, to.y);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps });
    await page.mouse.up();
  };

  const objects = () => page.evaluate(() => window.__sdTest.canvas().getObjects().map((o) => ({
    sdTool: o.sdTool ?? null,
    sdBase: Boolean(o.sdBase),
    sdOverlay: Boolean(o.sdOverlay),
    width: o.width,
    height: o.height,
    left: o.left,
    top: o.top,
    text: o.text,
  })));
  const annotationsOf = async (tool) => (await objects()).filter((o) => o.sdTool === tool);

  /** Pixels of a PNG data URL at the given image points. Decoded in the browser, so no native code is needed. */
  const pixelsOf = (dataUrl, points) => page.evaluate(async ([url, pts]) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return {
      width: img.naturalWidth,
      height: img.naturalHeight,
      pixels: pts.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3))),
    };
  }, [dataUrl, points]);

  const toastText = () => page.evaluate(() => document.getElementById('toast').textContent);
  const sent = (action) => page.evaluate((a) => window.__sent.filter((m) => m.action === a), action);
  const sameRgb = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

  // 1. Load
  check('load: the status message is hidden', await page.evaluate(() => document.getElementById('status').hidden));
  check('load: the base image keeps its native size',
    (await objects()).some((o) => o.sdBase && o.width === W && o.height === H));
  check('load: the page asked for the capture ("ready" was sent)',
    (await page.evaluate(() => window.__sent.some((m) => m.action === 'ready'))));
  check('load: all tool buttons are rendered',
    (await page.locator('[data-action="tool"]').count()) === 7);

  // 2. Rectangle, with undo and redo
  await page.keyboard.press('r');
  await drag({ x: 100, y: 100 }, { x: 260, y: 180 });
  let rects = await annotationsOf('rect');
  check('rect: a drag creates one rectangle', rects.length === 1, `count=${rects.length}`);
  check('rect: its size follows the drag (160×80 image px)',
    rects.length === 1 && Math.abs(rects[0].width - 160) <= 1 && Math.abs(rects[0].height - 80) <= 1,
    rects[0] ? `${Math.round(rects[0].width)}×${Math.round(rects[0].height)}` : 'none');
  await page.keyboard.press('Control+z');
  check('undo: Ctrl+Z removes the rectangle', (await annotationsOf('rect')).length === 0);
  await page.keyboard.press('Control+Shift+z');
  check('redo: Ctrl+Shift+Z brings it back', (await annotationsOf('rect')).length === 1);

  // 3. Arrow
  await page.keyboard.press('a');
  await drag({ x: 300, y: 100 }, { x: 420, y: 160 });
  check('arrow: a drag creates one arrow', (await annotationsOf('arrow')).length === 1);

  // 4. Pen
  await page.keyboard.press('p');
  await drag({ x: 100, y: 300 }, { x: 300, y: 320 }, 25);
  check('pen: a freehand stroke becomes one path', (await annotationsOf('pen')).length === 1);

  // 5. Text, typed with the keyboard. The space inside the text must not be taken as a shortcut.
  await page.keyboard.press('t');
  const textAt = await toScreen(420, 280);
  await page.mouse.click(textAt.x, textAt.y);
  await page.keyboard.type('Erro 500');
  await page.evaluate(() => window.__sdTest.canvas().getActiveObject()?.exitEditing());
  const texts = (await annotationsOf('text')).map((o) => o.text);
  check('text: typed text is kept', texts.length === 1 && texts[0] === 'Erro 500', JSON.stringify(texts));

  // 6. Hide, pixelate. Outside the region the pixels must match the source exactly.
  await page.keyboard.press('h');
  await drag({ x: 40, y: 200 }, { x: 200, y: 280 });
  const afterPixel = await page.evaluate(() => window.__sdTest.exportDataUrl());
  const pixelated = await pixelsOf(afterPixel, [[60, 210], [61, 210], [69, 210], [300, 350], [5, 5]]);
  check('hide: pixelate makes blocks (same colour inside one block)',
    sameRgb(pixelated.pixels[0], pixelated.pixels[1]) && sameRgb(pixelated.pixels[0], pixelated.pixels[2]));
  check('hide: pixels outside the region are the original capture',
    sameRgb(pixelated.pixels[3], expectedPixel(300, 350)) && sameRgb(pixelated.pixels[4], expectedPixel(5, 5)));
  check('hide: the preview frame is gone after release',
    (await objects()).every((o) => !o.sdOverlay));

  // 7. Hide, solid black
  await page.click('[data-action="hide-mode"][data-value="solid"]');
  await page.keyboard.press('h');
  await drag({ x: 220, y: 200 }, { x: 300, y: 260 });
  const solidExport = await page.evaluate(() => window.__sdTest.exportDataUrl());
  const solid = await pixelsOf(solidExport, [[260, 230], [300, 350]]);
  check('hide: solid mode paints black', sameRgb(solid.pixels[0], [0, 0, 0]));
  check('hide: solid mode leaves the rest alone', sameRgb(solid.pixels[1], expectedPixel(300, 350)));

  // 8. Select and delete an annotation, then undo the delete
  await page.keyboard.press('v');
  const centre = await toScreen(180, 140);
  await page.mouse.click(centre.x, centre.y);
  const selected = await page.evaluate(() => window.__sdTest.canvas().getActiveObject()?.sdTool ?? null);
  check('select: clicking a rectangle selects it', selected === 'rect', String(selected));
  await page.keyboard.press('Delete');
  check('delete: the selected rectangle is removed', (await annotationsOf('rect')).length === 0);
  await page.keyboard.press('Control+z');
  check('delete: undo restores it', (await annotationsOf('rect')).length === 1);

  // 9. Crop: change the crop rectangle as a handle drag would, then apply
  await page.keyboard.press('c');
  await page.evaluate(() => {
    const crop = window.__sdTest.canvas().getObjects().find((o) => o.sdOverlay);
    crop.set({ left: 100, top: 100, width: 300, height: 200 });
    crop.setCoords();
    window.__sdTest.canvas().requestRenderAll();
  });
  await page.click('[data-action="crop-apply"]');
  const cropped = await objects();
  const croppedBase = cropped.find((o) => o.sdBase);
  check('crop: the base image becomes 300×200', croppedBase && croppedBase.width === 300 && croppedBase.height === 200,
    croppedBase ? `${croppedBase.width}×${croppedBase.height}` : 'no base');
  const textAfter = (await annotationsOf('text'))[0];
  check('crop: annotations move with the image', textAfter && Math.abs(textAfter.left - 320) < 1, `left=${textAfter?.left}`);
  await page.keyboard.press('Control+z');
  const restored = (await objects()).find((o) => o.sdBase);
  check('crop: undo restores the full image', restored && restored.width === W && restored.height === H);

  // 10. Zoom
  await page.keyboard.press('Control+1');
  check('zoom: Ctrl+1 shows 100%', (await page.textContent('[data-action="zoom-100"]')) === '100%');
  await page.click('[data-action="zoom-in"]');
  check('zoom: the zoom-in button steps to 125%', (await page.textContent('[data-action="zoom-100"]')) === '125%');
  await page.keyboard.press('Control+0');

  // 11. Copy: the image sent to the clipboard is the native size, with the edits, whatever the zoom
  await page.click('[data-action="copy"]');
  await page.waitForFunction(() => window.__sent.some((m) => m.action === 'copy-image'));
  const copyMessage = (await sent('copy-image'))[0];
  const copied = await pixelsOf(copyMessage.data.dataUrl, [[300, 350], [260, 230]]);
  check('copy: exported image is the native size', copied.width === W && copied.height === H, `${copied.width}×${copied.height}`);
  check('copy: exported image keeps the solid cover', sameRgb(copied.pixels[1], [0, 0, 0]));
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('copiada'));
  check('copy: the toast confirms', (await toastText()).includes('copiada'));

  // 12. Save: goes through the native dialog, the page only sends the image
  await page.keyboard.press('Control+s');
  await page.waitForFunction(() => window.__sent.some((m) => m.action === 'save'));
  await page.waitForFunction(() => document.getElementById('toast').textContent.includes('salva'));
  check('save: Ctrl+S sends the composition for the native save', (await sent('save')).length === 1);
  check('save: the toast confirms', (await toastText()).includes('salva'));

  // 13. Errors in the page
  check('no uncaught errors in the page', errors.length === 0, errors.join(' | '));

  await browser.close();
  server.close();
  console.log(failed === 0 ? `UI_ALL_PASSED (${passed})` : `UI_FAILED: ${failed} failed, ${passed} passed`);
  process.exit(failed === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
