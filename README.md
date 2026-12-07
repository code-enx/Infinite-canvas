# Infinite Canvas

An infinite, free-form whiteboard for Linux where you write stories, draw with a tablet, plan,
collect references and connect ideas — all on one unlimited workspace. Local files, no account,
works offline.

**Status: Milestone 1 (Foundation) complete.** See `docs/05-roadmap.md` for what exists and what
is next. Nothing in the UI is decorative: every button does what it says.

## Repository layout

```
app/        React + TypeScript application (runs in Electron or any browser for dev/testing)
desktop/    Electron shell: window, native dialogs, atomic saves, backups, packaging config
docs/       01 feasibility · 02 engine comparison · 03 architecture · 04 file format · 05 roadmap · 06 deps/install
```

## Quick start

**Use it as a local app:** `./build-portable.sh` → `release/InfiniteCanvas-<v>-linux-x64.tar.gz`, a real
standalone desktop app as a plain folder (`./start`, `./install.sh` for the menu; no FUSE/Node needed on the
target). Developers: `./run.sh`. Tiny alternative that borrows an installed browser: `./build-lite.sh` (~1 MB).
Comparison and packaging in [SETUP.md](SETUP.md).

```bash
cd app && npm install && npm run dev        # open http://localhost:5173
npm test                                    # 75 unit tests
node e2e/smoke.mjs                          # 67 end-to-end checks (needs the dev server running)
node e2e/connectors.mjs                     # 61 checks: connectors, magnetic snapping, start screen

cd ../desktop && npm install && npm start   # desktop window with native file dialogs
```

## What works today (Milestone 1)

- Infinite canvas: smooth zoom (Ctrl+wheel / pinch / ± keys), pan (Space+drag, middle mouse, Hand
  tool, touch), dots/lines grid with snap, zoom-to-fit / zoom-to-selection, light & dark themes.
- Objects: plain text (double-click anywhere), box notes with a 1 px border, **images**, **link cards**,
  rectangles, ellipses, pen strokes.
- **Images**: drag & drop from the file manager or straight from a web page, paste from the clipboard,
  or use the Image button (PNG/JPEG/WebP/GIF/SVG/BMP/AVIF). Images stay plain image objects by default,
  with embedded portable assets, aspect-locked resize (hold Shift to resize freely), opacity, border,
  caption, 1:1 reset, and export-original support. Add an optional multiline note area beneath any image;
  double-click the note to edit it. The image keeps its own bounds while the note reflows and its height
  adapts to the resized width. Very large images are downscaled to 4096 px.
- **Links**: real URL + independent display name + description; open in the default browser, copy URL;
  drop or paste a URL to create one. Works offline (no preview fetching).
- **Checklists**: checkbox + text rows that live in **one object**, so dragging any row (box or text)
  moves the whole list together. Press `C` (or the list tool) and click; `Enter` adds a row, `Backspace`
  on an empty row removes it, `Tab`/`Shift+Tab` indents, `Ctrl+Enter` ticks the current row, `Escape`
  finishes. Click a box to tick it in any mode (undoable). Optional title and `done/total` progress bar,
  Plain or Box frame, font/size/colour; context menu has *Check all / Uncheck all / Remove completed*.
  The status bar counts tasks for the board. Due dates and priority are planned for Milestone 3.
- Typography: Inter is bundled as the default (OFL licence), plus Serif and Mono stacks; per-object font,
  size and colour. Full system-font picker arrives in Milestone 3.
- **Theme-aware text colour**: switching light ↔ dark never makes text vanish. If a text/checklist colour
  would be unreadable on its background (e.g. white text written on the dark theme, viewed on light), it
  is drawn with its lightness inverted — hue is kept (red stays red), the stored colour in your file is
  **not** changed, and box notes judge against their own box colour, not the canvas. Shapes and pen
  strokes are drawn exactly as chosen. (`app/src/canvas/contrast.ts`)
- Manipulation: click / shift-click / marquee selection, drag, 8-handle resize (Shift keeps ratio),
  arrow-key nudge, lock, bring/send forward/back, duplicate, copy/paste, delete, context menu.
- **Pen with real pressure** from a stylus (`PointerEvent` pressure, tilt, eraser end), coalesced
  high-rate sampling, stabiliser, opacity (highlighter), eraser. A **Pen diagnostics** panel shows
  exactly what your tablet is reporting.
- **Connectors** (K): drag from one object to another — the ends snap on magnetically, follow the
  objects when they move, and the line is a smooth node-editor style curve that bends around
  whatever sits in between (angled or straight lines are a click away). Arrowheads, colour, width,
  label; drag an end to re-attach or free it;
  remove with Delete, the eraser, the toolbar button or the context menu. Deleting an object keeps
  its connectors as free lines. (`app/src/model/routing.ts`)
- **Highlighter for words**: select words inside a note and press the Highlight button (or
  Ctrl+Shift+H) to put a marker colour behind just those words; six colours per note. Stored as
  `==markers==` in the text, so it survives copy/paste and older versions.
- **Fonts**, all bundled and offline: Inter, Nunito, Manrope, Lora, Playfair Display, Source Serif,
  Caveat (handwriting), JetBrains Mono. The font menu previews each one.
- **Layout**: tools in a vertical rail on the left, per-tool options at the bottom, File ▾ menu and a
  Tips card in the top bar; everything reflows cleanly down to a half-screen tiled window.
- **Start screen**: every launch opens with New / Open / Continue and a list of recent projects
  that open with one click (Home button in the top bar brings it back).
- Undo/redo (per board), multiple boards per project (create/rename/duplicate/delete/filter).
- Save / Save as / Open with a documented, versioned JSON format; autosave every change; crash
  recovery on next launch; unsaved-changes guard; atomic writes with 3 rotating backups (desktop).

## Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| V / H / T / N / C / L / R / O / P / K / E / I | Select / Hand / Text / Box / Checklist / Link / Rect / Ellipse / Pen / Connector / Eraser / Image | Ctrl+S / Shift+S / O / N | Save / Save as / Open / New |
| Space+drag, middle-drag | Pan | Ctrl+Z / Ctrl+Shift+Z | Undo / Redo |
| Ctrl+wheel, + / − , Ctrl+0 | Zoom, reset | Ctrl+C / V / X / D | Copy / Paste / Cut / Duplicate |
| Shift+1 / Shift+2 | Fit all / fit selection | Ctrl+] / [ (+Shift) | Forward / back (to front / back) |
| Enter | Edit selected text / link / checklist | Ctrl+L | Lock / unlock |
| Delete | Delete selection | Ctrl+B | Toggle boards panel |
| Ctrl+Shift+H (while editing) | Highlight / un-highlight selected words | Esc | Close Tips / stop editing |

## Tablet note (Huion H950P and others)

Stylus pressure reaches the app through Chromium's Pointer Events on X11/XWayland. The desktop shell
pins the X11 backend because Chromium's native Wayland mode has not reliably delivered pen pressure.
Open *Pen diagnostics* in the top bar and draw: `pointerType` should say `pen` and the min/max
pressure should differ. Full checklist in `docs/06-dependencies-and-install.md`.

## Licence
MIT for this project. All dependencies are MIT/BSD (see docs/06).
