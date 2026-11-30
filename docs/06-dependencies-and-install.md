# 06 — Dependencies and Installation Requirements

## Runtime dependencies (shipped)

| Package | Version | Licence | Role |
|---|---|---|---|
| react, react-dom | 18.3 | MIT | UI |
| zustand | 5.0 | MIT | state store |
| perfect-freehand | 1.2 | MIT | pressure-aware ink outlines |
| nanoid | 5.0 | MIT | ids |
| electron | 33 | MIT (Chromium: BSD; bundled codecs are the open set — MP3/AAC decode are supported by Chromium's ffmpeg build) | desktop shell |

Planned (not yet added): `@tiptap/*` (MIT) for rich text in M3.

All licences verified with `npm view <pkg> license` on 2026-11-30. No copyleft, no licence-key
gated dependencies.

## Development dependencies
vite 5, typescript 5.6, vitest 2, @vitejs/plugin-react, fake-indexeddb (tests), playwright (e2e),
electron-builder 25 (packaging). All MIT/Apache-2.0.

## Build requirements
- Node.js ≥ 20, npm ≥ 10.
- For packaging: `electron-builder` needs `fakeroot` and `dpkg` for `.deb`, `rpmbuild` for `.rpm`
  (both can be installed on any distro; AppImage needs nothing extra).
- No Rust, no GTK dev headers, no webkit2gtk.

## Running from source

```bash
# 1. frontend (works in any browser for development)
cd app && npm install && npm run dev          # http://localhost:5173
npm test                                       # unit tests (vitest)
node e2e/smoke.mjs                             # end-to-end checks against the dev server

# 2. desktop shell
cd ../desktop && npm install                   # downloads Electron (~100 MB, once)
npm start                                      # loads the dev server URL with native file dialogs
npm run dist:appimage                          # builds app/dist and packages release/*.AppImage
```

## Runtime requirements on the user's machine
- Any x86_64 (or aarch64 if built for it) Linux with glibc ≥ 2.31, X11 or Wayland (XWayland).
- Shared libraries Electron needs (present on every desktop distro): GTK3, libnss3, libasound2,
  libxkbcommon, libXdamage, at-spi2. The AppImage/deb/rpm declare them.
- GPU acceleration optional; software rendering works.

## Graphics tablet (Huion H950P) checklist
1. Kernel ≥ 5.x generally includes `hid-uclogic` with H950P support; otherwise install
   `digimend-kernel-drivers` (Arch: `digimend-kernel-drivers-dkms-git` from AUR; Ubuntu/Debian:
   DIGImend release `.deb`; Fedora: build from source or OpenTabletDriver).
2. Do **not** run the proprietary Huion driver at the same time as DIGImend/OpenTabletDriver.
3. Verify at the system level: `sudo libinput debug-events --show-keycodes` → press the pen → you
   should see `TABLET_TOOL_AXIS … pressure: 0.xx` values changing.
4. Launch Infinite Canvas → *Pen diagnostics* → draw: `pointerType` must read `pen` and min/max
   pressure must differ. If `pointerType` says `mouse`, the app is not receiving tablet events
   (check you are not forcing `--ozone-platform=wayland`; see docs/01 §2.2).
5. Map tablet area/buttons in GNOME Settings → Wacom Tablet, KDE → Drawing Tablet, or OpenTabletDriver.

## Distribution plan & known limitations
| Format | Status | Notes |
|---|---|---|
| AppImage | config ready (M8 to build/test) | universal; needs FUSE2 or `--appimage-extract-and-run` on some distros |
| .deb (Ubuntu, Debian, Mint) | config ready | |
| .rpm (Fedora, openSUSE) | config ready | |
| Flatpak | M8 | uses `org.electronjs.Electron2.BaseApp`; file access via portals; tablet works through XWayland in the sandbox |
| AUR (Arch, CachyOS) | M8 | `infinite-canvas-bin` repacking the release tarball; depends on `electron` system package or bundled |
| Wayland native | **not default** | pressure is not delivered by Chromium's native Wayland backend on all versions; the app pins X11/XWayland. Users can override with `--ozone-platform=wayland` at their own risk. |
| Offline | ✅ | no network access anywhere in the application |
