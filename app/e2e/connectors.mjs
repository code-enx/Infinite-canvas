import { chromium } from 'playwright';
const URL = 'http://localhost:5174';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
let n = 0, fails = 0;
const check = (name, ok, extra = '') => { n++; if (!ok) fails++; console.log((ok ? 'PASS  ' : 'FAIL  ') + name + (extra ? '  — ' + extra : '')); };

// ---- start screen on launch
await page.goto(URL);
await page.waitForSelector('.home');
check('start screen appears at launch', await page.isVisible('.home'));
check('no Continue button on a fresh install', !(await page.$('.home-action.primary:has-text("Continue")')));
await page.screenshot({ path: '/tmp/shot-home-empty.png' });
await page.click('.home-action:has-text("New project")');
await page.waitForSelector('.canvas-root');
check('New project closes the start screen', !(await page.$('.home')));

const S = () => page.evaluate(() => { const s = window.__icStore.getState(); return { tool: s.tool, selection: s.selection, objects: s.board().objects }; });
const off = await page.evaluate(() => { const r = document.querySelector('.canvas-root').getBoundingClientRect(); return { x: r.left, y: r.top }; });
await page.evaluate(() => { const s = window.__icStore.getState(); s.setCamera({ x: 0, y: 0, zoom: 1 }); });
// two notes
await page.evaluate(() => {
  const s = window.__icStore.getState();
  s.addObjects([
    { id: 'A', type: 'note', kind: 'box', x: 100, y: 200, w: 180, h: 100, rotation: 0, locked: false, text: 'Alpha', color: '#ffffff', textColor: '#1f2937', fontSize: 16, fontFamily: 'Inter', align: 'left' },
    { id: 'B', type: 'note', kind: 'box', x: 700, y: 200, w: 180, h: 100, rotation: 0, locked: false, text: 'Beta', color: '#ffffff', textColor: '#1f2937', fontSize: 16, fontFamily: 'Inter', align: 'left' },
  ], false);
  s.setSelection([]);
});
await page.waitForTimeout(100);
const objs = async () => (await S()).objects;
check('two notes seeded', (await objs()).length === 2);

// ---- connector tool via keyboard K, drag A → B
await page.mouse.click(off.x + 500, off.y + 600); // focus canvas
await page.keyboard.press('k');
check('K selects the connector tool', (await S()).tool === 'connector');
await page.mouse.move(off.x + 190, off.y + 250);
await page.mouse.down();
await page.mouse.move(off.x + 400, off.y + 260, { steps: 8 });
await page.mouse.move(off.x + 760, off.y + 240, { steps: 8 });
await page.waitForTimeout(50);
check('target highlighted while hovering', !!(await page.$('.obj.is-snap-target')));
await page.screenshot({ path: '/tmp/shot-connect-drag.png' });
await page.mouse.up();
let o = await objs();
let c = o.find((x) => x.type === 'connector');
check('connector created and attached A→B', !!c && c.from.objectId === 'A' && c.to.objectId === 'B', JSON.stringify(c?.points));
check('tool returns to select after connecting', (await S()).tool === 'select');
check('connector is selected', (await S()).selection[0] === c?.id);
check('straight run → 2 points', c?.points.length === 2);
await page.screenshot({ path: '/tmp/shot-connected.png' });

// ---- move B down: endpoints follow
await page.evaluate(() => { const s = window.__icStore.getState(); s.commit(); s.updateObjects({ B: { y: 500 } }); });
o = await objs(); c = o.find((x) => x.type === 'connector');
check('endpoint follows moved object', c.to.y > 480 && c.to.x <= 700, `to=${c.to.x},${c.to.y}`);
check('orthogonal bends appear', c.points.length >= 3 && c.points.every((p, i) => i === 0 || p[0] === c.points[i-1][0] || p[1] === c.points[i-1][1]));

// ---- drop an obstacle on the line: route avoids it
await page.evaluate(() => { const s = window.__icStore.getState(); s.commit(); s.addObjects([{ id: 'X', type: 'shape', shape: 'rect', x: 420, y: 150, w: 120, h: 300, rotation: 0, locked: false, stroke: '#ef4444', strokeWidth: 2, fill: '#ef444433' }], false); });
o = await objs(); c = o.find((x) => x.type === 'connector');
const crosses = c.points.some((p, i) => { if (!i) return false; const q = c.points[i-1]; for (let t = 0; t <= 1; t += 0.02) { const x = q[0] + (p[0]-q[0])*t, y = q[1] + (p[1]-q[1])*t; if (x > 420 && x < 540 && y > 150 && y < 450) return true; } return false; });
check('route avoids an obstacle dropped on the line', !crosses, JSON.stringify(c.points));
await page.screenshot({ path: '/tmp/shot-obstacle.png' });

// ---- drag the "to" endpoint handle off B into empty space → free end
await page.evaluate(() => { const s = window.__icStore.getState(); s.setSelection(s.board().objects.filter((x) => x.type === 'connector').map((x) => x.id)); });
await page.waitForTimeout(50);
const h = await page.$('[data-handle="to"]');
check('endpoint handles rendered when selected', !!h);
const hb = await h.boundingBox();
await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.mouse.down();
await page.mouse.move(off.x + 950, off.y + 420, { steps: 10 });
await page.mouse.up();
o = await objs(); c = o.find((x) => x.type === 'connector');
check('dragging the end into empty space frees it', c.to.objectId === null && Math.abs(c.to.x - 950) < 2, `${c.to.objectId} ${c.to.x},${c.to.y}`);
// drag it back onto B (snap from ~20px outside)
const h2 = await (await page.$('[data-handle="to"]')).boundingBox();
await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
await page.mouse.down();
await page.mouse.move(off.x + 700 - 15, off.y + 550, { steps: 10 }); // 15px left of B's edge
await page.mouse.up();
o = await objs(); c = o.find((x) => x.type === 'connector');
check('dropping near an object snaps onto it (magnetic)', c.to.objectId === 'B');

// ---- undo restores free end
await page.keyboard.press('Control+z');
o = await objs(); c = o.find((x) => x.type === 'connector');
check('undo reverts the re-attach', c.to.objectId === null);
await page.keyboard.press('Control+Shift+z');

// ---- delete B → connector detaches, not deleted
await page.evaluate(() => window.__icStore.getState().deleteObjects(['B']));
o = await objs(); c = o.find((x) => x.type === 'connector');
check('deleting the target detaches the connector (kept)', !!c && c.to.objectId === null);

// ---- duplicate A + connector together
await page.evaluate(() => { const s = window.__icStore.getState(); s.setSelection(['A', s.board().objects.find((x) => x.type === 'connector').id]); s.duplicateSelection(); });
o = await objs();
const cs = o.filter((x) => x.type === 'connector');
const copyA = o.find((x) => x.type === 'note' && x.id !== 'A');
check('duplicate re-points the copied connector at the copied note', cs.length === 2 && cs.some((k) => k.from.objectId === copyA?.id));
await page.evaluate(() => { const s = window.__icStore.getState(); s.deleteObjects(s.selection); });

// ---- Remove button in sub-toolbar
await page.evaluate(() => { const s = window.__icStore.getState(); s.setSelection([s.board().objects.find((x) => x.type === 'connector').id]); });
await page.waitForTimeout(50);
check('connector sub-toolbar shown', await page.isVisible('.toolbar.sub[aria-label="Connector options"]'));
await page.click('.toolbar.sub button:has-text("Remove")');
check('Remove button deletes the connector', !(await objs()).some((x) => x.type === 'connector'));
await page.keyboard.press('Control+z');
check('undo brings it back', (await objs()).some((x) => x.type === 'connector'));

// ---- click the line itself selects it; Delete key removes it
await page.evaluate(() => window.__icStore.getState().setSelection([]));
o = await objs(); c = o.find((x) => x.type === 'connector');
const mid = c.points[Math.floor(c.points.length / 2) - 1]; const mid2 = c.points[Math.floor(c.points.length / 2)];
await page.mouse.click(off.x + (mid[0] + mid2[0]) / 2, off.y + (mid[1] + mid2[1]) / 2);
check('clicking the thin line selects the connector', (await S()).selection[0] === c.id);
await page.keyboard.press('Delete');
check('Delete key removes it', !(await objs()).some((x) => x.type === 'connector'));
await page.keyboard.press('Control+z');

// ---- eraser removes connectors
await page.keyboard.press('e');
o = await objs(); c = o.find((x) => x.type === 'connector');
await page.mouse.move(off.x + (mid[0] + mid2[0]) / 2 - 30, off.y + (mid[1] + mid2[1]) / 2);
await page.mouse.down();
await page.mouse.move(off.x + (mid[0] + mid2[0]) / 2 + 30, off.y + (mid[1] + mid2[1]) / 2, { steps: 6 });
await page.mouse.up();
check('eraser removes connectors', !(await objs()).some((x) => x.type === 'connector'));
await page.keyboard.press('v');

// ---- free-floating connector (from empty space to object)
await page.keyboard.press('k');
await page.mouse.move(off.x + 60, off.y + 60);
await page.mouse.down();
await page.mouse.move(off.x + 150, off.y + 210, { steps: 10 });
await page.mouse.up();
o = await objs(); c = o.find((x) => x.type === 'connector');
check('connector from empty space attaches only its end', !!c && c.from.objectId === null && c.to.objectId === 'A');
// a click without drag creates nothing
await page.keyboard.press('k');
await page.mouse.click(off.x + 1000, off.y + 100);
check('plain click with the tool creates nothing', (await objs()).filter((x) => x.type === 'connector').length === 1);

// ---- save/load round trip via autosave + recents + start screen
await page.evaluate(async () => { const s = window.__icStore.getState(); s.renameProject('Connector demo'); });
await page.waitForTimeout(1200);
await page.evaluate(() => { const s = window.__icStore.getState(); s.rememberRecent('/home/enx/Projects/demo.icanvas.json', s.project); s.rememberRecent('/home/enx/Projects/older.icanvas.json', { ...s.project, name: 'Older board' }); });
await page.reload();
await page.waitForSelector('.home');
check('start screen on relaunch offers Continue with restored autosave', await page.isVisible('.home-action.primary:has-text("Continue")'));
check('recent list persisted across reload', (await page.$$('.recent-list li')).length === 2);
const recentText = await page.textContent('.recent-list');
check('recent list shows names + folder, newest first', recentText.includes('Connector demo') && recentText.includes('/home/enx/Projects') && (await page.textContent('.recent-list li:first-child')).includes('Older board'));
await page.screenshot({ path: '/tmp/shot-home.png' });
await page.hover('.recent-list li:last-child');
await page.click('.recent-list li:last-child .recent-remove');
check('remove entry works', (await page.$$('.recent-list li')).length === 1);
page.once('dialog', (d) => d.accept());
await page.click('.recent-list li:first-child');
await page.waitForTimeout(200);
check('missing file → offers to forget → entry removed', (await page.$$('.recent-list li')).length === 0);
await page.keyboard.press('Escape');
check('Esc continues to the restored board', !(await page.$('.home')));
check('restored board still has the connector', (await objs()).some((x) => x.type === 'connector' && x.to.objectId === 'A'));
await page.click('button[title^="Start screen"]');
check('Home button reopens the start screen', await page.isVisible('.home'));

console.log(`\n${n - fails}/${n} checks passed`);
await browser.close();
process.exit(fails ? 1 : 0);
