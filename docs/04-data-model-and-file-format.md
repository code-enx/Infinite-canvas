# 04 — Database and Project-File Design

## Goals
- Local-first, no account, works offline.
- Human-readable, diff-able, recoverable with a text editor if everything else fails.
- Portable: a project folder can be zipped and moved between machines/distros.
- Versioned with explicit migrations; never silently drop content.
- Corruption-resistant writes with rotating backups.

## On-disk layout (target, from Milestone 5 when media arrives)

```
My Story.icanvas/                  ← a project is a FOLDER (bundle)
├── project.icanvas.json           ← boards, objects, settings (this format, below)
├── assets/
│   ├── 3f9a…c2.png                ← content-addressed (SHA-256 prefix) copies of imported media
│   └── 8b12…77.mp3
├── thumbnails/                    ← optional, regenerable
├── .backups/
│   ├── project.icanvas.json.bak1  ← rotated on every explicit save (3 kept)
│   └── …
└── index.sqlite                   ← OPTIONAL, regenerable full-text search index (M6)
```

Today the app writes a single `*.icanvas.json` file; images are embedded in `assets` as data URLs
(content-addressed, garbage-collected on save, >8 MB rasters downscaled to 4096 px). This keeps a
project fully portable as one file. Milestone 7 moves large assets into the `assets/` folder below
using the same ids, so no object changes. The file is the
same document that will later live inside the bundle, so no migration is needed for the move.

**Rule: no absolute paths inside the JSON.** Media is referenced as `asset:<hash>.<ext>` and
resolved relative to the bundle. Where the user *chooses* to link a file rather than import it, the
path is stored relative to the bundle when possible and flagged `external: true`; a missing external
file renders a placeholder with "Locate…" instead of breaking the board.

## Why JSON + files, not only SQLite
SQLite is excellent, but a binary single-file DB is opaque to users, hard to diff/back up
incrementally, and tempting to corrupt via sync tools. We use SQLite only as a *derived* index for
search (rebuildable at any time), so losing it costs nothing.

## Format version 5 (current; v1–v4 files migrate on load)

```jsonc
{
  "formatVersion": 5,
  "id": "nanoid",
  "name": "Underground World",
  "createdAt": "ISO-8601", "updatedAt": "ISO-8601",
  "settings": { "grid": "dots|lines|none", "gridSize": 32, "canvasColor": null, "snapToGrid": false },
  "assets": { "<id>": { "id": "<id>", "mime": "image/png", "data": "data:image/png;base64,…", "name": "cave.png", "bytes": 12345 } },
  "boards": [
    {
      "id": "nanoid", "name": "Main Story",
      "camera": { "x": 0, "y": 0, "zoom": 1 },
      "createdAt": "…", "updatedAt": "…",
      "objects": [            // array order = z-order (last on top)
        { "id": "…", "type": "note",  "x": 0, "y": 0, "w": 220, "h": 120, "rotation": 0, "locked": false,
          "kind": "text|box", "text": "plain text (M3 migrates to rich text)", "color": "#ffffff",
          "textColor": "#1f2430", "fontSize": 16, "fontFamily": "Inter" },
        { "id": "…", "type": "image", "x": 0, "y": 0, "w": 480, "h": 320, "rotation": 0, "locked": false,
          "assetId": "sha256-prefix | null", "src": "https://… | null", "naturalW": 1200, "naturalH": 800,
          "opacity": 1, "borderWidth": 0, "mediaH": 320, "caption": "",
          "noteEnabled": false, "noteText": "" },
        { "id": "…", "type": "link", "x": 0, "y": 0, "w": 280, "h": 84, "rotation": 0, "locked": false,
          "url": "https://www.blender.org/", "title": "Blender Official Website", "description": "" },
        { "id": "…", "type": "checklist", "x": 0, "y": 0, "w": 280, "h": 111, "rotation": 0, "locked": false,
          "title": "Chapter 1 — to do", "frame": "none|box", "color": "#ffffff", "showProgress": true,
          "fontSize": 16, "fontFamily": "Inter", "textColor": "#1f2430",
          "items": [ { "id": "…", "text": "Describe the storm", "done": true, "indent": 0 }, … ] },
        { "id": "…", "type": "shape", "x": 0, "y": 0, "w": 160, "h": 100, "rotation": 0, "locked": false,
          "kind": "rect|ellipse", "fill": "transparent", "stroke": "#3b82f6", "strokeWidth": 2 },
        { "id": "…", "type": "stroke", "x": 0, "y": 0, "w": 0, "h": 0, "rotation": 0, "locked": false,
          "points": [[x, y, pressure], …], "color": "#1f2937", "size": 4, "opacity": 1,
          "pressureSource": "pen|simulated" }
      ]
    }
  ]
}
```

Units: world pixels at zoom 1. Pressure ∈ [0,1] exactly as the device reported it.

For images, `w` and `mediaH` describe the image itself; `h` is the full object height and includes the optional note area when `noteEnabled` is true. New images default to `noteEnabled: false`. The existing `caption` remains a short overlay on the picture; `noteText` is a separate multiline field beneath it. The note area grows or shrinks with wrapping as the image width changes.

`checklist` was added to v2 without a version bump because it is purely additive: an older build that
does not know the type drops the object on load (loader rule 3) rather than failing, and all required
fields are repaired on load (missing `id`s regenerated, non-boolean `done` → false, empty list → one
blank row). Row height is derived from the content, so `h` is advisory and recomputed after load.

## Format version 3 (0.2.0): connectors

`formatVersion` is now 3. v2 files load unchanged (the bump exists so a 0.1 build refuses a file it
cannot fully show instead of silently dropping the connectors). One object type was added:

```jsonc
{ "id": "…", "type": "connector", "x": 0, "y": 0, "w": 0, "h": 0, "rotation": 0, "locked": false,
  "from": { "objectId": "abc" | null, "x": 280, "y": 250 },   // attached end: objectId set, x/y = last anchor
  "to":   { "objectId": null, "x": 900, "y": 420 },           // free end: x/y is the point itself
  "style": "curved" | "orthogonal" | "straight",   // 0.4.0: "curved" (default) — missing/unknown → curved
  "stroke": "#64748b", "strokeWidth": 2, "arrowStart": false, "arrowEnd": true, "label": "",
  "points": [[280, 250], [402, 250], [402, 420], [900, 420]] } // cached route (world px)
```

Rules: `points`, `x/y/w/h` and the end coordinates are **derived** — the loader re-routes every
connector after sanitising (`relinkConnectors`), so hand-edited or stale geometry is harmless. A
connector whose target object no longer exists becomes free at the last anchor position. Routing
(`app/src/model/routing.ts`) leaves/enters attached objects perpendicular to the facing side, keeps
`ROUTE_MARGIN` (18 px) clearance from other notes/shapes/images/links/checklists (never pen strokes
or other connectors), and uses a sparse-grid A* with a turn penalty; if an obstacle crowds an end so
the margin cannot be kept, the line still goes around its body rather than through it.

## Format version 4 — relative connector anchors and framed-image captions

v4 added relative connector attachment anchors and an optional image frame/caption layout. v3 and older images load as plain images; connector ends gain a centred side anchor when needed.

## Format version 5 — image-first bounds and optional notes below images

v5 keeps the original image/caption behavior and adds an optional multiline note beneath the image. The `mediaH` field is independent of total object `h`, so image resizing always operates on the image itself while the note text reflows to the current width. Existing v4 frame text migrates into `noteText`; v4 plain-image captions remain in `caption`.

### Planned object types (schema sketch — added with their milestones)

| type | milestone | key fields |
|---|---|---|
| `text` (rich) | M3 | `doc` (ProseMirror JSON), `style` (font, size, align, lineHeight), `kind: 'note' \| 'manuscript'` |
| `image` | M2/M5 | `asset`, `naturalW/H`, `crop {x,y,w,h}`, `opacity`, `border`, `caption` |
| `group` | M3 | `children: id[]` |
| `checklist` (extend) | M3 | adds `due`, `priority` per item; `indent` already stored (0–3) |
| `link` | M5 | `url`, `title`, `description`, `icon asset`, `thumbnail asset` |
| `audio` | M5 | `asset`/`external`, `title`, `loop`, `volume` |
| `boardLink` | M6 | `boardId` |
| `frame`/template regions | M6 | `title`, `children` |

### Loading rules (implemented in `model/document.ts`)
1. Not JSON / no `formatVersion` → refuse with a clear message.
2. `formatVersion` **greater** than ours → refuse ("saved by a newer version") — never load-and-lose.
3. Older version → run the migration chain, then validate.
4. Per-object sanitising: missing numbers get defaults, out-of-range pressure is clamped, unknown
   object `type`s are dropped **but the file still opens**; an invalid board never prevents the others
   from loading; zero boards → one empty board is created.

### Writing rules (implemented in `desktop/main.cjs`)
- Write to `.<name>.tmp-<pid>-<ts>` in the same directory, `fsync`, then `rename` over the target
  (atomic on POSIX).
- Before overwriting a user file: rotate `name.bak1 → .bak2 → .bak3`, copy current → `.bak1`.
- Autosave goes to `$XDG_CONFIG_HOME/infinite-canvas/autosave.icanvas.json` (same atomic write),
  independent of the user's file; restored on next launch if present.

### IDs
`nanoid(12)` — collision-safe, URL-safe, short enough to read in a diff.

## Preferences (not part of the project)
`prefs.json` in userData: theme, pen settings, last location, recent files, window bounds.

## 0.4.0 additions (still format version 3)

Purely additive, so no version bump; 0.2/0.3 builds load 0.4 files and simply ignore what they don't know.

* **Connector `style: "curved"`** — the new default. A smooth cubic Bézier that leaves and enters its
  objects perpendicular to the attached sides (node-editor style). If the direct curve would cross
  another object or sweep back through its own terminals, the router falls back to the obstacle-avoiding
  orthogonal route with rounded (filleted) elbows, so it never shows a hard corner. Files that say
  `"orthogonal"` or `"straight"` keep that style; a missing style now means curved.
* **Text highlights** live *inside* `text` as `==marker==` runs (the Obsidian / Markdown-extra
  convention), e.g. `"Plan the ==launch== week"`. The display turns each run into a coloured `<mark>`;
  the editor shows the markers so they can be removed by hand. Markers that are empty (`====`),
  unbalanced, or span a newline are rendered literally. Keeping highlights in the string means
  undo, search, copy-paste and older builds all work with zero special cases.
* **`note.highlightColor`** (optional, CSS colour) — background for that note's highlight runs.
  Omitted → the first entry of `HIGHLIGHT_COLORS` (`#fde68a`).
* **New `fontFamily` names**: `Nunito`, `Manrope`, `Lora`, `Playfair Display`, `Source Serif`,
  `Caveat`, `JetBrains Mono` (all bundled, OFL). The old names `Serif` and `Mono` still load and
  resolve to Source Serif / JetBrains Mono.
