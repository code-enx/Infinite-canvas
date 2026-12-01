# Infinite Canvas 0.4.0 — update notes

Unzip over your clone (`~/Github/infinite-canvas`), then in fish:

    cd ~/Github/infinite-canvas
    unzip -o ~/Github/infinite-canvas-update-0.4.0.zip     # or wherever the zip landed
    cd app; and npm install; and cd ..                      # 7 new @fontsource packages
    cd app; and npx vitest run; and npm run build; and cd ..
    git add -A; and git commit -m "0.4.0: curved connectors, word highlighter, fonts, left tool rail, File menu, Tips"
    ./release.sh 0.4.0                                      # explicit version — package.json already says 0.4.0

What changed
- Connectors: smooth Bézier curves by default (Blender-node style). Falls back to a rounded, obstacle-avoiding
  route when the direct curve would cross something. Old files keep "orthogonal"/"straight" if they said so.
  Options bar + right-click: Curved / Angled / Straight.
- Highlighter on words: edit a note, select words, click Highlight (Text options bar) or Ctrl+Shift+H.
  Six colours per note. Stored as ==markers== in the text.
- Fonts (bundled, offline): Inter, Nunito, Manrope, Lora, Playfair Display, Source Serif, Caveat, JetBrains Mono.
  The font menu previews each one; "Serif"/"Mono" in old files map to Source Serif / JetBrains Mono.
- Tool buttons moved to a vertical rail on the left; colour pickers / option bars unchanged at the bottom.
- Top bar: File ▾ (New / Open / Recent / Save / Save as / Quit) + Save button; Tips (?) opens a shortcuts card.
  The permanent centre help text on empty boards is now one quiet line with a "more tips" link.
- Native menu bar: File / Edit / View / Help with real items (New, Open, Recent, Save, Save As, zoom, boards
  panel, dark mode, pen diagnostics, Tips) instead of File → Quit only.
- Split-screen: top bar drops labels/status/badge progressively, option bars wrap, tool rail wraps into
  columns on short windows; nothing overflows at 880×620.

Files in this zip
- app/package.json
- app/package-lock.json
- app/src/main.tsx
- app/src/App.tsx
- app/src/styles.css
- app/src/model/types.ts
- app/src/model/document.ts
- app/src/model/routing.ts
- app/src/model/routing.test.ts
- app/src/model/highlight.ts
- app/src/model/highlight.test.ts
- app/src/store/useStore.ts
- app/src/components/Toolbar.tsx
- app/src/components/TopBar.tsx
- app/src/components/FileMenu.tsx
- app/src/components/TipsPanel.tsx
- app/src/components/Icon.tsx
- app/src/canvas/Canvas.tsx
- app/src/canvas/ObjectView.tsx
- app/e2e/connectors.mjs
- desktop/package.json
- desktop/main.cjs
- desktop/preload.cjs
- docs/04-data-model-and-file-format.md
- README.md
