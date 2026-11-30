# 02 — Canvas Engine Comparison

Candidates: **tldraw SDK**, **Excalidraw**, **custom engine**. (Konva/Fabric/PixiJS were considered
as rendering substrates only; none provides whiteboard semantics and all would still require the
custom object/selection/connector layer, so they are listed under "custom" options.)

## Scorecard

Legend: ● full · ◐ partial / needs work · ○ missing or blocked

| Requirement | tldraw 4.x | Excalidraw 0.18 | Custom (chosen) |
|---|---|---|---|
| Infinite canvas, zoom/pan, culling | ● | ● | ● (built, M1) |
| Move / resize / rotate / group | ● | ● (no true groups, "frames") | ◐ M1 move+resize, rotate/group M2 |
| Connectors that stay attached | ● (arrow bindings) | ● (bound arrows) | ○ → M2 |
| Rich text (fonts, lists, headings, links) | ◐ limited rich text | ○ plain text only | ○ → M3 (TipTap) |
| Long-form writing object | ○ | ○ | ○ → M3 |
| Images | ● | ● | ○ → M2 |
| Freehand with pressure | ● (perfect-freehand) | ● (perfect-freehand) | ● (perfect-freehand, M1) |
| Eraser end / tilt data | ◐ | ◐ | ● exposed, used M4 |
| Audio player object | ○ (custom shape) | ○ not possible without fork | ○ → M5 |
| Checklist object | ○ (custom shape) | ○ not possible without fork | ○ → M3 |
| Link card with custom title | ○ (custom shape) | ◐ embeddable only | ○ → M5 |
| Custom object types (public API) | ● `ShapeUtil` | ○ not a public extension surface | ● by definition |
| Project/board model, multi-board | ○ (app concern) | ○ (app concern) | ● M1 |
| Local-first file format we control | ◐ snapshot JSON | ● JSON | ● versioned, documented |
| Licence | **tldraw SDK licence** — production requires a licence key since 4.0 (Sept 2025); hobby key is non-commercial + watermark; commercial is paid | **MIT** | MIT deps only |
| Bundle weight | large (~1 MB+) | ~317 KB gz + CDN fonts unless self-hosted | 65 KB gz (M1) |

## Notes per candidate

### tldraw
Technically the best fit: custom shapes render as React components, bindings model connectors,
and the editor API is excellent. **Blocked by licence**: since SDK 4.0 production use requires a
license key; without one the editor stops rendering after a few seconds; the free hobby licence is
non-commercial with a mandatory watermark; commercial licences are negotiated (reports of ~$6k/yr).
For a personal tool meant to last "years" and possibly be shared or sold, a dependency whose
runtime behaviour is gated by a key is unacceptable.

### Excalidraw
MIT, mature, and its drawing already uses pressure. But its element set is closed: audio players,
checklists with state, link cards and rich text would require forking the renderer. The
`renderEmbeddable` escape hatch renders arbitrary React, but such elements require a click to
activate, sit above everything else, and are excluded from exports. Long-form writing is impossible.

### Custom engine
Highest up-front cost, but every requirement in sections 3, 7, 8, 9 of the brief is a *new object
type*, which is exactly what the other two make hard. Reused MIT building blocks keep the custom
surface small:

- `perfect-freehand` (MIT) — pressure-aware ink outlines (used in M1)
- `zustand` (MIT) — state
- TipTap / ProseMirror (MIT) — rich text (M3)
- `nanoid` (MIT) — ids

Milestone 1 delivers the core engine (camera, culling, selection, transforms, history,
persistence) in ~1,900 lines including tests, which validates the approach.

## Decision

**Custom engine.** Rationale: licence safety, full control over object types, data format and
rendering strategy; the generic parts (ink, rich text) are covered by permissive libraries.
