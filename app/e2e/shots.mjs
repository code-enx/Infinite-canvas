// Marketing screenshots for the website: builds a realistic demo board and captures it.
// usage: node e2e/shots.mjs http://localhost:5173 ../site/shots
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
const PHOTO = 'data:image/jpeg;base64,' + readFileSync(new globalThis.URL('./demo-photo.jpg', import.meta.url)).toString('base64');
const URL = (process.argv[2] || 'http://localhost:5173') + '?nohome';
const OUT = process.argv[3] || '../site/shots';
mkdirSync(OUT, { recursive: true });

const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
await page.goto(URL);
await page.waitForSelector('.canvas-root');

await page.evaluate(async (PHOTO) => {
  const s = window.__icStore.getState();
  await s.platform.clearAutosave();
  s.newProject();
  s.renameProject('The Lighthouse Keeper');
  s.setToast(null);
  const id = () => Math.random().toString(36).slice(2, 14);
  const base = (x, y, w, h) => ({ id: id(), x, y, w, h, rotation: 0, locked: false });
  const note = (x, y, w, h, text, extra = {}) => ({ ...base(x, y, w, h), type: 'note', kind: 'text', text, color: '#ffffff', textColor: '#1f2430', fontSize: 16, fontFamily: 'Inter', ...extra });
  const box = (x, y, w, h, text, color, extra = {}) => note(x, y, w, h, text, { kind: 'box', color, ...extra });
  const item = (text, done = false, indent = 0) => ({ id: id(), text, done, indent });

  // Pressure-sensitive sketch of a lighthouse on a rock, with waves.
  const strokes = [];
  const stroke = (pts, color, size) => { let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9; for (const [x, y] of pts) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); } strokes.push({ ...base(x1 - size, y1 - size, x2 - x1 + size * 2, y2 - y1 + size * 2), type: 'stroke', points: pts, color, size, opacity: 1, pressureSource: 'pen' }); };
  const line = (x1, y1, x2, y2, pFn, n = 40) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, pFn(t)]; });
  const bell = (t) => 0.35 + 0.6 * Math.sin(Math.PI * t);
  const ox = 780, oy = 90; // sketch origin
  // tower
  stroke(line(ox + 60, oy + 40, ox + 40, oy + 250, bell), '#64748b', 5);
  stroke(line(ox + 110, oy + 40, ox + 130, oy + 250, bell), '#64748b', 5);
  stroke(line(ox + 55, oy + 40, ox + 115, oy + 40, bell), '#64748b', 4);
  // lantern room + roof
  stroke(line(ox + 60, oy + 40, ox + 60, oy + 10, bell), '#64748b', 3);
  stroke(line(ox + 110, oy + 40, ox + 110, oy + 10, bell), '#64748b', 3);
  stroke(line(ox + 52, oy + 10, ox + 85, oy - 20, bell), '#64748b', 4);
  stroke(line(ox + 85, oy - 20, ox + 118, oy + 10, bell), '#64748b', 4);
  // stripes
  for (const k of [0.3, 0.55, 0.8]) { const y = oy + 40 + 210 * k; const dx = 20 * k; stroke(line(ox + 60 - dx, y, ox + 110 + dx, y, (t) => 0.3 + 0.5 * t), '#e23b4a', 6); }
  // light beams
  stroke(line(ox + 120, oy + 20, ox + 230, oy - 30, (t) => 0.9 - 0.8 * t), '#f5a623', 7);
  stroke(line(ox + 120, oy + 30, ox + 240, oy + 30, (t) => 0.9 - 0.8 * t), '#f5a623', 7);
  stroke(line(ox + 120, oy + 40, ox + 230, oy + 90, (t) => 0.9 - 0.8 * t), '#f5a623', 7);
  // rock
  stroke(Array.from({ length: 60 }, (_, i) => { const t = i / 59; const x = ox - 30 + 240 * t; const y = oy + 250 + 10 * Math.sin(t * 9) + 30 * Math.sin(Math.PI * t) * -1 + 30; return [x, y, 0.4 + 0.5 * Math.abs(Math.sin(t * 7))]; }), '#64748b', 6);
  // waves
  for (const row of [0, 1, 2]) {
    stroke(Array.from({ length: 80 }, (_, i) => { const t = i / 79; const x = ox - 50 + 320 * t; const y = oy + 310 + row * 26 + 8 * Math.sin(t * 18 + row); return [x, y, 0.25 + 0.6 * (0.5 + 0.5 * Math.sin(t * 18 + row))]; }), '#3b82f6', 5);
  }

  const img = PHOTO;
  const assetId = 'demo-' + id();
  s.addAsset({ id: assetId, mime: 'image/jpeg', data: img, name: 'ploumanach.jpg', bytes: img.length });

  const mara = box(60, 205, 190, 142, 'Mara Lindqvist\n\nNew keeper, 34. Took the post to disappear. Keeps the old log books but never writes in them.', '#fde68a', { fontSize: 13 });
  const tomas = box(265, 205, 190, 142, 'Tomas\n\nSupply-boat captain, comes every Thursday. Knows what happened to the last keeper and won\'t say.', '#bfdbfe', { fontSize: 13 });
  const light = box(470, 205, 190, 142, 'The light itself\n\nFails every 19th night. Nobody on the mainland has noticed. Mara starts counting.', '#fecaca', { fontSize: 13 });
  const question = box(370, 590, 310, 96, 'Open question\n\nWho relit the lamp on the 19th night in chapter 7 if Mara was asleep?', '#ddd6fe', { fontSize: 13 });
  const connector = (a, b, extra = {}) => ({ ...base(0, 0, 1, 1), type: 'connector', from: { objectId: a.id, x: a.x, y: a.y }, to: { objectId: b.id, x: b.x, y: b.y }, style: 'orthogonal', stroke: '#64748b', strokeWidth: 2, arrowStart: false, arrowEnd: true, label: '', points: [], ...extra });

  s.addObjects([
    note(60, 40, 680, 60, 'The Lighthouse Keeper — novel plan', { fontSize: 32, fontFamily: 'Serif' }),
    note(60, 100, 620, 30, 'Draft 2 · structure, characters and open questions', { fontSize: 15, textColor: '#6b7280' }),

    { ...base(40, 160, 640, 324), type: 'shape', kind: 'rect', fill: 'transparent', stroke: '#94a3b8', strokeWidth: 1.5 },
    note(60, 172, 200, 24, 'ACT ONE — The arrival', { fontSize: 13, textColor: '#6b7280' }),
    mara, tomas, light,
    note(60, 362, 600, 100, 'Chapter 1 opens on the crossing — grey water, the island only a smudge. Mara counts the gulls to keep from thinking. By the time they land she has decided she will not ask about the previous keeper, which is of course the first thing she does.', { fontSize: 14, fontFamily: 'Serif' }),

    { ...base(40, 490, 300, 44), type: 'checklist', title: 'Draft 2 — this week', fontSize: 14, fontFamily: 'Inter', textColor: '#1f2430', frame: 'box', color: '#ffffff', showProgress: true,
      items: [item('Rewrite the crossing scene', true), item('Cut the flashback in ch. 3', true), item('Tomas: give him one lie per visit', false), item('Thursday 1 — the lamp oil', false, 1), item('Thursday 2 — the letter', false, 1), item('Map the 19-night cycle against the chapters', false)] },

    { ...base(370, 490, 310, 84), type: 'link', url: 'https://en.wikipedia.org/wiki/Fresnel_lens', title: 'How Fresnel lenses work', description: 'Reference for the lantern-room chapters' },
    question,
    // Connectors: magnetic ends, routed around whatever sits between them.
    connector(mara, tomas, { style: 'straight' }),
    connector(question, light, { stroke: '#8b5cf6', label: 'ch. 7' }),

    { ...base(730, 560, 300, 188), type: 'image', assetId, src: null, naturalW: 960, naturalH: 600, opacity: 1, borderWidth: 0, caption: 'Ploumanac’h at dusk — mood reference' },
    note(730, 40, 300, 24, 'SKETCHES', { fontSize: 13, textColor: '#6b7280' }),
    ...strokes,
    note(730, 500, 400, 44, 'Cover idea — pressure strokes drawn with a Huion pen, eraser on the back.', { fontSize: 13, textColor: '#6b7280' }),
  ], false);
  s.setSelection([]);
  s.setCamera({ x: 0, y: 0, zoom: 1 });
}, PHOTO);

// Hide the toast, let fonts/images settle.
await page.evaluate(() => window.__icStore.getState().setToast(null));
await page.waitForTimeout(600);

const shoot = async (name) => {
  await page.evaluate(() => window.__icStore.getState().setToast(null));
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log('✓', name);
};

// 1. Light overview with sidebar
await page.evaluate(() => window.__icStore.getState().setTheme('light'));
await page.waitForTimeout(200);
await shoot('overview-light');

// 2. Dark overview
await page.evaluate(() => window.__icStore.getState().setTheme('dark'));
await page.waitForTimeout(200);
await shoot('overview-dark');

// 3. Zoomed on the sketch (dark) with pen tool active, sidebar closed
await page.evaluate(() => { const s = window.__icStore.getState(); if (s.sidebarOpen) s.toggleSidebar(); s.setTool('pen'); s.setCamera({ x: -827, y: -60, zoom: 1.7 }); });
await page.waitForTimeout(200);
await shoot('sketch-dark');

// 4. Zoom on checklist + notes (light), checklist selected
await page.evaluate(() => { const s = window.__icStore.getState(); s.setTheme('light'); s.setTool('select'); s.setCamera({ x: -20, y: -230, zoom: 1.3 }); const cl = s.board().objects.find((o) => o.type === 'checklist'); s.setSelection([cl.id]); });
await page.waitForTimeout(200);
await shoot('plan-light');

await page.evaluate(async () => { const s = window.__icStore.getState(); if (!s.sidebarOpen) s.toggleSidebar(); s.setSelection([]); await s.platform.clearAutosave(); s.newProject(); });
await b.close();
