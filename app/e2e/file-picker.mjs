import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const BASE_URL = process.argv[2] || 'http://localhost:5174';
const png = readFileSync(new globalThis.URL('../../desktop/icons/32x32.png', import.meta.url)).toString('base64');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const results = [];
const check = (name, ok, extra = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ` — ${extra}` : ''}`);
};

await page.addInitScript((imageBase64) => {
  const folders = {
    '/home/demo': [
      { name: 'Documents', path: '/home/demo/Documents', isDirectory: true, size: 0, modifiedAt: 0 },
      { name: 'Downloads', path: '/home/demo/Downloads', isDirectory: true, size: 0, modifiedAt: 0 },
      { name: 'Pictures', path: '/home/demo/Pictures', isDirectory: true, size: 0, modifiedAt: 0 },
    ],
    '/home/demo/Documents': [
      { name: 'board.icanvas.json', path: '/home/demo/Documents/board.icanvas.json', isDirectory: false, size: 1500, modifiedAt: Date.now() },
      { name: 'notes.txt', path: '/home/demo/Documents/notes.txt', isDirectory: false, size: 120, modifiedAt: Date.now() },
    ],
    '/home/demo/Downloads': [],
    '/home/demo/Pictures': [
      { name: 'canvas-icon.png', path: '/home/demo/Pictures/canvas-icon.png', isDirectory: false, size: 2000, modifiedAt: Date.now() },
      { name: 'not-an-image.txt', path: '/home/demo/Pictures/not-an-image.txt', isDirectory: false, size: 40, modifiedAt: Date.now() },
    ],
  };
  const prefs = { filePickerDirectory: '/home/demo/Documents' };
  window.__testSaved = [];
  window.__testImagesSaved = [];
  window.icDesktop = {
    saveFile: async (path, contents) => window.__testSaved.push({ path, contents }),
    saveFileAs: async () => ({ path: null }),
    openFile: async () => null,
    readFile: async (path) => path.endsWith('.json') ? JSON.stringify(window.__icStore.getState().project) : null,
    writeAutosave: async () => {},
    readAutosave: async () => null,
    clearAutosave: async () => {},
    getPref: async (key) => prefs[key] ?? null,
    setPref: async (key, value) => { prefs[key] = value; },
    openExternal: async () => {},
    fetchImage: async () => null,
    exportDataUrl: async () => {},
    setDirty: () => {},
    saveDone: () => {},
    closeDecision: () => {},
    closeWindow: () => {},
    getSpecialFolders: async () => [
      { label: 'Home', path: '/home/demo' },
      { label: 'Documents', path: '/home/demo/Documents' },
      { label: 'Downloads', path: '/home/demo/Downloads' },
      { label: 'Pictures', path: '/home/demo/Pictures' },
      { label: 'Computer', path: '/' },
    ],
    listDirectory: async (path, relativeTo) => {
      const absolute = path.startsWith('/') ? path : `${relativeTo || '/home/demo'}/${path}`;
      if (!(absolute in folders)) throw new Error('Folder not found');
      return { path: absolute, parentPath: absolute === '/' ? null : absolute.slice(0, absolute.lastIndexOf('/')) || '/', entries: folders[absolute] };
    },
    createDirectory: async (parent, name) => {
      const path = `${parent}/${name}`;
      folders[path] = [];
      folders[parent].push({ name, path, isDirectory: true, size: 0, modifiedAt: Date.now() });
    },
    readImageFile: async (path) => ({ name: path.split('/').pop(), mime: 'image/png', dataUrl: `data:image/png;base64,${imageBase64}` }),
    writeDataUrl: async (path, dataUrl) => window.__testImagesSaved.push({ path, dataUrl }),
  };
}, png);

page.on('dialog', (dialog) => void dialog.accept());
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(`${BASE_URL}/?nohome`);
await page.waitForSelector('.canvas-root');
await page.waitForFunction(() => window.__icStore && window.__icStore.getState().platform.kind === 'electron');

// Image import must use the themed picker and support image filtering/selection.
await page.click('button[title^="Insert image from file"]');
await page.waitForSelector('.file-picker');
check('image button opens the in-app themed file picker', await page.isVisible('.file-picker'));
check('picker starts in the remembered folder', await page.locator('input[aria-label="Folder path"]').inputValue() === '/home/demo/Documents');
await page.getByRole('button', { name: 'Pictures' }).click();
check('image picker filters out non-image files', await page.locator('.fp-entry').count() === 1 && await page.locator('.fp-entry').innerText().then((t) => t.includes('canvas-icon.png')));
await page.locator('.fp-entry').click();
await page.locator('.fp-actions .primary').click();
await page.waitForFunction(() => window.__icStore.getState().board().objects.some((o) => o.type === 'image'));
check('selected image is added to the board', await page.evaluate(() => window.__icStore.getState().board().objects.some((o) => o.type === 'image')));

// Export original image also uses the themed picker and writes to the selected path.
await page.locator('.obj-image').first().click({ button: 'right', position: { x: 8, y: 8 } });
await page.getByRole('menuitem', { name: 'Export original image…' }).click();
await page.waitForSelector('.file-picker');
check('image export opens the themed save picker', await page.locator('#file-picker-title').innerText() === 'Export an image');
check('image export starts in the last-used folder', await page.locator('input[aria-label="Folder path"]').inputValue() === '/home/demo/Pictures');
await page.locator('.fp-filename input').fill('roundtrip.png');
await page.locator('.fp-actions .primary').click();
await page.waitForSelector('.file-picker', { state: 'detached' });
check('image export writes the original image data to the chosen path', await page.evaluate(() => window.__testImagesSaved.at(-1)?.path === '/home/demo/Pictures/roundtrip.png' && window.__testImagesSaved.at(-1)?.dataUrl.startsWith('data:image/png;base64,')));

// Save As remains inside the app theme and remembers the last visited directory.
await page.click('.file-dropdown > button');
await page.click('.file-dropdown .dropdown-item:has-text("Save as")');
await page.waitForSelector('.file-picker');
check('Save As opens the themed picker in the last used folder', await page.locator('input[aria-label="Folder path"]').inputValue() === '/home/demo/Pictures');
await page.locator('.fp-filename input').fill('My board');
await page.locator('.fp-actions .primary').click();
await page.waitForSelector('.file-picker', { state: 'detached' });
const saved = await page.evaluate(() => window.__testSaved.at(-1)?.path);
check('Save As writes the project to the chosen path with the project extension', saved === '/home/demo/Pictures/My board.icanvas.json', String(saved));

// Open uses the same custom browser rather than Electron's native dialog.
await page.click('.file-dropdown > button');
await page.click('.file-dropdown .dropdown-item:has-text("Open…")');
await page.waitForSelector('.file-picker');
await page.getByRole('button', { name: 'Documents' }).click();
check('Open filters to project JSON files', await page.locator('.fp-entry').count() === 1 && (await page.locator('.fp-entry').innerText()).includes('board.icanvas.json'));
await page.locator('.fp-entry').click();
await page.locator('.fp-actions .primary').click();
await page.waitForSelector('.file-picker', { state: 'detached' });
check('selected project opens from its filesystem path', await page.evaluate(() => window.__icStore.getState().location === '/home/demo/Documents/board.icanvas.json'));

console.log(`\n${results.filter((r) => r.ok).length}/${results.length} file-picker checks passed`);
await browser.close();
if (results.some((r) => !r.ok)) process.exitCode = 1;
