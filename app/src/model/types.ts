/**
 * Infinite Canvas project data model.
 *
 * This file is the single source of truth for what is stored on disk.
 * Any change to these types MUST be accompanied by a bump of FORMAT_VERSION
 * and a migration step in `document.ts`.
 *
 * Design rules:
 *  - World units are "canvas pixels at zoom 1".
 *  - Every object has a position (x, y), a size (w, h), a rotation (radians,
 *    reserved for Milestone 2 UI), a lock flag and type-specific content.
 *  - Z-order is the order of the `objects` array (last = top).
 *  - No absolute file-system paths are ever stored (see docs/04).
 */

/**
 * Version history:
 *  1 — notes, shapes, strokes.
 *  2 — note.kind ('text' | 'box'), fontFamily, textColor; image & link objects; project.assets.
 *      v1 files load unchanged (all new fields have defaults).
 *  3 — checklist objects and routed connectors.
 *  4 — relative connector attachment anchors and framed-image captions.
 *      Older files load with centred connector anchors and plain images.
 *  5 — image-first bounds, preserved image captions, and an optional editable note below an image.
 */
export const FORMAT_VERSION = 5 as const;

/** Optional note layout below an image, in world units. */
export const IMAGE_NOTE_GAP = 8;
export const IMAGE_NOTE_MIN_HEIGHT = 64;

export type ConnectorSide = 'n' | 's' | 'e' | 'w';
export interface ConnectorAnchor {
  /** Which side of the target object's rectangle the connector touches. */
  side: ConnectorSide;
  /** Position along that side, normalized from 0 (start) to 1 (end). */
  offset: number;
}

export type ObjectId = string;
export type BoardId = string;

export interface ObjectBase {
  id: ObjectId;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Radians. Rotation UI arrives in Milestone 2; the field exists now so files do not need migrating. */
  rotation: number;
  locked: boolean;
}

/**
 * Text object. `kind: 'text'` is free text with no background (default for double-click);
 * `kind: 'box'` is a card with a background colour and a 1 px border.
 * Rich text (TipTap document) replaces `text` in Milestone 3 via migration.
 */
export interface NoteObject extends ObjectBase {
  type: 'note';
  kind: 'text' | 'box';
  text: string;
  /** Background colour (box only). */
  color: string;
  textColor: string;
  fontSize: number;
  /** One of FONT_FAMILIES keys or any CSS font-family string. */
  fontFamily: string;
  /** Background of ==highlighted== spans in `text` (marker syntax, see highlight.ts). Default HIGHLIGHT_COLORS[0]. */
  highlightColor?: string;
}

/**
 * Image. Either embedded (`assetId` → project.assets, portable) or external (`src` URL, e.g.
 * an image dragged from a website that could not be downloaded — rendered when online).
 */
export interface ImageObject extends ObjectBase {
  type: 'image';
  assetId: string | null;
  src: string | null;
  naturalW: number;
  naturalH: number;
  opacity: number;
  borderWidth: number;
  /** Height of the image itself. `h` is the full object height when a note is enabled. */
  mediaH: number;
  /** Existing short caption, drawn over the bottom of the image. */
  caption: string;
  /** Optional multiline note area below the image. Off by default; note text is retained when hidden. */
  noteEnabled: boolean;
  noteText: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
  /** 0 = top level, 1 = indented sub-task. */
  indent: number;
}

/**
 * Checkbox list. A single object holds all rows, so the checkbox and its text (and the
 * whole list) move, resize, copy and delete together. Height is automatic.
 */
export interface ChecklistObject extends ObjectBase {
  type: 'checklist';
  title: string;
  items: ChecklistItem[];
  fontSize: number;
  fontFamily: string;
  textColor: string;
  /** 'none' = bare checkboxes on the canvas; 'box' = bordered card. */
  frame: 'none' | 'box';
  color: string;
  showProgress: boolean;
}

/** A website link with a display name that is independent of the URL. */
export interface LinkObject extends ObjectBase {
  type: 'link';
  url: string;
  title: string;
  description: string;
}

export interface ShapeObject extends ObjectBase {
  type: 'shape';
  kind: 'rect' | 'ellipse';
  fill: string;
  stroke: string;
  strokeWidth: number;
}

/**
 * Freehand pen stroke. Points are world coordinates with pressure in [0, 1].
 * Pressure is preserved exactly as reported by the input device so the stroke
 * can be re-rendered with different brush settings later.
 */
export interface StrokeObject extends ObjectBase {
  type: 'stroke';
  /** [x, y, pressure] triples. */
  points: [number, number, number][];
  color: string;
  /** Base size in world units at pressure 0.5. */
  size: number;
  opacity: number;
  /** Whether pressure came from a real pen (true) or was simulated from velocity (false). */
  pressureSource: 'pen' | 'simulated';
}

/** One end of a connector: attached to an object (follows it) or free at a world point. */
export interface ConnectorEnd {
  /** Object this end is attached to, or null for a free end. */
  objectId: ObjectId | null;
  /** World position. For attached ends this is the last computed anchor (kept so the end stays put if the object is deleted). */
  x: number;
  y: number;
  /** Relative side + offset; keeps the connector attached to the exact point when the target moves/resizes. */
  anchor?: ConnectorAnchor;
}

/**
 * Connector line between two things. Ends snap magnetically to objects; the path is routed
 * automatically (orthogonal, avoiding other objects) and re-routed whenever anything moves.
 * `points` is the routed polyline (derived; recomputed on load and on every board change).
 */
export interface ConnectorObject extends ObjectBase {
  type: 'connector';
  from: ConnectorEnd;
  to: ConnectorEnd;
  /** curved = smooth Bézier (node-editor style) that still steers around objects; orthogonal = right-angle elbows; straight. */
  style: 'curved' | 'orthogonal' | 'straight';
  stroke: string;
  strokeWidth: number;
  arrowStart: boolean;
  arrowEnd: boolean;
  label: string;
  points: [number, number][];
}

export type BoardObject = NoteObject | ShapeObject | StrokeObject | ImageObject | LinkObject | ChecklistObject | ConnectorObject;
export type ObjectType = BoardObject['type'];

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface Board {
  id: BoardId;
  name: string;
  camera: Camera;
  objects: BoardObject[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSettings {
  grid: 'none' | 'dots' | 'lines';
  gridSize: number;
  /** Background colour override; null = follow theme. */
  canvasColor: string | null;
  snapToGrid: boolean;
}

/** Embedded binary asset (images). Content-addressed id = sha256 prefix of the bytes. */
export interface Asset {
  id: string;
  mime: string;
  /** data: URL. Milestone 7 moves large assets to an assets/ folder next to the project file. */
  data: string;
  name: string;
  bytes: number;
}

export interface Project {
  formatVersion: typeof FORMAT_VERSION;
  id: string;
  name: string;
  boards: Board[];
  assets: Record<string, Asset>;
  settings: ProjectSettings;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_SETTINGS: ProjectSettings = {
  grid: 'dots',
  gridSize: 32,
  canvasColor: null,
  snapToGrid: false,
};

export const NOTE_COLORS = ['#ffffff', '#fff8b8', '#ffd6a5', '#caffbf', '#9bf6ff', '#bdb2ff', '#ffc6ff'] as const;

/** All bundled (OFL) so boards look identical on every machine, offline. Keys are shown in the font menu. */
export const FONT_FAMILIES: Record<string, string> = {
  Inter: "'Inter', 'Segoe UI', Roboto, 'Noto Sans', Cantarell, system-ui, sans-serif",
  Nunito: "'Nunito', 'Inter', system-ui, sans-serif",
  Manrope: "'Manrope', 'Inter', system-ui, sans-serif",
  Lora: "'Lora', 'Source Serif 4', Georgia, serif",
  'Playfair Display': "'Playfair Display', 'Lora', Georgia, serif",
  'Source Serif': "'Source Serif 4', 'Noto Serif', 'Liberation Serif', Georgia, serif",
  Caveat: "'Caveat', 'Segoe Print', 'Comic Neue', cursive",
  'JetBrains Mono': "'JetBrains Mono', 'Fira Code', 'DejaVu Sans Mono', ui-monospace, monospace",
};
export const DEFAULT_FONT = 'Inter';
/** Names used by older files; resolved to the bundled families above. */
export const FONT_ALIASES: Record<string, string> = { Serif: 'Source Serif', Mono: 'JetBrains Mono' };
/** Marker colours for ==highlighted== text. */
export const HIGHLIGHT_COLORS = ['#fde68a', '#bbf7d0', '#fbcfe8', '#bfdbfe', '#fed7aa', '#ddd6fe'] as const;
