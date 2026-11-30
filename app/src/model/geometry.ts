import type { BoardObject, Camera } from './types';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export function boxOf(o: BoardObject): Box {
  return { x: o.x, y: o.y, w: o.w, h: o.h };
}

export function normalizeBox(a: Point, b: Point): Box {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(a.x - b.x),
    h: Math.abs(a.y - b.y),
  };
}

export function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function contains(outer: Box, inner: Box): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.w <= outer.x + outer.w &&
    inner.y + inner.h <= outer.y + outer.h
  );
}

export function pointInBox(p: Point, b: Box, pad = 0): boolean {
  return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad;
}

export function unionBoxes(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const b of boxes) {
    x1 = Math.min(x1, b.x);
    y1 = Math.min(y1, b.y);
    x2 = Math.max(x2, b.x + b.w);
    y2 = Math.max(y2, b.y + b.h);
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function expandBox(b: Box, pad: number): Box {
  return { x: b.x - pad, y: b.y - pad, w: b.w + pad * 2, h: b.h + pad * 2 };
}

/** Screen (CSS px relative to the viewport element) -> world. */
export function screenToWorld(p: Point, cam: Camera): Point {
  return { x: (p.x - cam.x) / cam.zoom, y: (p.y - cam.y) / cam.zoom };
}

/** World -> screen (CSS px relative to the viewport element). */
export function worldToScreen(p: Point, cam: Camera): Point {
  return { x: p.x * cam.zoom + cam.x, y: p.y * cam.zoom + cam.y };
}

/** The world-space rectangle currently visible in a viewport of the given CSS size. */
export function visibleWorldRect(cam: Camera, viewportW: number, viewportH: number): Box {
  const tl = screenToWorld({ x: 0, y: 0 }, cam);
  const br = screenToWorld({ x: viewportW, y: viewportH }, cam);
  return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
}

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 16;

export function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
}

/** Zoom the camera by `factor` keeping the screen point `anchor` fixed. */
export function zoomAround(cam: Camera, factor: number, anchor: Point): Camera {
  const zoom = clampZoom(cam.zoom * factor);
  const k = zoom / cam.zoom;
  return {
    zoom,
    x: anchor.x - (anchor.x - cam.x) * k,
    y: anchor.y - (anchor.y - cam.y) * k,
  };
}

/** Camera that fits `box` inside a viewport with padding. */
export function cameraToFit(box: Box, viewportW: number, viewportH: number, padding = 64): Camera {
  const availW = Math.max(1, viewportW - padding * 2);
  const availH = Math.max(1, viewportH - padding * 2);
  const zoom = clampZoom(Math.min(availW / Math.max(box.w, 1), availH / Math.max(box.h, 1), 2));
  return {
    zoom,
    x: viewportW / 2 - (box.x + box.w / 2) * zoom,
    y: viewportH / 2 - (box.y + box.h / 2) * zoom,
  };
}

/** Distance from point p to segment ab. */
export function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = a.x + t * dx;
  const cy = a.y + t * dy;
  return Math.hypot(p.x - cx, p.y - cy);
}

export function snap(v: number, grid: number): number {
  return Math.round(v / grid) * grid;
}
