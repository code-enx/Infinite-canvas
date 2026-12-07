/**
 * Pure functions for creating, validating, serialising and migrating projects.
 * No React, no DOM, no platform access — this module is fully unit-tested.
 */
import { nanoid } from 'nanoid';
import {
  DEFAULT_FONT,
  DEFAULT_SETTINGS,
  FORMAT_VERSION,
  IMAGE_NOTE_GAP,
  IMAGE_NOTE_MIN_HEIGHT,
  type Asset,
  type Board,
  type BoardObject,
  type Camera,
  type ChecklistItem,
  type ChecklistObject,
  type ConnectorAnchor,
  type ConnectorObject,
  type ImageObject,
  type LinkObject,
  type NoteObject,
  type Project,
  type ShapeObject,
  type StrokeObject,
} from './types';
import type { Box } from './geometry';
import { relinkConnectors } from './routing';

export const FILE_EXTENSION = '.icanvas.json';

const now = () => new Date().toISOString();

export function newId(): string {
  return nanoid(12);
}

export function createBoard(name = 'Untitled board'): Board {
  const t = now();
  return { id: newId(), name, camera: { x: 0, y: 0, zoom: 1 }, objects: [], createdAt: t, updatedAt: t };
}

export function createProject(name = 'Untitled project'): Project {
  const t = now();
  return {
    formatVersion: FORMAT_VERSION,
    id: newId(),
    name,
    boards: [createBoard('Main board')],
    assets: {},
    settings: { ...DEFAULT_SETTINGS },
    createdAt: t,
    updatedAt: t,
  };
}

export function createNote(x: number, y: number, partial: Partial<NoteObject> = {}): NoteObject {
  const kind = partial.kind ?? 'text';
  return {
    id: newId(),
    type: 'note',
    kind,
    x,
    y,
    w: kind === 'box' ? 240 : 260,
    h: kind === 'box' ? 120 : 40,
    rotation: 0,
    locked: false,
    text: '',
    color: '#ffffff',
    textColor: '#1f2430',
    fontSize: 16,
    fontFamily: DEFAULT_FONT,
    ...partial,
  };
}

export function createImage(x: number, y: number, partial: Partial<ImageObject> & { naturalW: number; naturalH: number }): ImageObject {
  // New images retain the original plain-image behavior. A note area is an explicit opt-in.
  const scale = Math.min(1, 480 / Math.max(partial.naturalW, partial.naturalH, 1));
  const naturalDisplayW = Math.max(16, Math.round(partial.naturalW * scale));
  const noteEnabled = partial.noteEnabled ?? false;
  const w = Math.max(16, partial.w ?? naturalDisplayW);
  const aspectHeight = Math.max(16, w * partial.naturalH / Math.max(1, partial.naturalW));
  const mediaH = Math.max(16, partial.mediaH ?? (!noteEnabled && partial.h !== undefined ? partial.h : aspectHeight));
  const noteH = noteEnabled ? Math.max(IMAGE_NOTE_MIN_HEIGHT, (partial.h ?? 0) - mediaH - IMAGE_NOTE_GAP) : 0;
  const totalH = noteEnabled ? Math.max(partial.h ?? 0, mediaH + IMAGE_NOTE_GAP + noteH) : (partial.h ?? mediaH);
  const image: ImageObject = {
    id: newId(),
    type: 'image',
    x,
    y,
    w,
    h: totalH,
    rotation: 0,
    locked: false,
    assetId: null,
    src: null,
    opacity: 1,
    borderWidth: 0,
    mediaH,
    caption: '',
    noteEnabled,
    noteText: '',
    ...partial,
  };
  image.w = w;
  image.h = totalH;
  image.mediaH = mediaH;
  image.noteEnabled = noteEnabled;
  return image;
}

/** Rectangle occupied by the image pixels, excluding an optional note below it. */
export function imageContentBox(image: ImageObject): { x: number; y: number; w: number; h: number } {
  return { x: image.x, y: image.y, w: image.w, h: Math.max(16, image.mediaH ?? image.h) };
}

/** Height of the optional note body, excluding the gap above it. */
export function imageNoteAreaHeight(image: ImageObject): number {
  if (!image.noteEnabled) return 0;
  return Math.max(IMAGE_NOTE_MIN_HEIGHT, image.h - imageContentBox(image).h - IMAGE_NOTE_GAP);
}

/** Enable or hide the note below an image without changing the image's position or size. */
export function withImageNote(image: ImageObject, noteEnabled: boolean): ImageObject {
  if (image.noteEnabled === noteEnabled) return image;
  const media = imageContentBox(image);
  return {
    ...image,
    noteEnabled,
    w: media.w,
    mediaH: media.h,
    h: media.h + (noteEnabled ? IMAGE_NOTE_GAP + IMAGE_NOTE_MIN_HEIGHT : 0),
  };
}

/** Restore the image pixels to their source dimensions; an attached note stays below them. */
export function imageOriginalSize(image: ImageObject): Pick<ImageObject, 'w' | 'h' | 'mediaH'> {
  const noteH = image.noteEnabled ? imageNoteAreaHeight(image) : 0;
  return {
    w: image.naturalW,
    mediaH: image.naturalH,
    h: image.naturalH + (image.noteEnabled ? IMAGE_NOTE_GAP + noteH : 0),
  };
}

export function createLink(x: number, y: number, partial: Partial<LinkObject> = {}): LinkObject {
  return {
    id: newId(),
    type: 'link',
    x,
    y,
    w: 280,
    h: 84,
    rotation: 0,
    locked: false,
    url: '',
    title: '',
    description: '',
    ...partial,
  };
}

export function createChecklistItem(text = '', indent = 0): ChecklistItem {
  return { id: newId(), text, done: false, indent };
}

export function createChecklist(x: number, y: number, partial: Partial<ChecklistObject> = {}): ChecklistObject {
  return {
    id: newId(),
    type: 'checklist',
    x,
    y,
    w: 280,
    h: 44,
    rotation: 0,
    locked: false,
    title: '',
    items: [createChecklistItem()],
    fontSize: 15,
    fontFamily: DEFAULT_FONT,
    textColor: '#1f2430',
    frame: 'none',
    color: '#ffffff',
    showProgress: true,
    ...partial,
  };
}

/** Normalise a user-typed URL: add https:// when a scheme is missing. Returns null if hopeless. */
export function normalizeUrl(input: string): string | null {
  const t = input.trim();
  if (!t) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`;
  try {
    const u = new URL(withScheme);
    if (!['http:', 'https:', 'mailto:', 'file:'].includes(u.protocol)) return null;
    return u.href;
  } catch {
    return null;
  }
}

export function isProbablyUrl(text: string): boolean {
  const t = text.trim();
  if (/\s/.test(t)) return false;
  return /^(https?:\/\/|www\.)/i.test(t) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t);
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function createShape(box: Box, kind: ShapeObject['kind'], partial: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id: newId(),
    type: 'shape',
    kind,
    ...box,
    rotation: 0,
    locked: false,
    fill: 'transparent',
    stroke: '#3b82f6',
    strokeWidth: 2,
    ...partial,
  };
}

export function createConnector(
  from: ConnectorObject['from'],
  to: ConnectorObject['to'],
  partial: Partial<ConnectorObject> = {},
): ConnectorObject {
  return {
    id: newId(),
    type: 'connector',
    x: Math.min(from.x, to.x),
    y: Math.min(from.y, to.y),
    w: Math.max(1, Math.abs(to.x - from.x)),
    h: Math.max(1, Math.abs(to.y - from.y)),
    rotation: 0,
    locked: false,
    from,
    to,
    style: 'curved',
    stroke: '#64748b',
    strokeWidth: 2,
    arrowStart: false,
    arrowEnd: true,
    label: '',
    points: [[from.x, from.y], [to.x, to.y]],
    ...partial,
  };
}

export function strokeBounds(points: [number, number, number][], size: number): Box {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const [x, y] of points) {
    if (x < x1) x1 = x;
    if (y < y1) y1 = y;
    if (x > x2) x2 = x;
    if (y > y2) y2 = y;
  }
  const pad = size; // max possible half-width + a margin
  return { x: x1 - pad, y: y1 - pad, w: x2 - x1 + pad * 2, h: y2 - y1 + pad * 2 };
}

export function createStroke(
  points: [number, number, number][],
  opts: { color: string; size: number; opacity: number; pressureSource: StrokeObject['pressureSource'] },
): StrokeObject {
  const b = strokeBounds(points, opts.size);
  return { id: newId(), type: 'stroke', ...b, rotation: 0, locked: false, points, ...opts };
}

/** Deep-clone an object with a fresh id, offset by (dx, dy). */
export function cloneObject<T extends BoardObject>(o: T, dx = 0, dy = 0): T {
  const copy: BoardObject = structuredClone(o);
  copy.id = newId();
  copy.x += dx;
  copy.y += dy;
  if (copy.type === 'stroke') {
    copy.points = copy.points.map(([x, y, p]) => [x + dx, y + dy, p]);
  }
  if (copy.type === 'connector') {
    copy.points = copy.points.map(([x, y]) => [x + dx, y + dy]);
    copy.from = { ...copy.from, x: copy.from.x + dx, y: copy.from.y + dy };
    copy.to = { ...copy.to, x: copy.to.x + dx, y: copy.to.y + dy };
  }
  return copy as T;
}

/**
 * Clone a set of objects together: connectors keep pointing at the copies of their targets when
 * those are part of the set, and detach (staying in place) when they are not.
 */
export function cloneObjects(objs: BoardObject[], dx = 0, dy = 0): BoardObject[] {
  const idMap = new Map<string, string>();
  const copies = objs.map((o) => { const c = cloneObject(o, dx, dy); idMap.set(o.id, c.id); return c; });
  return copies.map((c) => {
    if (c.type !== 'connector') return c;
    const remap = (e: ConnectorObject['from']) => {
      const objectId = e.objectId ? idMap.get(e.objectId) ?? null : null;
      return { ...e, objectId, ...(!objectId ? { anchor: undefined } : {}) };
    };
    return { ...c, from: remap(c.from), to: remap(c.to) };
  });
}

export function translateObject<T extends BoardObject>(o: T, dx: number, dy: number): T {
  if (dx === 0 && dy === 0) return o;
  const moved = { ...o, x: o.x + dx, y: o.y + dy } as T;
  if (moved.type === 'stroke') {
    moved.points = moved.points.map(([x, y, p]) => [x + dx, y + dy, p]);
  }
  if (moved.type === 'connector') {
    // Attached ends follow their objects; only free ends (and the cached route) move with the selection.
    moved.points = moved.points.map(([x, y]) => [x + dx, y + dy]);
    moved.from = { ...moved.from, x: moved.from.x + dx, y: moved.from.y + dy };
    moved.to = { ...moved.to, x: moved.to.x + dx, y: moved.to.y + dy };
  }
  return moved;
}

// ---------------------------------------------------------------------------
// Serialisation, validation and migration
// ---------------------------------------------------------------------------

export class ProjectFormatError extends Error {}

/** Ids of assets referenced by at least one object. */
export function referencedAssetIds(p: Project): Set<string> {
  const ids = new Set<string>();
  for (const b of p.boards) for (const o of b.objects) if (o.type === 'image' && o.assetId) ids.add(o.assetId);
  return ids;
}

/** Serialise for saving. Unreferenced assets are garbage-collected so deleted images do not bloat the file. */
export function serializeProject(p: Project): string {
  const keep = referencedAssetIds(p);
  const assets: Record<string, Asset> = {};
  for (const id of Object.keys(p.assets)) if (keep.has(id)) assets[id] = p.assets[id];
  // Assets are large; emit them compactly, the rest pretty-printed for diff-ability.
  return JSON.stringify({ ...p, assets, updatedAt: now() }, null, 1);
}

function sanitizeAsset(id: string, raw: unknown): Asset | null {
  if (!isObj(raw) || typeof raw.data !== 'string' || !raw.data.startsWith('data:')) return null;
  return { id, mime: str(raw.mime, 'application/octet-stream'), data: raw.data, name: str(raw.name, id), bytes: num(raw.bytes, raw.data.length) };
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function str(v: unknown, fallback: string): string {
  return typeof v === 'string' ? v : fallback;
}

function sanitizeObject(raw: unknown): BoardObject | null {
  if (!isObj(raw) || typeof raw.type !== 'string' || typeof raw.id !== 'string') return null;
  const base = {
    id: raw.id,
    x: num(raw.x, 0),
    y: num(raw.y, 0),
    w: Math.max(1, num(raw.w, 100)),
    h: Math.max(1, num(raw.h, 100)),
    rotation: num(raw.rotation, 0),
    locked: raw.locked === true,
  };
  switch (raw.type) {
    case 'note':
      return {
        ...base,
        type: 'note',
        // v1 notes were all coloured cards → treat them as boxes.
        kind: raw.kind === 'text' ? 'text' : 'box',
        text: str(raw.text, ''),
        color: str(raw.color, '#ffffff'),
        textColor: str(raw.textColor, '#1f2430'),
        fontSize: num(raw.fontSize, 16),
        fontFamily: str(raw.fontFamily, DEFAULT_FONT),
        ...(typeof raw.highlightColor === 'string' ? { highlightColor: raw.highlightColor } : {}),
      };
    case 'image': {
      const assetId = typeof raw.assetId === 'string' ? raw.assetId : null;
      const src = typeof raw.src === 'string' && /^(https?:|data:|file:)/i.test(raw.src) ? raw.src : null;
      if (!assetId && !src) return null;
      const naturalW = Math.max(1, num(raw.naturalW, base.w));
      const naturalH = Math.max(1, num(raw.naturalH, base.h));
      const hasV5ImageFields = typeof raw.noteEnabled === 'boolean' || typeof raw.noteText === 'string' || typeof raw.mediaH === 'number';
      let x = base.x;
      let y = base.y;
      let w = base.w;
      let h = base.h;
      let mediaH: number;
      let noteEnabled: boolean;
      let noteText: string;
      let caption: string;

      if (hasV5ImageFields) {
        noteEnabled = raw.noteEnabled === true;
        mediaH = Math.max(16, num(raw.mediaH, noteEnabled ? w * naturalH / naturalW : h));
        noteText = str(raw.noteText, '');
        caption = str(raw.caption, '');
        h = noteEnabled ? Math.max(h, mediaH + IMAGE_NOTE_GAP + IMAGE_NOTE_MIN_HEIGHT) : mediaH;
      } else if (raw.frame === true) {
        // v4 stored an outer card in x/y/w/h and used caption as its editable text body.
        // Convert it to an image-first object with an optional note below; keep the picture's
        // visible position and source ratio, and move the old body into noteText.
        const inset = 9; // old padding (8) + border (1)
        x = base.x + inset;
        y = base.y + inset;
        w = Math.max(16, base.w - inset * 2);
        mediaH = Math.max(16, w * naturalH / naturalW);
        noteEnabled = true;
        noteText = str(raw.caption, '');
        caption = '';
        h = mediaH + IMAGE_NOTE_GAP + IMAGE_NOTE_MIN_HEIGHT;
      } else {
        // v3 and older images, plus v4 plain images, retain the original image/caption behavior.
        mediaH = Math.max(16, base.h);
        noteEnabled = false;
        noteText = '';
        caption = str(raw.caption, '');
        h = mediaH;
      }

      return {
        ...base,
        type: 'image',
        x,
        y,
        w,
        h,
        assetId,
        src,
        naturalW,
        naturalH,
        opacity: Math.min(1, Math.max(0, num(raw.opacity, 1))),
        borderWidth: Math.max(0, num(raw.borderWidth, 0)),
        mediaH,
        caption,
        noteEnabled,
        noteText,
      };
    }
    case 'link':
      return { ...base, type: 'link', url: str(raw.url, ''), title: str(raw.title, ''), description: str(raw.description, '') };
    case 'checklist': {
      const items: ChecklistItem[] = Array.isArray(raw.items)
        ? raw.items
            .filter(isObj)
            .map((it) => ({ id: str(it.id, newId()), text: str(it.text, ''), done: it.done === true, indent: it.indent === 1 ? 1 : 0 }))
        : [];
      if (items.length === 0) items.push(createChecklistItem());
      return {
        ...base,
        type: 'checklist',
        title: str(raw.title, ''),
        items,
        fontSize: num(raw.fontSize, 15),
        fontFamily: str(raw.fontFamily, DEFAULT_FONT),
        textColor: str(raw.textColor, '#1f2430'),
        frame: raw.frame === 'box' ? 'box' : 'none',
        color: str(raw.color, '#ffffff'),
        showProgress: raw.showProgress !== false,
      };
    }
    case 'shape':
      return {
        ...base,
        type: 'shape',
        kind: raw.kind === 'ellipse' ? 'ellipse' : 'rect',
        fill: str(raw.fill, 'transparent'),
        stroke: str(raw.stroke, '#3b82f6'),
        strokeWidth: num(raw.strokeWidth, 2),
      };
    case 'stroke': {
      const pts = Array.isArray(raw.points)
        ? (raw.points
            .filter((p) => Array.isArray(p) && p.length >= 2)
            .map((p) => [num(p[0], 0), num(p[1], 0), Math.min(1, Math.max(0, num(p[2], 0.5)))]) as [number, number, number][])
        : [];
      if (pts.length === 0) return null;
      return {
        ...base,
        type: 'stroke',
        points: pts,
        color: str(raw.color, '#111111'),
        size: num(raw.size, 4),
        opacity: Math.min(1, Math.max(0, num(raw.opacity, 1))),
        pressureSource: raw.pressureSource === 'pen' ? 'pen' : 'simulated',
      };
    }
    case 'connector': {
      const end = (raw_: unknown): ConnectorObject['from'] | null => {
        if (!isObj(raw_)) return null;
        const objectId = typeof raw_.objectId === 'string' ? raw_.objectId : null;
        const side = isObj(raw_.anchor) ? raw_.anchor.side : undefined;
        const validSide = side === 'n' || side === 's' || side === 'e' || side === 'w';
        const anchor: ConnectorAnchor | undefined = objectId && validSide
          ? { side: side as ConnectorAnchor['side'], offset: Math.min(1, Math.max(0, num((raw_.anchor as Record<string, unknown>).offset, 0.5))) }
          : undefined;
        return {
          objectId,
          x: num(raw_.x, 0),
          y: num(raw_.y, 0),
          ...(anchor ? { anchor } : {}),
        };
      };
      const from = end(raw.from);
      const to = end(raw.to);
      if (!from || !to) return null;
      const pts = Array.isArray(raw.points) ? (raw.points.filter((p) => Array.isArray(p) && p.length >= 2).map((p) => [num(p[0], 0), num(p[1], 0)]) as [number, number][]) : [];
      return {
        ...base,
        type: 'connector',
        from,
        to,
        style: raw.style === 'straight' || raw.style === 'orthogonal' ? raw.style : 'curved',
        stroke: str(raw.stroke, '#64748b'),
        strokeWidth: Math.max(1, num(raw.strokeWidth, 2)),
        arrowStart: raw.arrowStart === true,
        arrowEnd: raw.arrowEnd !== false,
        label: str(raw.label, ''),
        points: pts.length >= 2 ? pts : [[from.x, from.y], [to.x, to.y]],
      };
    }
    default:
      // Unknown object types from a newer minor version are dropped but never crash the load.
      return null;
  }
}

function sanitizeCamera(raw: unknown): Camera {
  if (!isObj(raw)) return { x: 0, y: 0, zoom: 1 };
  return { x: num(raw.x, 0), y: num(raw.y, 0), zoom: Math.min(16, Math.max(0.02, num(raw.zoom, 1))) };
}

function sanitizeBoard(raw: unknown): Board | null {
  if (!isObj(raw) || typeof raw.id !== 'string') return null;
  const parsed = Array.isArray(raw.objects) ? raw.objects.map(sanitizeObject).filter((o): o is BoardObject => o !== null) : [];
  // Connector routes are derived data: always recompute on load (targets may have been edited by older versions).
  const objects = relinkConnectors(null, parsed);
  const t = now();
  return {
    id: raw.id,
    name: str(raw.name, 'Untitled board'),
    camera: sanitizeCamera(raw.camera),
    objects,
    createdAt: str(raw.createdAt, t),
    updatedAt: str(raw.updatedAt, t),
  };
}

/**
 * Parse project JSON. Throws ProjectFormatError for files we cannot understand.
 * Files from older format versions are migrated here; files from newer versions are refused
 * (we must never silently drop data we do not understand).
 */
export function parseProject(json: string): Project {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new ProjectFormatError('File is not valid JSON.');
  }
  if (!isObj(raw)) throw new ProjectFormatError('File does not contain a project object.');
  const version = raw.formatVersion;
  if (typeof version !== 'number') throw new ProjectFormatError('Missing formatVersion — not an Infinite Canvas project.');
  if (version > FORMAT_VERSION) {
    throw new ProjectFormatError(`This file was saved by a newer version (format ${version}). Please update the application.`);
  }
  // Migration chain. v1 → v2 supplies text/image/link defaults; v2 → v3 adds checklist/connectors;
  // v3 → v4 adds relative connector anchors and framed-image captions; v4 → v5 separates the legacy
  // caption from an optional note below the image and stores media height independently of total bounds.
  // sanitizeObject() implements these defaults and converts v4 image cards without discarding text.
  const assets: Record<string, Asset> = {};
  if (isObj(raw.assets)) for (const [id, a] of Object.entries(raw.assets)) { const s = sanitizeAsset(id, a); if (s) assets[id] = s; }
  const boards = Array.isArray(raw.boards) ? raw.boards.map(sanitizeBoard).filter((b): b is Board => b !== null) : [];
  if (boards.length === 0) boards.push(createBoard('Main board'));
  const t = now();
  const settings = isObj(raw.settings) ? raw.settings : {};
  return {
    formatVersion: FORMAT_VERSION,
    id: str(raw.id, newId()),
    name: str(raw.name, 'Untitled project'),
    boards,
    assets,
    settings: {
      grid: settings.grid === 'none' || settings.grid === 'lines' ? settings.grid : 'dots',
      gridSize: Math.max(4, num(settings.gridSize, DEFAULT_SETTINGS.gridSize)),
      canvasColor: typeof settings.canvasColor === 'string' ? settings.canvasColor : null,
      snapToGrid: settings.snapToGrid === true,
    },
    createdAt: str(raw.createdAt, t),
    updatedAt: str(raw.updatedAt, t),
  };
}

export function countWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}
