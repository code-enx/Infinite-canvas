# 03 — Proposed Architecture

```
┌──────────────────────────────────────────────────────────────────────────┐
│ desktop/  (Electron main process — small, no app logic)                  │
│  main.cjs     window, menu, native dialogs, atomic writes, backups,      │
│               autosave/prefs under XDG userData, openExternal            │
│  preload.cjs  contextBridge → window.icDesktop (typed in app/platform)   │
└───────────────▲──────────────────────────────────────────────────────────┘
                │ IPC (invoke/handle, JSON only)
┌───────────────┴──────────────────────────────────────────────────────────┐
│ app/  (React 18 + TypeScript, runs in Electron OR a plain browser)        │
│                                                                          │
│  platform/   Platform interface; ElectronPlatform | BrowserPlatform      │
│  model/      types.ts (file format), document.ts (pure ops, parse/       │
│              migrate), geometry.ts (camera & hit maths)   ← unit tested  │
│  store/      zustand store: project, board, selection, tool, history     │
│  canvas/     Canvas.tsx (viewport + gestures), ObjectView (per-type      │
│              renderers), GridLayer, strokes.ts (ink), penInput.ts        │
│  components/ TopBar, Toolbar, Sidebar, ContextMenu, PenDiagnostics       │
│  hooks/      useKeyboard, useFileActions                                  │
└──────────────────────────────────────────────────────────────────────────┘
```

## Layers and rules

1. **model/** is pure TypeScript. No React, DOM or platform imports. Everything that touches the file
   format lives here and is unit-tested. Any schema change = `FORMAT_VERSION` bump + migration.
2. **store/** owns mutable application state and the undo history. Components never mutate objects
   directly; they call store actions. Live gestures use `updateObjects/replaceObjects` (no history);
   a gesture calls `commit()` once before its first mutation so a drag is one undo step.
3. **canvas/** turns pointer events into store actions. One root element captures all pointer input
   (pointer capture), a `Gesture` state machine decides what a move/up means. World↔screen maths is
   in `geometry.ts` so it is testable.
4. **platform/** is the only place that knows whether we are in Electron or a browser. Swapping the
   shell (e.g. to Tauri in the future) means adding one class here.
5. **desktop/** does I/O only. It never interprets project content.

## Rendering strategy

- One `div.world` carries the camera as a CSS transform (`translate(x,y) scale(z)`); panning/zooming
  updates one style, not N objects. `will-change: transform` promotes it to its own layer.
- Each object is one absolutely positioned element → **DOM order is z-order**, so mixed types (ink
  over text over images) layer correctly without multiple canvases.
- **Viewport culling** filters the object list to the visible world rect (+margin) each render;
  `ObjectView` is `React.memo`, so unchanged objects are not re-rendered.
- Ink: strokes are stored as `[x, y, pressure]` and rendered as SVG paths from `perfect-freehand`
  outlines; the path string is cached per immutable stroke object (`WeakMap`). The live stroke being
  drawn is a single separate SVG updated once per animation frame (coalesced samples are appended
  between frames, so no input is lost at 200 Hz).
- Grid is a 2D canvas layer whose cost is independent of object count.
- Planned (M6): raster tile cache for boards with very many strokes; spatial index (R-tree) for
  hit-testing and culling when object counts exceed ~20k.

## Input pipeline (stylus)

```
Tablet → kernel (hid-uclogic / DIGImend) → libinput / xf86-input-wacom → X11 XInput2 (XWayland ok)
  → Chromium → PointerEvent {pointerType:'pen', pressure, tiltX/Y, twist, buttons, getCoalescedEvents()}
  → Canvas.onPointer* → penInput.ts → strokes.ts → StrokeObject (pressure preserved) → file
```
- `pointerType === 'pen'` ⇒ pressure is trusted and `pressureSource: 'pen'` is stored.
- Mouse/touch ⇒ pressure channel is constant 0.5 and `pressureSource: 'simulated'` tells the renderer
  to derive width from velocity instead.
- `buttons & 32` ⇒ eraser end → eraser tool; barrel button ⇒ temporary pan.
- "Stylus always draws" option: a pen draws even with the Select tool active, so you never switch
  tools between writing with the mouse and sketching with the tablet.
- Diagnostics panel exposes the raw values for troubleshooting on any Linux setup.

## State and history

- `Project { boards[] }`, `Board { camera, objects[] }` — immutable updates (spread), so React memo
  and structural sharing work.
- History per board: stack of object-array snapshots (arrays share unchanged object references, so a
  snapshot is O(n) pointers, not a deep copy). Cap 200. Camera changes are not history.
- Dirty flag + autosave: debounced 800 ms to platform autosave (IndexedDB in browser, atomic file in
  Electron); flushed on `pagehide` and on window close via an IPC handshake.

## Future object types (how they plug in)

Adding e.g. an audio object = (1) add an interface to `model/types.ts` + sanitizer in
`document.ts`, (2) add a renderer branch to `ObjectView`, (3) optionally a toolbar section.
Selection, moving, resizing, history, culling, save/load and z-order come for free.
