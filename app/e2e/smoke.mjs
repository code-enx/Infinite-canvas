/**
 * End-to-end smoke test for Milestone 1, run against the Vite dev server.
 * Usage: node e2e/smoke.mjs [url]
 * Drives the UI with real pointer events (mouse + simulated pen with pressure via CDP).
 */
import { chromium } from 'playwright';

const URL = (process.argv[2] || 'http://localhost:5173') + '?nohome';
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const state = () => page.evaluate(() => window.__icStore.getState());
const camera = async () => { const s = await state(); return s.project.boards.find((b) => b.id === s.boardId).camera; };
// The canvas does not start at (0,0): the sidebar (240px) and top bar (40px) offset it.
const off = await (async () => { await page.goto(URL); await page.waitForSelector('.canvas-root'); return page.evaluate(() => { const r = document.querySelector('.canvas-root').getBoundingClientRect(); return { x: r.left, y: r.top }; }); })();
const toScreen = (wx, wy, cam) => ({ x: wx * cam.zoom + cam.x + off.x, y: wy * cam.zoom + cam.y + off.y });
const objects = async () => { const s = await state(); return s.project.boards.find((b) => b.id === s.boardId).objects; };

// Start clean (a previous run may have left an autosave).
await page.evaluate(async () => { const s = window.__icStore.getState(); await s.platform.clearAutosave(); s.newProject(); });

// 1. Double-click creates a note and enters edit mode; typing updates it.
await page.mouse.dblclick(500, 400);
await page.waitForSelector('textarea.note-editor');
await page.keyboard.type('Justin climbs the hill');
await page.keyboard.press('Escape');
let objs = await objects();
check('double-click creates editable note', objs.length === 1 && objs[0].type === 'note' && objs[0].text === 'Justin climbs the hill');

// 2. Drag the note with the mouse → position changes, connectors of state stay consistent.
const before = { x: objs[0].x, y: objs[0].y };
await page.mouse.move(520, 420);
await page.mouse.down();
await page.mouse.move(620, 520, { steps: 8 });
await page.mouse.up();
objs = await objects();
check('drag moves note by ~(100,100) world units at zoom 1', Math.abs(objs[0].x - before.x - 100) < 2 && Math.abs(objs[0].y - before.y - 100) < 2, `dx=${(objs[0].x - before.x).toFixed(1)} dy=${(objs[0].y - before.y).toFixed(1)}`);

// 3. Undo restores position; redo re-applies.
await page.keyboard.press('Control+z');
objs = await objects();
check('undo restores position', Math.abs(objs[0].x - before.x) < 0.01);
await page.keyboard.press('Control+Shift+z');
objs = await objects();
check('redo re-applies move', Math.abs(objs[0].x - before.x - 100) < 2);

// 4. Rectangle tool.
await page.keyboard.press('Escape');
await page.keyboard.press('r');
await page.mouse.move(300, 200); await page.mouse.down(); await page.mouse.move(500, 300, { steps: 5 }); await page.mouse.up();
objs = await objects();
check('rectangle tool creates shape 200x100', objs.some((o) => o.type === 'shape' && Math.abs(o.w - 200) < 2 && Math.abs(o.h - 100) < 2));

// 5. Pen tool with the MOUSE → simulated pressure.
await page.keyboard.press('p');
await page.mouse.move(700, 200); await page.mouse.down();
for (let i = 1; i <= 20; i++) await page.mouse.move(700 + i * 10, 200 + Math.sin(i / 3) * 40);
await page.mouse.up();
objs = await objects();
const mouseStroke = objs.find((o) => o.type === 'stroke');
check('mouse pen stroke created with simulated pressure', !!mouseStroke && mouseStroke.pressureSource === 'simulated' && mouseStroke.points.length >= 15, mouseStroke ? `${mouseStroke.points.length} points` : '');

// 6. Pen tool with a SIMULATED STYLUS (pointerType=pen, varying force) via CDP.
const cdp = await ctx.newCDPSession(page);
await page.keyboard.press('Escape'); // back to select — stylus should still draw (penAlwaysDraws)
const pen = async (type, x, y, force, buttons = 1) =>
  cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, pointerType: 'pen', force, clickCount: type === 'mousePressed' ? 1 : 0 });
await pen('mouseMoved', 300, 600, 0, 0);
await pen('mousePressed', 300, 600, 0.1);
for (let i = 1; i <= 30; i++) await pen('mouseMoved', 300 + i * 12, 600 + Math.cos(i / 4) * 30, 0.1 + (i / 30) * 0.85);
await pen('mouseReleased', 660, 600, 0, 0);
objs = await objects();
const penStroke = objs.filter((o) => o.type === 'stroke').at(-1);
const pressures = penStroke ? penStroke.points.map((p) => p[2]) : [];
const varied = pressures.length && Math.max(...pressures) - Math.min(...pressures) > 0.5;
check('stylus stroke recorded with REAL pressure (pressureSource=pen, pressure varies 0.1→0.95)', !!penStroke && penStroke.pressureSource === 'pen' && varied, `min=${Math.min(...pressures).toFixed(2)} max=${Math.max(...pressures).toFixed(2)} n=${pressures.length}`);
check('stylus draws while Select tool is active (penAlwaysDraws)', (await state()).tool === 'select' && !!penStroke);

// 7. Eraser removes a stroke by touching its ink.
await page.keyboard.press('e');
const mid = penStroke.points[15];
const sp = toScreen(mid[0], mid[1], await camera());
await page.mouse.move(sp.x, sp.y);
await page.mouse.down(); await page.mouse.move(sp.x + 2, sp.y + 1); await page.mouse.up();
objs = await objects();
check('eraser removes the stroke under the cursor', !objs.some((o) => o.id === penStroke.id) && objs.some((o) => o.id === mouseStroke.id));

// 8. Zoom with ctrl+wheel keeps the point under the cursor fixed.
await page.keyboard.press('Escape');
const camBefore = await camera();
await page.mouse.move(640, 400);
await page.keyboard.down('Control'); await page.mouse.wheel(0, -300); await page.keyboard.up('Control');
await page.waitForTimeout(100);
const camAfter = await camera();
const wBefore = { x: (640 - off.x - camBefore.x) / camBefore.zoom, y: (400 - off.y - camBefore.y) / camBefore.zoom };
const wAfter = { x: (640 - off.x - camAfter.x) / camAfter.zoom, y: (400 - off.y - camAfter.y) / camAfter.zoom };
check('ctrl+wheel zooms around cursor', camAfter.zoom > camBefore.zoom && Math.abs(wBefore.x - wAfter.x) < 1 && Math.abs(wBefore.y - wAfter.y) < 1, `zoom ${camBefore.zoom.toFixed(2)}→${camAfter.zoom.toFixed(2)}`);

// 9. Space+drag pans.
await page.keyboard.down('Space');
await page.mouse.move(640, 400); await page.mouse.down(); await page.mouse.move(540, 350, { steps: 4 }); await page.mouse.up();
await page.keyboard.up('Space');
const camPan = await camera();
check('space+drag pans', Math.abs(camPan.x - camAfter.x + 100) < 2 && Math.abs(camPan.y - camAfter.y + 50) < 2);

// Middle-button dragging still pans, while its synthetic clipboard paste is suppressed even in a text editor.
await page.evaluate(() => {
  const s = window.__icStore.getState();
  s.setCamera({ x: 0, y: 0, zoom: 1 });
  s.addObjects([{ id: 'MIDDLE', type: 'note', kind: 'text', x: 420, y: 300, w: 300, h: 80, rotation: 0, locked: false, text: 'Before middle click', color: '#ffffff', textColor: '#1f2430', fontSize: 16, fontFamily: 'Inter' }], false);
  s.setSelection(['MIDDLE']);
  s.setEditing('MIDDLE');
});
await page.waitForSelector('[data-oid="MIDDLE"] .note-editor');
const middleCanvas = await page.locator('.canvas-root').boundingBox();
const middleStart = { x: middleCanvas.x + middleCanvas.width - 100, y: middleCanvas.y + 100 };
const camBeforeMiddle = await camera();
await page.mouse.move(middleStart.x, middleStart.y);
await page.mouse.down({ button: 'middle' });
const middlePaste = await page.evaluate(() => {
  const target = document.querySelector('[data-oid="MIDDLE"] .note-editor');
  const dt = new DataTransfer(); dt.setData('text/plain', 'middle clipboard text');
  const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return { prevented: event.defaultPrevented, value: target.value };
});
await page.mouse.move(middleStart.x + 70, middleStart.y + 35, { steps: 5 });
await page.mouse.up({ button: 'middle' });
const camAfterMiddle = await camera();
check('middle-button drag still pans the canvas', Math.abs(camAfterMiddle.x - camBeforeMiddle.x) > 40 && Math.abs(camAfterMiddle.y - camBeforeMiddle.y) > 15);
check('middle-button paste is prevented in an active text editor', middlePaste.prevented && middlePaste.value === 'Before middle click');
const editorBox = await page.locator('[data-oid="MIDDLE"] .note-editor').boundingBox();
await page.mouse.move(editorBox.x + 20, editorBox.y + 20);
await page.mouse.down({ button: 'middle' });
const directMiddlePaste = await page.evaluate(() => {
  const target = document.querySelector('[data-oid="MIDDLE"] .note-editor');
  const dt = new DataTransfer(); dt.setData('text/plain', 'middle click in editor');
  const event = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return { prevented: event.defaultPrevented, value: target.value };
});
await page.mouse.up({ button: 'middle' });
check('middle-click directly on the editor also cannot paste text', directMiddlePaste.prevented && directMiddlePaste.value === 'Before middle click');
const countBeforeMiddleDrop = (await objects()).length;
const rootBox = await page.locator('.canvas-root').boundingBox();
await page.mouse.move(rootBox.x + rootBox.width - 40, rootBox.y + 80);
await page.mouse.down({ button: 'middle' });
await page.evaluate(() => {
  const target = document.querySelector('.canvas-root');
  const dt = new DataTransfer(); dt.setData('text/plain', 'middle click should not create text');
  target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
});
await page.mouse.move(rootBox.x + rootBox.width - 10, rootBox.y + 110, { steps: 3 });
await page.mouse.up({ button: 'middle' });
await page.waitForTimeout(50);
check('middle-button paste does not create a text object on the board', (await objects()).length === countBeforeMiddleDrop);
await page.evaluate(() => window.__icStore.getState().setEditing(null));

// 10. Marquee selects multiple, Delete removes them, undo brings back.
await page.evaluate(() => { const s = window.__icStore.getState(); s.setCamera({ x: 0, y: 0, zoom: 1 }); });
await page.mouse.move(260, 60); await page.mouse.down(); await page.mouse.move(1270, 790, { steps: 5 }); await page.mouse.up();
const selCount = (await state()).selection.length;
check('marquee selects all intersecting objects', selCount === (await objects()).length && selCount >= 3, `${selCount} selected`);
await page.keyboard.press('Delete');
check('Delete removes selection', (await objects()).length === 0);
await page.keyboard.press('Control+z');
check('undo restores deleted objects', (await objects()).length === selCount);

// 11. Boards: add, switch, objects are independent.
await page.click('button[title="New board"]');
check('new board starts empty and becomes active', (await objects()).length === 0 && (await state()).project.boards.length === 2);

// 12. Theme toggle persists.
await page.click('button[title="Toggle theme"]');
const theme = await page.evaluate(() => document.documentElement.dataset.theme);

// 13. Autosave + crash recovery: reload without saving.
await page.waitForTimeout(1200); // > autosave debounce
await page.reload();
await page.waitForSelector('.canvas-root');
const st = await state();
const restoredBoards = st.project.boards;
check('autosave restores project after reload (2 boards, objects intact)', restoredBoards.length === 2 && restoredBoards[0].objects.length === selCount);
check('theme preference persists', (await page.evaluate(() => document.documentElement.dataset.theme)) === theme);
check('recovery banner shown', await page.locator('.banner').count() === 1);

// 14. Serialize → parse round trip through the real file path (download fallback in headless).
const json = await page.evaluate(() => JSON.stringify(window.__icStore.getState().project));
await page.evaluate((j) => window.__icStore.getState().loadProjectFromJson(j, 'roundtrip.icanvas.json'), json);
check('open/save JSON round trip', JSON.stringify((await state()).project.boards[0].objects) === JSON.stringify(restoredBoards[0].objects));

// 16. Text kinds + fonts: double-click creates plain text (no box); N creates a box with a 1px border; Inter loaded.
await page.evaluate(async () => { const s = window.__icStore.getState(); s.newProject(); });
await page.mouse.dblclick(600, 300);
await page.waitForSelector('textarea.note-editor');
await page.keyboard.type('Plain text');
await page.keyboard.press('Escape');
await page.keyboard.press('n');
await page.mouse.click(600, 500);
await page.waitForSelector('textarea.note-editor');
await page.keyboard.type('Boxed');
await page.keyboard.press('Escape');
objs = await objects();
check('double-click → plain text; N tool → box', objs[0].kind === 'text' && objs[1].kind === 'box');
const boxBorder = await page.evaluate(() => getComputedStyle(document.querySelector('.note-box')).borderTopWidth);
const textBg = await page.evaluate(() => getComputedStyle(document.querySelector('.note-text-kind, .note-text') ? document.querySelector('.obj-note .note') : document.body).backgroundColor);
check('box note has a 1px border; plain text has no background', boxBorder === '1px' && /rgba\(0, 0, 0, 0\)|transparent/.test(textBg), `border=${boxBorder} bg=${textBg}`);
const fontOk = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('16px Inter') && getComputedStyle(document.querySelector('.note')).fontFamily.includes('Inter'); });
check('Inter font is bundled and applied to text', fontOk);

// 17. Drag & drop an image FILE (as from a file manager).
const dropAt = async (payload) => page.evaluate(async ({ x, y, payload }) => {
  const dt = new DataTransfer();
  if (payload.file) {
    const res = await fetch(payload.file.dataUrl); const blob = await res.blob();
    dt.items.add(new File([blob], payload.file.name, { type: payload.file.type ?? blob.type }));
  }
  for (const [k, v] of Object.entries(payload.data ?? {})) {
    if (payload.asItems) dt.items.add(v, k);
    else dt.setData(k, v);
  }
  if (payload.noGetData) Object.defineProperty(dt, 'getData', { value: () => '' });
  const el = document.elementFromPoint(x, y);
  el.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  el.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
}, { x: 900, y: 300, payload });
const pngDataUrl = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d'); g.fillStyle = '#4f8'; g.fillRect(0, 0, 320, 200); g.fillStyle = '#036'; g.fillRect(40, 40, 240, 120); return c.toDataURL('image/png'); });
const nBefore = (await objects()).length;
await dropAt({ file: { dataUrl: pngDataUrl, name: 'cave.png', type: '' } }); // native file drags sometimes omit MIME metadata
await page.waitForFunction((n) => { const s = window.__icStore.getState(); return s.project.boards.find((b) => b.id === s.boardId).objects.length > n; }, nBefore);
objs = await objects();
const img = objs.find((o) => o.type === 'image');
const assets = (await state()).project.assets;
check('dropped PNG becomes an embedded image object (320×200, asset stored)', !!img && img.naturalW === 320 && img.naturalH === 200 && !!img.assetId && assets[img.assetId]?.mime === 'image/png');
check('dropped image lands at the drop point', !!img && Math.abs(img.x - (900 - off.x)) < 1 && Math.abs(img.y - (300 - off.y)) < 1);
check('image renders an <img> from the asset', (await page.locator('.obj-image img').count()) === 1);
check('new images keep plain image bounds with note-taking opt-in', !!img && !img.noteEnabled && img.w === 320 && img.mediaH === 200 && img.h === 200, `${img.w}×${img.h}`);

// The optional note stays below the original image; it does not replace it with a card.
const imageNode = page.locator(`[data-oid="${img.id}"]`);
const imageCountBeforeNote = (await objects()).length;
check('new image has no note area until one is added', !img.noteEnabled && await imageNode.locator('.image-note-body').count() === 0);
await page.click('.toolbar.sub[aria-label="Image options"] button:has-text("Add note below")');
await page.waitForFunction((id) => window.__icStore.getState().board().objects.find((o) => o.id === id)?.noteEnabled === true, img.id);
check('Add note below reveals a separate editable area beneath the image', await imageNode.locator('.image-note-body').count() === 1 && await imageNode.locator('.image-note-placeholder').isVisible());
const noteAreaBox = await imageNode.locator('.image-note-body').boundingBox();
await page.mouse.dblclick(noteAreaBox.x + noteAreaBox.width / 2, noteAreaBox.y + noteAreaBox.height / 2);
await page.waitForSelector('.image-note-editor');
const noteText = 'A note for this image, with enough detail to wrap as the image width changes. '.repeat(6);
await page.locator('.image-note-editor').fill(noteText);
await page.keyboard.press('Escape');
await page.waitForFunction(({ id, text }) => window.__icStore.getState().board().objects.find((o) => o.id === id)?.noteText === text, { id: img.id, text: noteText });
let notedImage = (await objects()).find((o) => o.id === img.id);
check('double-click edits a multiline note below the image and expands object bounds', notedImage.noteText === noteText && notedImage.noteEnabled && notedImage.h > notedImage.mediaH);
check('image and note remain one movable object when edited', (await objects()).length === imageCountBeforeNote && await imageNode.locator('img').count() === 1 && await imageNode.locator('.image-note-body').count() === 1);
await page.fill('input[aria-label="Image caption"]', 'Mood reference');
notedImage = (await objects()).find((o) => o.id === img.id);
check('the existing image caption remains independent from the note below', notedImage.caption === 'Mood reference' && notedImage.noteText === noteText && await imageNode.locator('.image-caption-overlay').textContent() === 'Mood reference');
await page.click('.toolbar.sub[aria-label="Image options"] button:has-text("Hide note")');
notedImage = (await objects()).find((o) => o.id === img.id);
check('hiding the optional note preserves the original image bounds and stored note text', !notedImage.noteEnabled && notedImage.h === notedImage.mediaH && notedImage.noteText === noteText);
await page.click('.toolbar.sub[aria-label="Image options"] button:has-text("Add note below")');
await page.waitForFunction((id) => window.__icStore.getState().board().objects.find((o) => o.id === id)?.noteEnabled === true, img.id);
notedImage = (await objects()).find((o) => o.id === img.id);
check('the note can be shown again without losing its text', notedImage.noteEnabled && notedImage.noteText === noteText);

// 18. Drag from a website: text/html with <img src=data:> (what browsers hand over for an image drag).
await dropAt({ data: { 'text/html': `<img src="${pngDataUrl}" alt="x">`, 'text/uri-list': 'https://example.com/page' } });
await page.waitForFunction(() => document.querySelectorAll('.obj-image').length >= 2);
check('website <img> drag (text/html) becomes an image', (await objects()).filter((o) => o.type === 'image').length === 2);

// A browser can send an image URL through DownloadURL even when the CDN URL has no extension.
const opaqueImageUrl = 'https://images.example.test/object?id=42';
await page.route(opaqueImageUrl, async (route) => {
  const body = Buffer.from(pngDataUrl.split(',')[1], 'base64');
  await route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body });
});
await dropAt({ data: { DownloadURL: `image/png:remote-cave.png:${opaqueImageUrl}` } });
await page.waitForFunction(() => document.querySelectorAll('.obj-image').length >= 3);
check('extensionless website image DownloadURL is imported as an image', (await objects()).filter((o) => o.type === 'image').length === 3);

// Native file managers may provide only a file:// URI string (and getAsString, not getData).
await page.evaluate((dataUrl) => {
  const store = window.__icStore;
  window.__savedCanvasPlatform = store.getState().platform;
  window.__readDroppedPath = '';
  store.setState({ platform: { kind: 'electron', readImageFile: async (path) => { window.__readDroppedPath = path; return { name: 'desktop.png', mime: 'image/png', dataUrl }; } } });
}, pngDataUrl);
await dropAt({ asItems: true, noGetData: true, data: { 'text/uri-list': 'file:///tmp/desktop.png' } });
await page.waitForFunction(() => document.querySelectorAll('.obj-image').length >= 4);
const readDroppedPath = await page.evaluate(() => window.__readDroppedPath);
check('file-manager file:// drop imports through the desktop image bridge', readDroppedPath === '/tmp/desktop.png' && (await objects()).filter((o) => o.type === 'image').length === 4, readDroppedPath);
await page.evaluate(() => window.__icStore.setState({ platform: window.__savedCanvasPlatform }));

// 19. Drag a URL → link card with host as fallback title; drag text → text object.
await dropAt({ data: { 'text/uri-list': 'https://www.blender.org/', 'text/plain': 'https://www.blender.org/' } });
await page.waitForFunction(() => document.querySelectorAll('.obj-link').length >= 1);
const link = (await objects()).find((o) => o.type === 'link');
check('dropped URL becomes a link card', !!link && link.url === 'https://www.blender.org/');
await dropAt({ data: { 'text/plain': 'Dropped paragraph' } });
await page.waitForFunction(() => [...document.querySelectorAll('.note-text')].some((n) => n.textContent === 'Dropped paragraph'));
check('dropped text becomes a text object', true);

// 20. Edit the link: double-click → form → custom display name independent of URL.
await page.evaluate(() => { const s = window.__icStore.getState(); const l = s.board().objects.find((o) => o.type === 'link'); s.bringForward([l.id], true); });
const linkBox = await page.locator('.obj-link').first().boundingBox();
await page.mouse.dblclick(linkBox.x + linkBox.width / 2, linkBox.y + linkBox.height / 2);
await page.waitForSelector('.link-edit');
await page.fill('.link-edit input >> nth=1', 'Blender Official Website');
await page.fill('.link-edit input >> nth=2', 'Free 3D suite');
await page.click('.link-edit button[type=submit]');
const edited = (await objects()).find((o) => o.type === 'link');
check('link keeps URL, gets custom title + description', edited.url === 'https://www.blender.org/' && edited.title === 'Blender Official Website' && edited.description === 'Free 3D suite');
check('link card shows the custom title', (await page.locator('.link-title').first().textContent()) === 'Blender Official Website');

// 21. Paste an image from the clipboard (ClipboardEvent with a file).
await page.keyboard.press('Escape');
await page.mouse.click(1000, 600);
const imgsBefore = (await objects()).filter((o) => o.type === 'image').length;
await page.evaluate(async (dataUrl) => {
  const blob = await (await fetch(dataUrl)).blob();
  const dt = new DataTransfer(); dt.items.add(new File([blob], 'clip.png', { type: 'image/png' }));
  window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true }));
}, pngDataUrl);
await page.waitForFunction((n) => { const s = window.__icStore.getState(); return s.project.boards.find((b) => b.id === s.boardId).objects.filter((o) => o.type === 'image').length > n; }, imgsBefore);
check('pasting an image adds an image object', true);

// 22. Images resize from the original media bounds; the optional note reflows to the new width.
await page.evaluate((id) => { const s = window.__icStore.getState(); s.bringForward([id], true); s.setSelection([id]); s.setCamera({ x: 0, y: 0, zoom: 1 }); }, img.id);
const imSel = (await objects()).find((o) => o.id === img.id);
const selectedImageNode = page.locator(`[data-oid="${imSel.id}"]`);
const mediaBefore = await selectedImageNode.locator('.image-media').boundingBox();
const noteBefore = await selectedImageNode.locator('.image-note-body').boundingBox();
const handle = await page.locator('.selection-box [data-handle="e"]').boundingBox();
await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2); await page.mouse.down();
await page.mouse.move(handle.x + 100, handle.y + handle.height / 2, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(80);
const imAfter = (await objects()).find((o) => o.id === imSel.id);
const mediaAfter = await selectedImageNode.locator('.image-media').boundingBox();
const noteAfter = await selectedImageNode.locator('.image-note-body').boundingBox();
const imageContentRatio = (box) => box.width / box.height;
check('image resize preserves media aspect ratio and keeps the note directly below', Math.abs(imageContentRatio(mediaAfter) - imageContentRatio(mediaBefore)) < 0.01 && mediaAfter.width > mediaBefore.width && Math.abs(noteAfter.width - mediaAfter.width) < 1 && noteAfter.y >= mediaAfter.y + mediaAfter.height, `${imageContentRatio(mediaBefore).toFixed(3)} → ${imageContentRatio(mediaAfter).toFixed(3)}`);
check('note text reflows and note height adapts to the wider resized layout', noteAfter.height < noteBefore.height && imAfter.noteEnabled && imAfter.h > imAfter.mediaH, `${noteBefore.height.toFixed(0)} → ${noteAfter.height.toFixed(0)} px`);

// 23. Save → reload JSON: assets and images survive.
const json2 = await page.evaluate(() => { const m = window.__icStore; return JSON.stringify(m.getState().project); });
await page.evaluate((j) => window.__icStore.getState().loadProjectFromJson(j, 'x.icanvas.json'), json2);
check('images + assets survive save/load', (await objects()).filter((o) => o.type === 'image').length === 5 && Object.keys((await state()).project.assets).length >= 1);
const restoredImage = (await objects()).find((o) => o.id === img.id);
check('image note, caption, and independent media height survive save/load', restoredImage.noteEnabled && restoredImage.noteText === noteText && restoredImage.caption === 'Mood reference' && restoredImage.mediaH > 200);
await page.evaluate(() => { const s = window.__icStore.getState(); s.setSelection([]); });
await page.screenshot({ path: 'e2e/screenshot-media.png' });

// 24. Checklist: C tool → type rows → toggle → drag moves checkbox AND text together → persists.
await page.evaluate(() => { const s = window.__icStore.getState(); s.newProject(); s.setCamera({ x: 0, y: 0, zoom: 1 }); });
await page.keyboard.press('c');
await page.mouse.click(500, 300);
await page.waitForSelector('.check-input');
await page.keyboard.type('Model the cave');
await page.keyboard.press('Enter');
await page.keyboard.type('Write chapter 2');
await page.keyboard.press('Enter');
await page.keyboard.type('Find reference music');
await page.keyboard.press('Escape');
let list = (await objects()).find((o) => o.type === 'checklist');
check('checklist created with 3 rows via Enter', !!list && list.items.map((i) => i.text).join('|') === 'Model the cave|Write chapter 2|Find reference music');
check('checklist height auto-fits its rows', list.h > 60 && list.h < 200, `h=${list.h}`);

await page.locator('.checkbox').nth(1).click();
list = (await objects()).find((o) => o.type === 'checklist');
check('clicking a checkbox toggles it (no edit mode needed)', list.items.map((i) => i.done).join() === 'false,true,false');
check('progress indicator shows 1/3', (await page.locator('.checklist-progress-text').textContent()) === '1/3');
await page.keyboard.press('Control+z');
check('toggle is undoable', (await objects()).find((o) => o.type === 'checklist').items[1].done === false);
await page.keyboard.press('Control+Shift+z');

// Drag by the TEXT of a row: the checkbox (same object) must move with it.
const rowText = await page.locator('.check-text').nth(2).boundingBox();
const cb0 = await page.locator('.checkbox').first().boundingBox();
const sx = rowText.x + 20, sy = rowText.y + rowText.height / 2;
await page.mouse.move(sx, sy);
await page.mouse.down(); await page.mouse.move(sx + 150, sy + 80, { steps: 8 }); await page.mouse.up();
const cb0After = await page.locator('.checkbox').first().boundingBox();
const moved = (await objects()).find((o) => o.type === 'checklist');
check('dragging the text moves the checkboxes with it (one object)', Math.abs(cb0After.x - cb0.x - 150) < 2 && Math.abs(cb0After.y - cb0.y - 80) < 2 && Math.abs(moved.x - list.x - 150) < 2);
check('checked state survived the move', moved.items[1].done === true);

// Drag by a checkbox? Checkboxes toggle on click, so drag from the box frame/text instead; verify checkbox click still toggles after move.
await page.locator('.checkbox').nth(0).click();
check('checkbox still toggles after moving', (await objects()).find((o) => o.type === 'checklist').items[0].done === true);

// Persisted through save/load.
const json3 = await page.evaluate(() => JSON.stringify(window.__icStore.getState().project));
await page.evaluate((j) => window.__icStore.getState().loadProjectFromJson(j, 'x.icanvas.json'), json3);
const reloaded = (await objects()).find((o) => o.type === 'checklist');
check('checklist text + done states survive save/load', reloaded.items.map((i) => `${i.text}:${i.done}`).join('|') === 'Model the cave:true|Write chapter 2:true|Find reference music:false');

// 25. Theme-aware text: white text written on the dark theme must stay readable on the light theme.
await page.evaluate(() => { const s = window.__icStore.getState(); s.newProject(); s.setTheme('dark'); s.setCamera({ x: 0, y: 0, zoom: 1 }); });
await page.evaluate(() => { const s = window.__icStore.getState();
  s.addObjects([
    { id: 'tw', type: 'note', kind: 'text', x: 100, y: 100, w: 240, h: 40, rotation: 0, locked: false, text: 'white text', color: '#ffffff', textColor: '#ffffff', fontSize: 16, fontFamily: 'Inter' },
    { id: 'tr', type: 'note', kind: 'text', x: 100, y: 200, w: 240, h: 40, rotation: 0, locked: false, text: 'red text', color: '#ffffff', textColor: '#dc2626', fontSize: 16, fontFamily: 'Inter' },
    { id: 'bx', type: 'note', kind: 'box', x: 400, y: 100, w: 240, h: 80, rotation: 0, locked: false, text: 'dark on white box', color: '#ffffff', textColor: '#1f2430', fontSize: 16, fontFamily: 'Inter' },
    { id: 'cl', type: 'checklist', x: 400, y: 300, w: 240, h: 40, rotation: 0, locked: false, title: '', frame: 'none', color: '#ffffff', fontSize: 16, fontFamily: 'Inter', textColor: '#ffffff', showProgress: false, items: [{ id: 'i1', text: 'white task', done: false, indent: 0 }] },
  ], false);
});
const inkOf = (sel) => page.$eval(sel, (el) => getComputedStyle(el).color);
const noteSel = (id) => `[data-oid="${id}"] .note-text`;
check('dark theme: white text is drawn white', (await inkOf(noteSel('tw'))) === 'rgb(255, 255, 255)');
await page.evaluate(() => window.__icStore.getState().setTheme('light'));
await page.waitForTimeout(50);
check('light theme: the same white text is drawn dark (readable)', (await inkOf(noteSel('tw'))) === 'rgb(0, 0, 0)');
check('light theme: red text is left exactly as chosen', (await inkOf(noteSel('tr'))) === 'rgb(220, 38, 38)');
check('stored colour is NOT rewritten in the file', (await objects()).find((o) => o.id === 'tw').textColor === '#ffffff');
check('light theme: white checklist text also flips', (await inkOf('[data-oid="cl"] .check-text')) === 'rgb(0, 0, 0)');
await page.evaluate(() => window.__icStore.getState().setTheme('dark'));
await page.waitForTimeout(50);
check('dark theme: default dark text becomes light on the canvas…', (await inkOf(noteSel('tr'))) === 'rgb(220, 38, 38)' && (await inkOf(noteSel('tw'))) === 'rgb(255, 255, 255)');
check('…but dark text inside a white box note stays dark (box colour is the background)', (await inkOf(noteSel('bx'))) === 'rgb(31, 36, 48)');
await page.evaluate(() => window.__icStore.getState().setTheme('light'));

// 15. Performance sanity: 3,000 objects, measure a pan frame.
await page.evaluate(() => {
  const s = window.__icStore.getState();
  const objs = [];
  for (let i = 0; i < 3000; i++) objs.push({ id: 'perf' + i, type: i % 3 === 0 ? 'shape' : 'note', kind: 'rect', x: (i % 60) * 260, y: Math.floor(i / 60) * 160, w: 220, h: 120, rotation: 0, locked: false, text: 'Note ' + i, color: '#fff8b8', fontSize: 16, fill: 'transparent', stroke: '#3b82f6', strokeWidth: 2 });
  s.addObjects(objs, false);
});
const ms = await page.evaluate(async () => {
  const s = window.__icStore.getState();
  const t0 = performance.now();
  for (let i = 0; i < 30; i++) {
    s.setCamera({ x: -i * 20, y: -i * 10, zoom: 1 });
    await new Promise((r) => requestAnimationFrame(r));
  }
  return (performance.now() - t0) / 30;
});
const rendered = await page.locator('.obj').count();
check('3,000 objects: viewport culling renders only visible ones', rendered < 200, `${rendered} DOM objects for 3000 total`);
check('3,000 objects: pan frame time acceptable (<40ms avg in headless)', ms < 40, `${ms.toFixed(1)} ms/frame`);

await page.screenshot({ path: 'e2e/screenshot-light.png' });
await page.evaluate(() => { const s = window.__icStore.getState(); s.setTheme('dark'); });
await page.waitForTimeout(100);
await page.screenshot({ path: 'e2e/screenshot-dark.png' });
await page.evaluate(() => window.__icStore.getState().platform.clearAutosave());
await browser.close();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
