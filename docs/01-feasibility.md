# 01 — Technical Feasibility Analysis

Date: 2026-11-30 · Status: decided · Applies to: Infinite Canvas v0.1

## 1. Summary

Every functional requirement in the brief is feasible with web technologies inside a desktop shell,
**with one exception that drives the whole architecture**: reliable stylus pressure on Linux.
That requirement rules out one popular shell (Tauri/WebKitGTK) and one canvas library on licence
grounds (tldraw), and makes a second canvas library (Excalidraw) a poor fit on extensibility grounds.

Decisions:

| Area | Decision | Why (short) |
|---|---|---|
| Desktop shell | **Electron (Chromium)**, X11/XWayland by default | Only shell on Linux that delivers real pen `PointerEvent`s (pressure, tilt, eraser) out of the box |
| Canvas engine | **Custom** (React + DOM/SVG hybrid, `perfect-freehand` for ink) | Need arbitrary object types (audio, checklist, link card, rich text); tldraw licence; Excalidraw not extensible |
| Rich text (M3) | TipTap/ProseMirror (MIT) | Mature, extensible, serialises to JSON |
| Storage | Versioned JSON project file + `assets/` folder (portable bundle); SQLite index later for search | Human-readable, diff-able, trivially recoverable |
| Audio (M5) | HTML5 `<audio>` / Web Audio in Chromium | Supports MP3/WAV/FLAC/OGG/Opus natively, no external process |
| Fonts (M3) | `queryLocalFonts()` (Chromium Local Font Access) with `fontconfig` fallback via main process | Real system font list, no hardcoded set |

## 2. The stylus problem — what was verified

### 2.1 Tauri (WebKitGTK) — **fails the requirement**

- Tauri's Linux webview is WebKitGTK. Multiple independent reports show that WebKitGTK delivers
  stylus input to the page as `pointerType: "mouse"` with a constant `pressure: 0.5`.
  The upstream issue (tauri-apps/tauri #10636) is still open, labelled *status: upstream*, and the
  reporter confirmed the same behaviour in GNOME Web (Epiphany), i.e. it is WebKitGTK, not Tauri.
- Experimental WebKit pointer-event work exists but was never promoted to stable.
- Workarounds people have built (a native XInput2 reader in Rust that relays events to the webview)
  only work under X11/XWayland, add latency, and still fight duplicated synthetic mouse events.
  A GTK `GtkGestureStylus` bridge on the WebKit widget is a plausible cleaner approach (it would also
  work on Wayland since GDK speaks `zwp_tablet_v2`), but it is unproven, custom, and would make the
  single most important feature depend on bespoke Rust code.

Conclusion: not acceptable as the primary shell for a drawing-centric application today.
The frontend is kept shell-agnostic (`app/src/platform/`) so this can be revisited.

### 2.2 Electron (Chromium) — **works under X11 / XWayland**

- Chromium implements the Pointer Events spec with real `pressure`, `tiltX/Y`, `twist`,
  `buttons` bit 32 (eraser end) and `getCoalescedEvents()` for high-rate sampling.
- On Linux this data comes from XInput2. Users report pressure working on tldraw.com in Chromium under
  XWayland, and *not* working in Chromium's native-Wayland (Ozone) mode as of Chromium 122
  (logseq/logseq #11114). Electron's default on Linux is still the X11 backend, so a Wayland
  desktop runs the app through XWayland automatically. We also pin `--ozone-platform=x11` in
  `desktop/main.cjs` so a user's global `ELECTRON_OZONE_PLATFORM_HINT=auto` cannot silently
  remove pressure.
- Cost: ~90 MB download / ~250 MB installed, ~150–300 MB RAM baseline. Acceptable for a creative tool
  (same class as Obsidian, Figma desktop, VS Code).

### 2.3 Huion H950P on Linux

- Kernel: supported by DIGImend `digimend-kernel-drivers` ≥ v8 (the generic `hid-uclogic` path);
  recent kernels ship this in-tree, so on Arch/CachyOS/Fedora/Ubuntu 22.04+ it typically works
  plugged-in with no extra driver. OpenTabletDriver also lists the H950P.
- libinput / xf86-input-wacom then expose it as a standard tablet with a pressure axis, which is what
  Chromium reads. Pen buttons are reported as stylus buttons (barrel → `buttons & 2`).
- Known caveats to document for users:
  - If the tablet shows up but pressure is flat, check `libinput debug-events` first — if pressure is
    visible there, the problem is the app/compositor, otherwise it is the driver.
  - The proprietary Huion driver and DIGImend must not both claim the device.
  - Tablet *area mapping* and *pen button customisation* are desktop-environment/driver features
    (GNOME/KDE tablet settings, OpenTabletDriver). The application only consumes what it is given.
- The app ships a **Pen diagnostics** panel (top bar) so a user can verify `pointerType`, pressure
  range, tilt, eraser bit and event rate on their own machine in ten seconds.

### 2.4 Verification status (honest)

| Claim | How verified |
|---|---|
| Pressure, tilt, eraser bit, coalesced events reach the app | End-to-end test drives Chromium via CDP with `pointerType: "pen"` and force 0.1→0.95; the stored stroke keeps those values (`app/e2e/smoke.mjs`) |
| Pressure is preserved through save/load | Unit test round-trips `[x, y, pressure]` triples exactly |
| Huion H950P specifically | **Not yet tested on hardware** (no tablet in the build environment). Milestone 4 includes a hardware test checklist; the diagnostics panel exists so you can test it on day one. |

## 3. Other feasibility points

- **Infinite canvas performance**: a transformed container with per-object elements, viewport
  culling and memoised object views keeps the DOM at "what is visible". Measured: 3,000 objects →
  ~50 DOM nodes on screen, ~16 ms per pan frame in software-rendered headless Chromium (GPU-rendered
  desktop will be faster). For >10k strokes Milestone 6 adds tile-cached raster for ink.
- **Rich text on a canvas**: ProseMirror instances inside positioned DOM nodes is a proven pattern
  (Milanote, Heptabase, Affine). Long-form "manuscript" objects are just large text objects with
  heading/scene node types.
- **Audio**: Chromium decodes MP3/WAV/FLAC/OGG/Opus/AAC natively. No external player needed.
- **System fonts**: Chromium's `queryLocalFonts()` works in Electron once the `local-fonts`
  permission is granted (already wired in `desktop/main.cjs`). Fallback: `fc-list` via the main
  process.
- **Native dialogs**: Electron uses GTK file choosers on Linux (and the XDG portal under Flatpak).
- **Offline**: no network calls anywhere. Link previews (M5) are opt-in per link.
- **Packaging**: electron-builder produces AppImage, .deb and .rpm from one config; Flatpak uses the
  `org.electronjs.Electron2.BaseApp` runtime; AUR via a PKGBUILD that repacks the AppImage/tarball.

## 4. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Chromium native-Wayland tablet support lands and X11 is removed from distros | Platform layer isolates shell; flag is a one-line change; we re-test each Electron major |
| Electron footprint criticised | Documented trade-off; nothing in `app/` depends on Electron |
| DOM-based rendering hits a ceiling with tens of thousands of strokes | Ink layer can move to Canvas2D/WebGL tiles without changing the data model (strokes are already pure data) |
| JSON file grows large with many images | Images live in `assets/` beside the project, never base64 in JSON (see 04) |
