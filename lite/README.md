# Infinite Canvas — Lite (≈1.5 MB)

Runs the exact same app inside a Chromium-family browser you already have, as a standalone window
(no tabs, no address bar). No Electron, no FUSE, no Node.js.

```bash
./infinite-canvas          # opens the app
./install.sh               # optional: application-menu entry with icon
```

Uses a browser you already have, in this order of preference:

1. **Chromium family** — Chromium, Google Chrome, Brave, Microsoft Edge, Vivaldi, Opera, Thorium,
   ungoogled-chromium (native, Snap or Flatpak): app window, real-file Save/Open.
2. **Firefox family** — Firefox, Zen, LibreWolf, Floorp, Waterfox: opens in a browser window; Save
   downloads a copy (a notice in the app says so); Open works.

`./infinite-canvas --list` shows what was detected. Pick one explicitly with
`IC_BROWSER=/usr/bin/brave ./infinite-canvas` (or edit `Exec=` in the installed `.desktop` entry).
If nothing is found you get a dialog (not a silent failure) telling you what to install.

| | Lite | Electron build (AppImage / run.sh) |
|---|---|---|
| Download size | ~1.5 MB | ~104 MB |
| Pen pressure (Huion etc.) | ✅ same Chromium engine, X11/XWayland | ✅ |
| Save / Open | ✅ real files via File System Access API; Ctrl+S writes back in place | ✅ native dialogs |
| Atomic write + `.bak1–3` | ❌ (browser writes via temp file, no backups) | ✅ |
| Autosave / crash recovery | browser profile `~/.config/infinite-canvas-lite` | `~/.config/Infinite Canvas` |
| Images from web pages | fetched by the browser (CORS may force external links) | fetched natively |
| Firefox family | ⚠ works, but Save = download a copy (no File System Access API) | n/a |

Everything else — checklists, themes, images, links, drawing, undo, boards — is identical because it is
the same build (`app/` here is the `app/dist` output).
