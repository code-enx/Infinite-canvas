# Infinite Canvas — Setup Guide

You need a terminal and an internet connection for the first install only; after that the app works
fully offline.

---

## Fastest route — use it as a local desktop app

### Option A: the portable desktop app (recommended — a real app window, nothing to install)

`InfiniteCanvas-0.1.0-linux-x64.tar.gz` (103 MB) is the full Electron desktop app as a plain folder:
no FUSE, no Node.js, no browser, no root.

```bash
mkdir -p ~/Applications && cd ~/Applications
tar -xzf ~/Downloads/InfiniteCanvas-0.1.0-linux-x64.tar.gz
./InfiniteCanvas/start          # opens the app
./InfiniteCanvas/install.sh     # adds "Infinite Canvas" with icon to your application menu
```

Move the folder → run `install.sh` again. `./InfiniteCanvas/install.sh --remove` removes the menu entry.
`start` handles the Ubuntu 24.04+ sandbox restriction automatically (see `README.txt` inside).
Build it yourself from source with `./build-portable.sh`.

Why 103 MB? It contains its own Chromium engine. That is the price of a true standalone window with
working pen pressure — see the table below for the small alternative.

### Option A2: Lite (~1 MB) — only if you prefer a tiny download

Runs the same app inside a browser you already have (Chromium-family best; Firefox-family works with
Save-as-download). It is a browser window with the chrome hidden, not an independent program.

```bash
unzip infinite-canvas-lite-0.1.0.zip && cd infinite-canvas-lite-0.1.0
./infinite-canvas --list        # which browsers were detected
./infinite-canvas               # open
./install.sh                    # optional menu entry
```

| | **Portable / Electron** | **Lite** |
|---|---|---|
| Size | ~103 MB | ~1 MB |
| Runs as | its own program | inside an installed browser |
| Needs | nothing | Chromium/Chrome/Brave/Edge/Vivaldi (best) or Firefox/Zen/LibreWolf |
| Pen pressure | ✅ | ✅ (Chromium/Firefox under X11) |
| Save / Open | ✅ native dialogs, atomic write + `.bak1–3` | ✅ real files (Chromium) / ⚠ download a copy (Firefox) |
| Autosave / crash recovery | `~/.config/Infinite Canvas` | `~/.config/infinite-canvas-lite` |

### Option B: Electron from the source folder (one command, needs Node ≥ 20)

```bash
unzip infinite-canvas-m1.zip && cd infinite-canvas
./run.sh                 # first run: installs Node packages + Electron (~150 MB), builds, opens the window
./install-launcher.sh    # optional: adds "Infinite Canvas" with its icon to your application menu
```

`./run.sh --dev` gives hot-reload for development; `./install-launcher.sh --remove` uninstalls the menu entry.

### Option B2: AppImage

`cd desktop && npm run dist:appimage` builds it (tested). AppImages need FUSE 2 at runtime
(`sudo apt install libfuse2` · Ubuntu 24.04: `libfuse2t64` · Arch: `sudo pacman -S fuse2`), or run with
`--appimage-extract-and-run`. The portable folder (Option A) is the same app without that requirement.

### Option C: build your own package

```bash
cd infinite-canvas/desktop && npm install
npm run dist:appimage    # → desktop/release/Infinite Canvas-0.1.0.AppImage  (tested; needs libfuse2 to run)
../build-portable.sh     # → release/InfiniteCanvas-0.1.0-linux-x64.tar.gz  (no FUSE; with start/install.sh; tested)
npm run dist:deb         # → .deb for Ubuntu/Debian/Mint                      (config present, not yet tested)
npm run dist:rpm         # → .rpm for Fedora/openSUSE, needs rpmbuild         (config present, not yet tested)
```

---

## Step 1 — Install Node.js (≥ 20) and git

Pick your distro:

```bash
# Arch Linux / CachyOS
sudo pacman -S nodejs npm git

# Ubuntu / Debian / Linux Mint (distro Node may be too old → use NodeSource)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs git

# Fedora
sudo dnf install -y nodejs npm git

# openSUSE
sudo zypper install -y nodejs20 npm20 git
```

Check: `node -v` must print `v20` or higher.

## Step 2 — Unpack the project

```bash
unzip infinite-canvas-m1.zip
cd infinite-canvas
```

You get three folders: `app/` (the application), `desktop/` (the Linux window), `docs/`.

## Step 3 — Install and run the application (browser mode, fastest check)

```bash
cd app
npm install          # ~30 s, downloads ~60 MB of dev tools once
npm run dev
```

Open **http://localhost:5173** in Chromium/Chrome/Brave/Edge (Chromium-based browsers give the
best pen support; Firefox works but pressure handling differs).
You should see an empty board. Double-click to write, drag an image from your file manager or a website onto the board, press **P** and draw.

Press `Ctrl+C` in the terminal to stop it.

> Browser mode uses the browser's storage for autosave and a download/upload dialog for
> Save/Open. It is perfect for trying the canvas; the desktop app (Step 4) adds real file dialogs,
> atomic saves with backups, and the best tablet behaviour.

## Step 4 — Run the desktop app (Electron)

Open a **second** terminal (leave `npm run dev` running in the first, or follow 4b):

```bash
cd infinite-canvas/desktop
npm install          # downloads Electron (~100 MB) once
npm start            # opens the desktop window, loads the dev server
```

### 4b — Run without the dev server (production-style)

```bash
cd infinite-canvas/app && npm run build        # creates app/dist
cd ../desktop && npm run start:prod            # loads ../app/dist directly (this is what run.sh does)
```

If `app/dist` is missing the window shows a clear "not built yet" message instead of a blank page.

## Step 5 — Test your Huion H950P

1. Plug in the tablet. On a recent kernel it works immediately. If the pen does not move the cursor
   at all, install the DIGImend driver:
   - Arch/CachyOS: `yay -S digimend-kernel-drivers-dkms-git` then reboot
   - Ubuntu/Debian/Mint: download the `.deb` from https://github.com/DIGImend/digimend-kernel-drivers/releases
   - Fedora/openSUSE: OpenTabletDriver (https://opentabletdriver.net) is the easier route
   - Do **not** run the proprietary Huion driver at the same time.
2. System check (optional but conclusive):
   `sudo libinput debug-events | grep -i pressure` → press the pen on the tablet → numbers should change.
3. In Infinite Canvas click **Pen diagnostics** (top bar) and draw a line:
   - `pointerType` must say **pen**
   - `min / max (stroke)` must differ (e.g. `0.08 / 0.91`)
   - the drawn line should be thin where you pressed lightly and thick where you pressed hard.
4. With "Stylus always draws" ticked (default), the pen draws while the mouse keeps selecting/moving —
   no tool switching needed. The eraser end of the pen erases; the barrel button pans.

If `pointerType` says `mouse` inside the desktop app, you are almost certainly running Chromium in
native-Wayland mode. The app pins X11 by default; make sure you have not set
`ELECTRON_OZONE_PLATFORM_HINT=wayland` globally, and that XWayland is installed
(`sudo pacman -S xorg-xwayland` / `sudo apt install xwayland`).

## Step 6 (optional) — Build an installable package

See **Option C** at the top. The AppImage build has been exercised end-to-end (built, launched under
a virtual display, text typed, autosave written to disk). `.deb`/`.rpm` use the same electron-builder
configuration but have not been installed on a real system yet; Flatpak/AUR are Milestone 8.

## Step 7 (optional) — Run the test suites

```bash
cd infinite-canvas/app
npm test                 # 42 unit tests
npx playwright install chromium   # once, for the end-to-end suite
npm run dev &            # dev server must be running
node e2e/smoke.mjs       # 51 end-to-end checks incl. simulated stylus pressure
```

## Where your data lives

| What | Browser mode | Desktop app |
|---|---|---|
| Your project files | wherever you download/save `*.icanvas.json` | wherever you choose in the Save dialog; `.bak1–3` siblings are kept |
| Autosave / crash recovery | browser IndexedDB | `~/.config/Infinite Canvas/autosave.icanvas.json` |
| Preferences (theme, pen) | browser localStorage | `~/.config/Infinite Canvas/prefs.json` |

## Troubleshooting

| Symptom | Fix |
|---|---|
| `npm install` fails with EACCES | don't use `sudo`; fix npm prefix: `npm config set prefix ~/.npm-global` |
| `npm start` says Electron failed to install | `cd desktop && rm -rf node_modules && npm install` (needs network) |
| Blank window in `npm start` | the dev server isn't running — start `npm run dev` in `app/`, or use `./run.sh` |
| AppImage: `dlopen(): error loading libfuse.so.2` | `sudo apt install libfuse2` / `pacman -S fuse2`, or `--appimage-extract-and-run`, or use Lite |
| Lite: window opens but page is blank | you are opening `app/index.html` directly in a tab — use `./infinite-canvas` (it rewrites nothing at runtime, but the Lite build's `index.html` differs from `app/dist`) |
| Lite: Save only downloads a copy | the browser lacks the File System Access API (Firefox, very old Chromium) — use a Chromium ≥ 86 |
| `./run.sh` says Node too old | install Node 20+ (Step 1) |
| Window is see-through (compositor opacity) | The window's class/app-id is `infinite-canvas`. **X11 + picom:** the app sets `_NET_WM_WINDOW_OPACITY` opaque on itself; if picom has `inactive-opacity-override = true`, add `opacity-rule = [ "100:class_g = 'infinite-canvas'" ];`. **Wayland compositors** (window runs via XWayland): add a window rule — MangoWC `~/.config/mango/config.conf` (or `rules.conf`): `windowrule=focused_opacity:1,unfocused_opacity:1,noblur:1,appid:infinite-canvas` · Hyprland: `windowrulev2 = opacity 1.0 override 1.0 override, class:^(infinite-canvas)$` · Niri: `window-rule { match app-id="infinite-canvas"; opacity 1.0; }` · Sway has no per-window opacity rule unless you use a script; set `for_window [app_id="infinite-canvas"] opacity 1` |
| Super+Q / close button does nothing | fixed in 0.1.0 portable build 2 — older builds had a web-style unsaved-changes guard that silently vetoed the close in Electron. Now a **Save / Don't save / Cancel** prompt appears *inside the window* when there are unsaved changes (in-window on purpose: tiling Wayland compositors can hide separate native dialogs). Enter = Save, Esc = Cancel |
| Window opens but no GPU / flicker | `npm start -- --disable-gpu` |
| Pen works but no pressure | see Step 5; check `libinput debug-events` first to separate driver vs app |
| Opening a file says "newer version" | the file was saved by a later build; update the app — it will never silently drop data |
