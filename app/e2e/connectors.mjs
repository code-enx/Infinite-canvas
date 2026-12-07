import { chromium } from 'playwright';
const URL = 'http://localhost:5174';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.addInitScript(() => {
  window.__openedUrls = [];
  window.open = (url) => { window.__openedUrls.push(String(url)); return null; };
});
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
await page.click('.empty-hint .link-btn');
check('empty-canvas “more tips” link opens the tips panel', await page.isVisible('.modal.tips'));
await page.keyboard.press('Escape');
check('Escape closes tips opened from the empty-canvas hint', !(await page.$('.modal.tips')));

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
check('connector stores the specific regions grabbed on each object', c?.from.anchor?.side === 'n' && Math.abs(c.from.anchor.offset - 0.5) < 0.01 && c?.to.anchor?.side === 'n' && Math.abs(c.to.anchor.offset - 1 / 3) < 0.01, JSON.stringify([c?.from.anchor, c?.to.anchor]));
check('tool returns to select after connecting', (await S()).tool === 'select');
check('connector is selected', (await S()).selection[0] === c?.id);
check('default style is a smooth curve with tangents leaving the selected top regions', c?.style === 'curved' && c.points.length > 12 && Math.abs(c.points[1][0] - c.points[0][0]) < 1);
await page.screenshot({ path: '/tmp/shot-connected.png' });

// ---- move B down: endpoints follow
await page.evaluate(() => { const s = window.__icStore.getState(); s.commit(); s.updateObjects({ B: { y: 500, w: 240, h: 160 } }); });
o = await objs(); c = o.find((x) => x.type === 'connector');
check('endpoint follows the same relative region when its object moves and resizes', Math.abs(c.to.x - 780) < 1 && Math.abs(c.to.y - 500) < 1 && c.to.anchor?.side === 'n' && Math.abs(c.to.anchor.offset - 1 / 3) < 0.01, `to=${c.to.x},${c.to.y} anchor=${JSON.stringify(c.to.anchor)}`);
check('curve remains smooth and leaves the selected top regions', c.points.length > 12 && Math.abs(c.points[1][0] - c.points[0][0]) < 1 && c.points.every((p, i) => i === 0 || Math.hypot(p[0] - c.points[i-1][0], p[1] - c.points[i-1][1]) < 40), JSON.stringify(c.points.slice(0, 4)));
await page.evaluate(() => { const s = window.__icStore.getState(); const k = s.board().objects.find((x) => x.type === 'connector'); s.commit(); s.updateObjects({ [k.id]: { style: 'orthogonal' } }); });
o = await objs(); c = o.find((x) => x.type === 'connector');
check('angled style gives right-angle elbows', c.points.length >= 3 && c.points.every((p, i) => i === 0 || p[0] === c.points[i-1][0] || p[1] === c.points[i-1][1]));
await page.evaluate(() => { const s = window.__icStore.getState(); const k = s.board().objects.find((x) => x.type === 'connector'); s.updateObjects({ [k.id]: { style: 'curved' } }); });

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
await page.mouse.move(off.x + 700 - 15, off.y + 580, { steps: 10 }); // 15px left of B's edge, halfway down
await page.mouse.up();
o = await objs(); c = o.find((x) => x.type === 'connector');
check('dragging an endpoint to another region reattaches there', c.to.objectId === 'B' && c.to.anchor?.side === 'w' && Math.abs(c.to.anchor.offset - 0.5) < 0.01, JSON.stringify(c.to.anchor));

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

// ---- highlight marker
await page.keyboard.press('Escape');
await page.evaluate(() => { const s = window.__icStore.getState(); s.setHome(false); s.addObjects([{ id: 'H', type: 'note', kind: 'text', x: 100, y: 650, w: 300, h: 40, rotation: 0, locked: false, text: 'plain and bright words', color: '#ffffff', textColor: '#1f2937', fontSize: 16, fontFamily: 'Inter' }], false); s.setSelection(['H']); s.setEditing('H'); });
await page.waitForSelector('.note-editor');
await page.evaluate(() => { const ta = document.querySelector('.note-editor'); ta.focus(); ta.setSelectionRange(10, 16); });
await page.click('.toolbar.sub .hl-btn');
await page.waitForTimeout(60); // the button re-focuses the editor on the next frame
let H = (await objs()).find((x) => x.id === 'H');
check('Highlight button wraps the selected words with == markers', H.text === 'plain and ==bright== words', H.text);
await page.evaluate(() => { const ta = document.querySelector('.note-editor'); ta.focus(); ta.setSelectionRange(1, 1); });
await page.keyboard.press('Control+Shift+H');
H = (await objs()).find((x) => x.id === 'H');
check('Ctrl+Shift+H highlights the word under the caret', H.text === '==plain== and ==bright== words', H.text);
await page.evaluate(() => window.__icStore.getState().setEditing(null));
await page.waitForTimeout(50);
const marks = await page.$$eval('[data-oid="H"] mark.hl', (m) => m.map((e) => [e.textContent, getComputedStyle(e).backgroundColor]));
check('rendered as coloured marks when not editing', marks.length === 2 && marks[0][0] === 'plain' && marks[0][1] !== 'rgba(0, 0, 0, 0)', JSON.stringify(marks));
await page.locator('.toolbar.sub .swatch[title="Highlight colour"]').nth(1).click();
await page.evaluate(() => window.__icStore.getState().setSelection(['H']));
H = (await objs()).find((x) => x.id === 'H');
check('highlight colour swatch sets highlightColor', typeof H.highlightColor === 'string');

// ---- layout: tools on the left, options at the bottom; File menu; Tips
const stage = await (await page.$('.stage')).boundingBox();
const toolsBox = await (await page.$('.toolbar.tools')).boundingBox();
const subBox = await (await page.$('.toolbar-wrap')).boundingBox();
check('tool rail sits on the left edge of the stage, vertical', toolsBox.x - stage.x < 40 && toolsBox.height > toolsBox.width * 3, JSON.stringify(toolsBox));
check('option bars stay at the bottom centre', subBox.y + subBox.height > stage.y + stage.height - 40 && subBox.width > subBox.height * 3 && Math.abs(subBox.x + subBox.width / 2 - (stage.x + stage.width / 2)) < 4, JSON.stringify(subBox));
await page.click('.file-dropdown > button');
const fileButtonBox = await page.locator('.file-dropdown > button').boundingBox();
const fileMenuBox = await page.locator('.file-dropdown .dropdown-menu').boundingBox();
check('File dropdown is positioned below and aligned with its File button', !!fileButtonBox && !!fileMenuBox && Math.abs(fileMenuBox.x - fileButtonBox.x) < 2 && fileMenuBox.y >= fileButtonBox.y + fileButtonBox.height && fileMenuBox.y - (fileButtonBox.y + fileButtonBox.height) < 8, JSON.stringify([fileButtonBox, fileMenuBox]));
const fileMenuCorners = await page.locator('.file-dropdown .dropdown-menu').evaluate((el) => getComputedStyle(el).borderRadius);
const fileItemCorners = await page.locator('.file-dropdown .dropdown-item').first().evaluate((el) => getComputedStyle(el).borderRadius);
check('File dropdown menu and items have sharp square corners', fileMenuCorners === '0px' && fileItemCorners === '0px', `${fileMenuCorners} / ${fileItemCorners}`);
const contextMenuCorners = await page.evaluate(() => {
  const menu = document.createElement('div'); menu.className = 'context-menu';
  const item = document.createElement('button'); item.className = 'menu-item'; menu.appendChild(item); document.body.appendChild(menu);
  const corners = [getComputedStyle(menu).borderRadius, getComputedStyle(item).borderRadius]; menu.remove(); return corners;
});
check('Canvas context menus and their items have sharp square corners', contextMenuCorners[0] === '0px' && contextMenuCorners[1] === '0px', contextMenuCorners.join(' / '));
check('File dropdown lists New/Open/Recent/Save/Save as', (await page.textContent('.file-dropdown .dropdown-menu')).includes('Save as') && (await page.$$('.file-dropdown .dropdown-item')).length >= 5);
await page.click('.file-dropdown .dropdown-item:has-text("Recent projects")');
check('Recent projects… opens the start screen', await page.isVisible('.home'));
await page.keyboard.press('Escape');
await page.click('.help-dropdown > button');
check('Help dropdown opens with support actions', await page.isVisible('.help-menu'));
const helpCorners = await page.locator('.help-menu').evaluate((el) => getComputedStyle(el).borderRadius);
check('Help dropdown has sharp square corners', helpCorners === '0px', helpCorners);
const helpLabels = await page.locator('.help-menu .dropdown-item').allTextContents();
check('Help dropdown lists Tips, Website and Report an issue', helpLabels.some((x) => x.includes('Tips')) && helpLabels.some((x) => x.includes('Website')) && helpLabels.some((x) => x.includes('Report an issue')));
await page.click('.help-menu .dropdown-item:has-text("Website")');
check('Website action opens the project site', await page.evaluate(() => window.__openedUrls.at(-1)) === 'https://code-enx.github.io/Infinite-canvas/');
await page.click('.help-dropdown > button');
await page.click('.help-menu .dropdown-item:has-text("Report an issue")');
check('Report an issue action opens the GitHub issues page', await page.evaluate(() => window.__openedUrls.at(-1)) === 'https://github.com/code-enx/Infinite-canvas/issues');
await page.click('.help-dropdown > button');
await page.click('.help-menu .dropdown-item:has-text("Tips & shortcuts")');
check('Tips action in Help opens the tips card', await page.isVisible('.modal.tips'));
await page.keyboard.press('Escape');
check('Esc closes the tips card', !(await page.$('.modal.tips')));
// native-menu bridge: the same action events the Electron menu sends
await page.evaluate(() => window.dispatchEvent(new CustomEvent('ic:menu', { detail: 'tips' })));
check('menu action "tips" toggles the panel', await page.isVisible('.modal.tips'));
await page.evaluate(() => window.dispatchEvent(new CustomEvent('ic:menu', { detail: 'tips' })));

// ---- narrow window (split screen): nothing overflows the top bar
await page.setViewportSize({ width: 900, height: 600 });
await page.waitForTimeout(100);
const overflow = await page.evaluate(() => { const tb = document.querySelector('.topbar'); return tb.scrollWidth - tb.clientWidth; });
check('900px wide: top bar has no horizontal overflow', overflow <= 0, String(overflow));
const stage2 = await (await page.$('.stage')).boundingBox();
const subBox2 = await (await page.$('.toolbar.sub')).boundingBox();
const toolsBox2 = await (await page.$('.toolbar.tools')).boundingBox();
check('900px wide: bottom option bar fits inside the stage and clears the tool rail', subBox2.x >= toolsBox2.x + toolsBox2.width && subBox2.x + subBox2.width <= stage2.x + stage2.width, JSON.stringify([subBox2, toolsBox2]));
check('600px tall: tool rail still fits', toolsBox2.y >= stage2.y && toolsBox2.y + toolsBox2.height <= stage2.y + stage2.height, JSON.stringify(toolsBox2));
await page.screenshot({ path: '/tmp/shot-narrow.png' });
await page.setViewportSize({ width: 1280, height: 800 });

console.log(`\n${n - fails}/${n} checks passed`);
await browser.close();
process.exit(fails ? 1 : 0);
