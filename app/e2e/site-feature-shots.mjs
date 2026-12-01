// Capture the desktop-only features for the public landing page.
// Run after starting Vite: node e2e/site-feature-shots.mjs http://localhost:5174 ../site/shots
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const BASE_URL = (process.argv[2] || 'http://localhost:5174').replace(/\/$/, '');
const OUT = process.argv[3] || '../site/shots';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

await page.addInitScript(() => {
  const entry = (name, path, isDirectory = false, size = 0) => ({ name, path, isDirectory, size, modifiedAt: Date.now() - 86400000 });
  const folders = {
    '/home/demo': [
      entry('Documents', '/home/demo/Documents', true),
      entry('Downloads', '/home/demo/Downloads', true),
      entry('Pictures', '/home/demo/Pictures', true),
    ],
    '/home/demo/Documents': [
      entry('Projects', '/home/demo/Documents/Projects', true),
      entry('Research', '/home/demo/Documents/Research', true),
      entry('meeting-notes.txt', '/home/demo/Documents/meeting-notes.txt', false, 2400),
    ],
    '/home/demo/Documents/Projects': [
      entry('Drafts', '/home/demo/Documents/Projects/Drafts', true),
      entry('Lighthouse.icanvas.json', '/home/demo/Documents/Projects/Lighthouse.icanvas.json', false, 184320),
      entry('Story outline.icanvas.json', '/home/demo/Documents/Projects/Story outline.icanvas.json', false, 93216),
      entry('reference-photo.jpg', '/home/demo/Documents/Projects/reference-photo.jpg', false, 921600),
      entry('README.txt', '/home/demo/Documents/Projects/README.txt', false, 800),
    ],
    '/home/demo/Documents/Projects/Drafts': [
      entry('Act-one.icanvas.json', '/home/demo/Documents/Projects/Drafts/Act-one.icanvas.json', false, 64000),
    ],
    '/home/demo/Documents/Research': [],
    '/home/demo/Downloads': [],
    '/home/demo/Pictures': [
      entry('coast-at-dusk.jpg', '/home/demo/Pictures/coast-at-dusk.jpg', false, 1258291),
      entry('lighthouse-sketch.png', '/home/demo/Pictures/lighthouse-sketch.png', false, 245760),
      entry('moodboard.webp', '/home/demo/Pictures/moodboard.webp', false, 768000),
      entry('image-sources.txt', '/home/demo/Pictures/image-sources.txt', false, 1600),
    ],
    '/': [entry('home', '/home', true), entry('tmp', '/tmp', true), entry('usr', '/usr', true)],
  };
  const prefs = { filePickerDirectory: '/home/demo/Documents/Projects' };
  window.icDesktop = {
    saveFile: async () => {},
    saveFileAs: async () => ({ path: null }),
    openFile: async () => null,
    readFile: async () => null,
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
    closeWindow: () => window.dispatchEvent(new Event('ic:confirm-close')),
    getSpecialFolders: async () => [
      { label: 'Home', path: '/home/demo' },
      { label: 'Documents', path: '/home/demo/Documents' },
      { label: 'Downloads', path: '/home/demo/Downloads' },
      { label: 'Pictures', path: '/home/demo/Pictures' },
      { label: 'Computer', path: '/' },
    ],
    listDirectory: async (requested, relativeTo = '') => {
      const absolute = requested.startsWith('/') ? requested : `${relativeTo || '/home/demo'}/${requested}`;
      if (!Object.hasOwn(folders, absolute)) throw new Error('Folder not found');
      const parentPath = absolute === '/' ? null : absolute.slice(0, absolute.lastIndexOf('/')) || '/';
      return { path: absolute, parentPath, entries: folders[absolute] };
    },
    createDirectory: async () => {},
    readImageFile: async (path) => ({ name: path.split('/').pop(), mime: 'image/png', dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }),
    writeDataUrl: async () => {},
  };
});

const url = `${BASE_URL}${BASE_URL.includes('?') ? '&' : '?'}nohome`;
await page.goto(url);
await page.waitForSelector('.canvas-root');
await page.waitForFunction(() => window.__icStore && window.__icStore.getState().platform.kind === 'electron');
await page.evaluate(() => {
  const s = window.__icStore.getState();
  s.newProject();
  s.renameProject('The Lighthouse Keeper');
  s.setTheme('dark');
  const base = (id, x, y, w, h) => ({ id, x, y, w, h, rotation: 0, locked: false });
  s.addObjects([
    { ...base('title', 80, 60, 620, 52), type: 'note', kind: 'text', text: 'The Lighthouse Keeper', color: '#fff', textColor: '#e5e7eb', fontSize: 32, fontFamily: 'Serif' },
    { ...base('character', 100, 180, 260, 150), type: 'note', kind: 'box', text: 'Mara Lindqvist\n\nA new keeper. One island. Nineteen nights until the light fails.', color: '#fde68a', textColor: '#1f2430', fontSize: 16, fontFamily: 'Inter' },
    { ...base('question', 410, 240, 300, 110), type: 'note', kind: 'box', text: 'Open question\n\nWho relit the lamp on the nineteenth night?', color: '#ddd6fe', textColor: '#1f2430', fontSize: 15, fontFamily: 'Inter' },
  ], false);
  s.setSelection([]);
  s.setCamera({ x: 0, y: 0, zoom: 1 });
  s.setToast(null);
});
await page.waitForTimeout(500);

const shot = async (name) => {
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`✓ ${name}.png`);
};

// File menu placement and the app-themed project picker.
await page.locator('.dropdown > button').click();
await page.waitForSelector('.dropdown-menu');
await shot('file-menu');
await page.getByRole('menuitem', { name: 'Open…' }).click();
await page.waitForSelector('.file-picker');
await page.waitForFunction(() => document.querySelector('.file-picker input[aria-label="Folder path"]')?.value === '/home/demo/Documents/Projects');
await page.locator('.file-picker .fp-entry').filter({ hasText: 'Lighthouse.icanvas.json' }).click();
await shot('file-picker');
await page.locator('.file-picker .fp-header button').click();
await page.waitForSelector('.file-picker', { state: 'detached' });

// Image browsing is filtered to supported image formats in the same themed picker.
await page.locator('button[title^="Insert image from file"]').click();
await page.waitForSelector('.file-picker');
await page.getByRole('button', { name: 'Pictures' }).click();
await page.waitForFunction(() => document.querySelector('.file-picker input[aria-label="Folder path"]')?.value === '/home/demo/Pictures');
await page.locator('.file-picker .fp-entry').filter({ hasText: 'coast-at-dusk.jpg' }).click();
await shot('image-picker');
await page.locator('.file-picker .fp-header button').click();
await page.waitForSelector('.file-picker', { state: 'detached' });

// X close control opens the existing save guard; leave it visible in the feature screenshot.
await page.locator('.close-app-btn').click();
await page.waitForSelector('#close-title');
await shot('close-guard');
await page.getByRole('button', { name: 'Cancel' }).click();
await page.waitForSelector('#close-title', { state: 'detached' });

// The Tips button surfaces shortcuts without leaving the board.
await page.locator('button[title="Tips & shortcuts"]').click();
await page.waitForSelector('.modal.tips');
await shot('tips-shortcuts');

await browser.close();
