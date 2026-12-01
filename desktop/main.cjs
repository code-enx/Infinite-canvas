/* eslint-disable @typescript-eslint/no-require-imports */
/**
 * Electron main process for Infinite Canvas.
 *
 * Responsibilities (deliberately small — all application logic lives in ../app):
 *   - create the window and load the built frontend (or the Vite dev server with --dev)
 *   - native file dialogs
 *   - crash-safe file writes (temp file + fsync + rename, with rotating .bak copies)
 *   - autosave + preferences under the XDG user-data directory
 *   - open external links in the default browser
 *
 * Linux stylus note: Chromium delivers real pen PointerEvents (pressure, tilt,
 * eraser) through X11/XWayland. Native Wayland (ozone-platform=wayland) has
 * historically NOT delivered pen pressure, so we do not opt into it by default.
 * Users on Wayland desktops run through XWayland automatically. See docs/01.
 */
const { app, BrowserWindow, dialog, ipcMain, shell, Menu, net } = require('electron');
const fs = require('node:fs/promises');
const fssync = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const isDev = process.argv.includes('--dev');
const DEV_URL = process.env.IC_DEV_URL || 'http://localhost:5173';

// Keep X11 as the default on Linux for reliable tablet input (see note above).
if (process.platform === 'linux' && !process.argv.some((a) => a.startsWith('--ozone-platform'))) {
  app.commandLine.appendSwitch('ozone-platform', 'x11');
}
// Stable WM_CLASS / app-id ("infinite-canvas") so .desktop StartupWMClass, taskbar grouping and
// compositor window rules (opacity, workspace…) can target the window. Without this Chromium
// derives "infinite canvas" (with a space) from the product name.
if (process.platform === 'linux') {
  // setName() also changes the default userData folder → pin it so existing data stays where
  // SETUP.md documents it (~/.config/Infinite Canvas).
  const userDataDir = path.join(app.getPath('appData'), 'Infinite Canvas');
  app.setName('infinite-canvas');
  app.setPath('userData', userDataDir);
  app.setDesktopName('infinite-canvas.desktop');
}

const userData = () => app.getPath('userData');
const autosavePath = () => path.join(userData(), 'autosave.icanvas.json');
const prefsPath = () => path.join(userData(), 'prefs.json');
const BACKUP_COUNT = 3;

/** Atomic write: write to a temp file in the same directory, fsync, then rename over the target. */
async function atomicWrite(target, contents) {
  const dir = path.dirname(target);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(target)}.tmp-${process.pid}-${randomUUID()}`);
  const fh = await fs.open(tmp, 'w');
  try {
    await fh.writeFile(contents, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  await fs.rename(tmp, target);
}

/** Rotate target -> target.bak1 -> .bak2 -> .bak3 before overwriting a user's project file. */
async function rotateBackups(target) {
  if (!fssync.existsSync(target)) return;
  for (let i = BACKUP_COUNT - 1; i >= 1; i--) {
    const from = `${target}.bak${i}`;
    if (fssync.existsSync(from)) await fs.rename(from, `${target}.bak${i + 1}`);
  }
  await fs.copyFile(target, `${target}.bak1`);
}

async function readPrefs() {
  try {
    return JSON.parse(await fs.readFile(prefsPath(), 'utf8'));
  } catch {
    return {};
  }
}

let prefsWriteQueue = Promise.resolve();

const WEBSITE_URL = 'https://code-enx.github.io/Infinite-canvas/';
const ISSUES_URL = 'https://github.com/code-enx/Infinite-canvas/issues';

async function openExternalUrl(url) {
  let target;
  try { target = new URL(url); } catch { throw new Error('The link is not a valid URL.'); }
  if (target.protocol === 'mailto:') { await shell.openExternal(target.href); return; }
  if (target.protocol !== 'https:' && target.protocol !== 'http:') throw new Error('Only web links can be opened externally.');

  // Electron's Linux shell helper can fail silently on minimal desktops without a registered
  // default browser. Try the desktop-standard launcher explicitly, then fall back to Electron.
  if (process.platform === 'linux') {
    try {
      await new Promise((resolve, reject) => {
        const child = spawn('xdg-open', [target.href], { stdio: 'ignore' });
        child.once('error', reject);
        child.once('close', (code) => code === 0 ? resolve() : reject(new Error(`xdg-open exited with status ${code}`)));
      });
      return;
    } catch (xdgError) {
      try { await shell.openExternal(target.href); return; }
      catch (shellError) {
        throw new Error(`Could not launch the system browser. ${String(shellError?.message ?? xdgError)}`);
      }
    }
  }
  await shell.openExternal(target.href);
}

function openExternalFromMenu(url) {
  void openExternalUrl(url).catch((error) => {
    const message = `${url}\n\n${String(error?.message ?? error)}\n\nCheck that a default browser is installed and configured.`;
    console.error(`[external-link] ${message}`);
    dialog.showErrorBox('Could not open link', message);
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 500,
    title: 'Infinite Canvas',
    backgroundColor: '#f6f7f9',
    icon: path.join(__dirname, 'icons', '512x512.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  // Local-fonts API (Milestone 3 font picker) needs this permission granted.
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => permission === 'local-fonts');
  win.webContents.session.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'local-fonts'));

  // Any navigation away from the app or window.open goes to the system browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(DEV_URL) && !url.startsWith('file:')) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  if (isDev) {
    win.loadURL(DEV_URL);
  } else {
    // Packaged: electron-builder copies app/dist → <resources>/app. Unpackaged (`npm run start:prod`):
    // use the sibling ../app/dist produced by `npm run build`.
    const builtIndex = app.isPackaged
      ? path.join(process.resourcesPath, 'app', 'index.html')
      : path.join(__dirname, '..', 'app', 'dist', 'index.html');
    if (!fssync.existsSync(builtIndex)) {
      dialog.showErrorBox(
        'Infinite Canvas is not built yet',
        `Could not find ${builtIndex}\n\nRun "npm run build" inside the app/ folder (or "./run.sh" in the project root), then start again.`,
      );
      app.quit();
      return;
    }
    win.loadFile(builtIndex, process.env.IC_SMOKE_TYPE ? { query: { nohome: '1' } } : undefined);
  }

  // Headless verification hook (CI / e2e): IC_SCREENSHOT=/path.png captures the window after
  // load and quits. Has no effect unless the variable is set.
  if (process.env.IC_SCREENSHOT) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        if (process.env.IC_SMOKE_TYPE) {
          // Simulate a user: double-click the canvas and type, so autosave/prefs IPC gets exercised.
          const [w, h] = win.getContentSize();
          const x = Math.round(w * 0.6), y = Math.round(h * 0.5);
          for (const type of ['mouseDown', 'mouseUp', 'mouseDown', 'mouseUp']) win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: type === 'mouseDown' ? 2 : 1 });
          await new Promise((r) => setTimeout(r, 300));
          for (const ch of process.env.IC_SMOKE_TYPE) win.webContents.sendInputEvent({ type: 'char', keyCode: ch });
          await new Promise((r) => setTimeout(r, 2500));
        }
        if (process.env.IC_SMOKE_EVAL) {
          // Run a snippet in the page (e.g. click a recent project) and give it time to settle.
          const out = await win.webContents.executeJavaScript(process.env.IC_SMOKE_EVAL).catch((e) => `error: ${e}`);
          await new Promise((r) => setTimeout(r, 1500));
          console.log('[test] eval →', JSON.stringify(out));
          console.log('[test] state →', await win.webContents.executeJavaScript('(() => { try { const s = window.__icStore.getState(); return JSON.stringify({ name: s.project.name, location: s.location, objects: s.board().objects.length, home: s.showHome, recents: s.recents.map((r) => r.location) }); } catch (e) { return "no store hook (production build): " + document.title + " / " + (document.querySelector(".home") ? "home" : "board"); } })()').catch((e) => `error: ${e}`));
        }
        const img = await win.webContents.capturePage();
        await fs.writeFile(process.env.IC_SCREENSHOT, img.toPNG());
        if (process.env.IC_TEST_CLOSE) {
          // Exercise the real close path (dialog etc.) instead of exiting hard.
          win.on('closed', () => console.log('[test] window closed'));
          app.on('will-quit', () => console.log('[test] app quitting'));
          console.log('[test] requesting close');
          win.close();
          return;
        }
        app.exit(0);
      }, 1500);
    });
  }

  // ---- opt out of compositor transparency (picom inactive-opacity / opacity rules) ----------
  // Compositors honour _NET_WM_WINDOW_OPACITY set by the window itself. Best effort via xprop
  // (x11-utils); silently skipped when unavailable or not on X11.
  win.once('show', () => setWindowOpaque(win));
  win.webContents.once('did-finish-load', () => setWindowOpaque(win));

  // ---- closing ------------------------------------------------------------------------------
  // The renderer tells us whether there are unsaved changes (app:set-dirty). On close we ask
  // with a native dialog; "Save" round-trips through the renderer (which may open Save As).
  // Note: a web-style `beforeunload` guard would silently *cancel* the close in Electron and
  // make the window unclosable — never use it here.
  let dirty = false;
  let closing = false;
  ipcMain.on('app:set-dirty', (_e, v) => { dirty = !!v; });
  const finishClose = () => {
    closing = true;
    win.webContents.send('app:before-close'); // flush autosave
    setTimeout(() => win.close(), 300);
  };
  let asking = false;
  win.on('close', (e) => {
    if (closing) return;
    e.preventDefault();
    if (!dirty) return finishClose();
    if (asking) { win.webContents.send('app:confirm-close'); return; } // re-focus the in-app prompt
    asking = true;
    // The prompt is rendered INSIDE the window (renderer), not as a native dialog: tiling Wayland
    // compositors (MangoWC, Hyprland, Sway…) can place a separate GTK dialog out of sight.
    ipcMain.once('app:close-decision', (_e, decision) => {
      asking = false;
      if (decision === 'discard') return finishClose();
      if (decision === 'save') {
        ipcMain.once('app:save-done', (_e2, ok) => { if (ok) finishClose(); });
        win.webContents.send('app:request-save');
      }
      // 'cancel' → nothing
    });
    win.webContents.send('app:confirm-close');
  });
  return win;
}

function setWindowOpaque(win) {
  if (process.platform !== 'linux' || win.isDestroyed()) return;
  try {
    const handle = win.getNativeWindowHandle();
    if (!handle || handle.length < 4) return;
    const xid = '0x' + handle.readUInt32LE(0).toString(16);
    const { execFile } = require('node:child_process');
    execFile('xprop', ['-id', xid, '-f', '_NET_WM_WINDOW_OPACITY', '32c', '-set', '_NET_WM_WINDOW_OPACITY', '0xffffffff'], () => {});
  } catch { /* not X11 / no xprop */ }
}

// Application menu. Actions are forwarded to the renderer (which owns the document); shortcuts
// are shown but not registered here so the in-app key handling stays the single source of truth.
function buildMenu() {
  // The renderer has its own anchored File/Help menus. On Linux, the native Electron menubar
  // duplicates those controls and some compositors display its popup detached from the window.
  // Remove it so users get one consistent, correctly positioned in-app menu.
  if (process.platform === 'linux') {
    Menu.setApplicationMenu(null);
    return;
  }

  const send = (action) => () => {
    const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
    if (w) w.webContents.send('menu:action', action);
  };
  const item = (label, action, accelerator) => ({ label, accelerator, registerAccelerator: false, click: send(action) });
  const template = [
    {
      label: 'File',
      submenu: [
        item('New Project', 'new', 'CmdOrCtrl+N'),
        item('Open…', 'open', 'CmdOrCtrl+O'),
        item('Recent Projects…', 'recent'),
        { type: 'separator' },
        item('Save', 'save', 'CmdOrCtrl+S'),
        item('Save As…', 'saveAs', 'CmdOrCtrl+Shift+S'),
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    {
      label: 'View',
      submenu: [
        item('Zoom In', 'zoomIn', 'CmdOrCtrl+='),
        item('Zoom Out', 'zoomOut', 'CmdOrCtrl+-'),
        item('Reset Zoom', 'zoomReset', 'CmdOrCtrl+0'),
        item('Fit Everything', 'zoomFit', 'Shift+1'),
        { type: 'separator' },
        item('Boards Panel', 'sidebar', 'CmdOrCtrl+B'),
        item('Toggle Dark Mode', 'theme'),
        item('Pen Diagnostics', 'pen'),
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'reload' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        item('Tips & Shortcuts', 'tips'),
        { type: 'separator' },
        { label: 'Website', click: () => openExternalFromMenu(WEBSITE_URL) },
        { label: 'Report an Issue', click: () => openExternalFromMenu(ISSUES_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---- IPC -------------------------------------------------------------------
ipcMain.on('app:close-window', (e) => {
  // Go through BrowserWindow.close() so the existing save-before-close guard still runs.
  BrowserWindow.fromWebContents(e.sender)?.close();
});

ipcMain.handle('fs:specialFolders', async () => {
  const candidates = [
    { label: 'Home', path: app.getPath('home') },
    { label: 'Documents', path: app.getPath('documents') },
    { label: 'Downloads', path: app.getPath('downloads') },
    { label: 'Pictures', path: app.getPath('pictures') },
    { label: 'Computer', path: path.parse(app.getPath('home')).root },
  ];
  const seen = new Set();
  return candidates.filter((folder) => {
    if (seen.has(folder.path) || !fssync.existsSync(folder.path)) return false;
    seen.add(folder.path);
    try { return fssync.statSync(folder.path).isDirectory(); } catch { return false; }
  });
});

ipcMain.handle('fs:listDirectory', async (_e, directory, relativeTo) => {
  if (typeof directory !== 'string' || !directory.trim()) throw new Error('Folder path is empty');
  const home = app.getPath('home');
  let requested = directory.trim();
  if (requested === '~') requested = home;
  else if (requested.startsWith(`~${path.sep}`)) requested = path.join(home, requested.slice(2));
  let base = typeof relativeTo === 'string' && relativeTo ? relativeTo : home;
  if (base === '~') base = home;
  const absolute = path.resolve(base, requested);
  const children = await fs.readdir(absolute, { withFileTypes: true });
  const entries = [];
  for (const child of children) {
    const fullPath = path.join(absolute, child.name);
    try {
      const stat = await fs.stat(fullPath); // follows directory symlinks, like a normal file browser
      if (!stat.isDirectory() && !stat.isFile()) continue;
      entries.push({ name: child.name, path: fullPath, isDirectory: stat.isDirectory(), size: stat.isFile() ? stat.size : 0, modifiedAt: stat.mtimeMs });
    } catch {
      // Skip broken links and entries the user cannot stat; the rest of the folder remains usable.
    }
  }
  entries.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return { path: absolute, parentPath: path.dirname(absolute) === absolute ? null : path.dirname(absolute), entries };
});

ipcMain.handle('fs:createDirectory', async (_e, parentPath, name) => {
  if (typeof parentPath !== 'string' || typeof name !== 'string' || !name.trim() || name.trim() === '.' || name.trim() === '..' || name.includes('/') || name.includes(String.fromCharCode(92))) throw new Error('Invalid folder name');
  const destination = path.join(path.resolve(parentPath), name.trim());
  await fs.mkdir(destination);
});

ipcMain.handle('fs:readImageFile', async (_e, filePath) => {
  if (typeof filePath !== 'string') throw new Error('Invalid image path');
  const mimeByExtension = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.gif': 'image/gif', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif',
  };
  const absolute = path.resolve(filePath);
  const mime = mimeByExtension[path.extname(absolute).toLowerCase()];
  if (!mime) throw new Error('Unsupported image format');
  const stat = await fs.stat(absolute);
  if (!stat.isFile()) throw new Error('Selected image is not a file');
  if (stat.size > 50 * 1024 * 1024) throw new Error('Images must be 50 MB or smaller');
  const contents = await fs.readFile(absolute);
  return { name: path.basename(absolute), mime, dataUrl: `data:${mime};base64,${contents.toString('base64')}` };
});

ipcMain.handle('fs:writeDataUrl', async (_e, filePath, dataUrl) => {
  if (typeof filePath !== 'string' || typeof dataUrl !== 'string') throw new Error('Invalid image save request');
  const absolute = path.resolve(filePath);
  const mimeByExtension = {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
    '.gif': 'image/gif', '.svg': 'image/svg+xml', '.bmp': 'image/bmp', '.avif': 'image/avif',
  };
  const mime = mimeByExtension[path.extname(absolute).toLowerCase()];
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i.exec(dataUrl);
  if (!mime || !match || match[1].toLowerCase() !== mime) throw new Error('Image format does not match the file extension');
  const contents = Buffer.from(match[2], 'base64');
  if (contents.length > 50 * 1024 * 1024) throw new Error('Images must be 50 MB or smaller');
  await fs.writeFile(absolute, contents);
});

ipcMain.handle('fs:saveFile', async (_e, filePath, contents) => {
  if (typeof filePath !== 'string' || typeof contents !== 'string') throw new Error('bad args');
  await rotateBackups(filePath);
  await atomicWrite(filePath, contents);
});

ipcMain.handle('fs:saveFileAs', async (e, contents, suggestedName) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, {
    title: 'Save project',
    defaultPath: path.join(app.getPath('documents'), suggestedName || 'project.icanvas.json'),
    filters: [{ name: 'Infinite Canvas project', extensions: ['json'] }],
  });
  if (r.canceled || !r.filePath) return { path: null };
  await rotateBackups(r.filePath);
  await atomicWrite(r.filePath, contents);
  return { path: r.filePath };
});

ipcMain.handle('fs:openFile', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, {
    title: 'Open project',
    properties: ['openFile'],
    filters: [
      { name: 'Infinite Canvas project', extensions: ['json'] },
      { name: 'All files', extensions: ['*'] },
    ],
  });
  if (r.canceled || r.filePaths.length === 0) return null;
  const p = r.filePaths[0];
  return { path: p, contents: await fs.readFile(p, 'utf8') };
});

ipcMain.handle('fs:readFile', async (_e, filePath) => {
  // Recent projects: only project files, and only if they still exist.
  if (typeof filePath !== 'string' || !/\.json$/i.test(filePath)) return null;
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch {
    return null;
  }
});
ipcMain.handle('autosave:write', async (_e, contents) => atomicWrite(autosavePath(), contents));
ipcMain.handle('autosave:read', async () => {
  try {
    return await fs.readFile(autosavePath(), 'utf8');
  } catch {
    return null;
  }
});
ipcMain.handle('autosave:clear', async () => {
  try {
    await fs.unlink(autosavePath());
  } catch {
    /* nothing to clear */
  }
});

ipcMain.handle('prefs:get', async (_e, key) => (await readPrefs())[key]);
ipcMain.handle('prefs:set', (_e, key, value) => {
  const write = prefsWriteQueue.then(async () => {
    const prefs = await readPrefs();
    prefs[key] = value;
    await atomicWrite(prefsPath(), JSON.stringify(prefs, null, 2));
  });
  // Keep the queue usable after a failed write while still reporting the current failure to IPC.
  prefsWriteQueue = write.catch(() => {});
  return write;
});

ipcMain.handle('shell:openExternal', async (_e, url) => {
  if (typeof url !== 'string') throw new Error('A link URL is required.');
  await openExternalUrl(url);
});

// Download an image for "drag from website" (the renderer may be blocked by CORS; main is not).
ipcMain.handle('net:fetchImage', async (_e, url) => {
  if (typeof url !== 'string' || !/^https?:/i.test(url)) return null;
  try {
    const res = await net.fetch(url, { headers: { Accept: 'image/*' } });
    if (!res.ok) return null;
    const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
    if (!mime.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 50 * 1024 * 1024) return null;
    return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, mime };
  } catch {
    return null;
  }
});

ipcMain.handle('fs:exportDataUrl', async (e, dataUrl, suggestedName) => {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return;
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { title: 'Export image', defaultPath: path.join(app.getPath('pictures'), suggestedName || 'image') });
  if (r.canceled || !r.filePath) return;
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  await fs.writeFile(r.filePath, Buffer.from(base64, 'base64'));
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});
app.on('window-all-closed', () => app.quit());
