# 05 — Development Roadmap

Each milestone ends with working, tested functionality. "Done" means: unit tests + end-to-end checks
pass, and the feature is usable from the UI without reading docs.

## Milestone 1 — Foundation  ✅ DONE (this delivery)

| Item | Status | Evidence |
|---|---|---|
| Project setup (Vite/React/TS, Electron shell, tests) | ✅ | `app/`, `desktop/` |
| Desktop window, menu, file dialogs | ✅ launched under Xvfb: window renders, typed text autosaved to `~/.config/Infinite Canvas/` via atomic write; AppImage built and launched the same way. File dialogs themselves still need a real desktop session | `desktop/main.cjs`, `run.sh` |
| Infinite canvas, zoom (wheel/pinch/keys), pan (space, middle, hand, touch) | ✅ | e2e checks 9–10 |
| Grid (dots/lines/none, size, snap), canvas colour, light/dark theme | ✅ | Sidebar → Canvas settings |
| Object selection: click, shift-click, marquee, select all | ✅ | e2e 11 |
| Move, resize (8 handles, shift = ratio), nudge, lock, z-order | ✅ | unit + e2e |
| Text notes (plain), colours, font size, in-place edit, word count | ✅ | e2e 1 |
| Rectangle / ellipse shapes | ✅ | e2e 5 |
| Pen with real pressure, eraser (whole stroke), highlighter via opacity | ✅ (early from M4) | e2e 6–8 |
| Undo/redo per board (200 steps) | ✅ | unit + e2e |
| Copy/paste/duplicate/delete, context menu, keyboard shortcuts | ✅ | |
| Boards: create, rename, duplicate, delete (confirm), filter, switch | ✅ | unit |
| Save / Save as / Open with versioned, validated format | ✅ | unit |
| Autosave + crash recovery + unsaved-changes guard | ✅ | e2e 13 |
| Atomic writes + 3 rotating backups (Electron) | ✅ code | `desktop/main.cjs` |
| Pen diagnostics panel | ✅ | |
| Viewport culling, 3k-object perf check | ✅ | e2e 15 |

### Milestone 1.5 — Media basics (pulled forward from M2/M5, ✅ done)
| Item | Status | Evidence |
|---|---|---|
| Plain text objects (no box) + box notes with 1 px border; Text/Box toggle | ✅ | e2e 16 |
| Bundled Inter font (OFL) + Serif/Mono stacks, per-object font/size/colour | ✅ | e2e 16 |
| Images: drop from file manager, websites (`text/html` `<img>`, URL), paste, file picker; plain images by default with optional note below | ✅ | e2e 17–21 |
| Embedded assets (content-addressed, GC'd on save), external-URL fallback, missing-image placeholder | ✅ | unit |
| Aspect-locked media resize (Shift = free), opacity, border, caption, 1:1, export original; note wraps and auto-fits when resized | ✅ | e2e 22 |
| Link cards: URL + custom title + description, open/copy, drop/paste URL → link | ✅ | e2e 19–20 |
| Checklists: checkbox + text rows in one object (drag together), Enter/Backspace/Tab/Ctrl+Enter editing, progress bar, check all / remove completed, task count | ✅ (due dates/priority → M3) | unit `checklists`, e2e 24 |
| Desktop close handling: in-window Save / Don't save / Cancel prompt (renderer modal, compositor-independent) driven by renderer dirty state (replaces `beforeunload` veto, which makes Electron windows unclosable); verified under Xvfb with xdotool (clean close, Cancel keeps window, Don't save exits with autosave intact). Window opts out of compositor transparency via `_NET_WM_WINDOW_OPACITY` | ✅ | `desktop/main.cjs` |
| Publishing pipeline: `.github/workflows/release.yml` (tag → tests → tar.gz/AppImage/deb/rpm/Lite + SHA256SUMS on a GitHub Release) and `pages.yml` (landing page `site/` + live web build on GitHub Pages); `.deb` build verified locally (72 MB, correct desktop entry/MIME/icons); `PUBLISHING.md`; `release.sh` one-command releases | ✅ live at github.com/code-enx/Infinite-canvas, v0.1.0 released | `PUBLISHING.md` |
| Product website: `site/index.html` (hero, features with real screenshots from `app/e2e/shots.mjs`, download cards auto-filled from the latest release, tabbed install guide, FAQ), custom-domain via `site/CNAME` | ✅ built, deployed by `pages.yml` | `PUBLISHING.md` → The website |
| Portable desktop build (`build-portable.sh`): Electron `dir` target + `start` wrapper (auto `--no-sandbox` only where userns is forbidden) + `install.sh` menu entry + MIME type; extracted tarball launched under Xvfb, autosave written | ✅ | `release/InfiniteCanvas-*.tar.gz` |
| Lite distribution (`lite/`, `build-lite.sh`): ~0.8 MB, runs in an installed Chromium-family browser via `--app`, classic-script index for `file://`; verified under Xvfb with plain Chromium (loads, fonts, FSA API present, autosave in IndexedDB). Browser Open now keeps the file handle (Ctrl+S writes in place) | ✅ | `lite/README.md` |
| Theme-aware text colour: unreadable text (white on light / dark on dark) is drawn lightness-inverted at render time; stored colour untouched; box notes use the box colour as reference | ✅ | unit `contrast.test.ts`, e2e 25 |
| Format v2 with v1 migration | ✅ | unit |
| Drop a `.icanvas.json` → opens project | ✅ | code |

Deferred from the original M1 list: **rotation UI** (field exists in the model) → M2.

## Milestone 2 — Core Whiteboard (next)
- Images: crop UI; move large assets out of the JSON into an `assets/` bundle folder.
- Rotation handle + rotated hit-testing.
- Connectors: straight/curved/elbow, arrowheads, attach to object anchors, auto-follow on move/resize,
  labels, colour/width/dash.
- Multi-object resize; alignment/distribution; snapping to other objects' edges.
- Image annotation = strokes grouped over images (non-destructive).
- Minimal spatial index for hit-testing.
- Exit criteria: move an object with 3 connectors → all follow; project with 20 images zips and reopens elsewhere.

## Milestone 3 — Writing and Organisation
- Rich text via TipTap: fonts (system list through `queryLocalFonts()` + fontconfig fallback), size,
  bold/italic/underline/strike, colour, highlight, align, lists, headings, links, indent, spacing.
- Manuscript object: large scrollable writing surface with chapter/scene headings, dialogue style,
  in-object find, word/char counts, outline jump list.
- Checklists: **basic lists shipped in M1.5** (rows, indent, progress, check-all). M3 adds due dates, priority, sorting and search across tasks.
- Groups, multi-board search (board names, text, tasks, links) with jump-to-object.
- Migration v1 → v2 (plain `text` → rich `doc`).

## Milestone 4 — Drawing Tablet
- Brush presets: pen, pencil (texture via opacity jitter), brush (pressure→width+opacity),
  highlighter (multiply blend, flat caps), stabiliser levels.
- Partial eraser (split strokes), lasso select for ink, stroke colour/size edit after the fact.
- Palm rejection (ignore touch while pen is in proximity), stylus button mapping UI, tilt→width option.
- Line/arrow/polygon/freeform shape tools with pen.
- **Huion H950P hardware test checklist** (pressure curve, eraser end, both barrel buttons, 8 express
  keys as shortcuts via desktop settings, Wayland vs X11 sessions on GNOME & KDE).

## Milestone 5 — Media
- Audio objects (MP3/WAV/FLAC/OGG/Opus): play/pause/seek/volume/loop/rename/replace, waveform preview.
- Link objects with custom title, description, icon; optional metadata fetch (explicit button).
- Asset manager: list, relink missing, dedupe, export.
- Open original externally; captions; crop UI for images.

## Milestone 6 — Advanced Whiteboard
- Mind-map mode (Tab/Enter to add child/sibling nodes with auto-connectors).
- Templates: character profile, scene card, world-building sheet, story timeline — plain objects, fully editable.
- Minimap, zoom-to-selection polish, board-to-board links, frames/sections.
- Raster tile cache for ink-heavy boards; SQLite FTS index for search.

## Milestone 7 — Reliability
- Bundle format with `assets/`, import/export `.icanvas.zip`, backup browser (restore `.bakN`),
  recovery journal (append-only ops log between autosaves), format v3 migration tests on real files.
- Fuzz test: random op sequences → save → load → identical.

## Milestone 8 — Distribution
- AppImage, .deb, .rpm via electron-builder; Flatpak manifest (`org.electronjs.Electron2.BaseApp`);
  AUR PKGBUILD; desktop file + MIME type; test matrix: Arch, CachyOS, Ubuntu LTS, Debian stable,
  Fedora, Mint, openSUSE Tumbleweed (X11 and Wayland sessions).
