import { getStroke } from 'perfect-freehand';
import type { StrokeObject } from '../model/types';
import { distToSegment, type Point } from '../model/geometry';

/**
 * Convert an outline polygon (from perfect-freehand) to an SVG path string
 * using quadratic curves between midpoints for smooth edges.
 */
export function outlineToPath(outline: number[][]): string {
  if (outline.length < 2) return '';
  const d: string[] = [];
  const [x0, y0] = outline[0];
  d.push(`M${x0.toFixed(2)} ${y0.toFixed(2)}`);
  for (let i = 1; i < outline.length; i++) {
    const [x1, y1] = outline[i];
    const [x2, y2] = outline[(i + 1) % outline.length];
    d.push(`Q${x1.toFixed(2)} ${y1.toFixed(2)} ${((x1 + x2) / 2).toFixed(2)} ${((y1 + y2) / 2).toFixed(2)}`);
  }
  d.push('Z');
  return d.join(' ');
}

export interface StrokeStyle {
  size: number;
  pressureSource: 'pen' | 'simulated';
  streamline?: number;
  /** true while the stroke is still being drawn (keeps the end from tapering prematurely). */
  live?: boolean;
}

export function strokeToPath(points: [number, number, number][], style: StrokeStyle): string {
  const outline = getStroke(points, {
    size: style.size,
    thinning: 0.6,
    smoothing: 0.5,
    streamline: style.streamline ?? 0.45,
    // Real pen: trust the hardware pressure. Mouse: derive pressure from velocity.
    simulatePressure: style.pressureSource !== 'pen',
    last: !style.live,
    start: { taper: 0, cap: true },
    end: { taper: 0, cap: true },
  });
  return outlineToPath(outline);
}

/** Cache of rendered paths keyed by object identity (objects are immutable, so this is safe). */
const pathCache = new WeakMap<StrokeObject, string>();

export function cachedStrokePath(s: StrokeObject, streamline: number): string {
  let p = pathCache.get(s);
  if (!p) {
    p = strokeToPath(s.points, { size: s.size, pressureSource: s.pressureSource, streamline });
    pathCache.set(s, p);
  }
  return p;
}

/** Does a world-space point lie within `radius` of the stroke's centre-line? */
export function strokeHit(s: StrokeObject, p: Point, radius: number): boolean {
  const r = radius + s.size / 2;
  if (p.x < s.x - r || p.y < s.y - r || p.x > s.x + s.w + r || p.y > s.y + s.h + r) return false;
  const pts = s.points;
  if (pts.length === 1) return Math.hypot(pts[0][0] - p.x, pts[0][1] - p.y) <= r;
  for (let i = 1; i < pts.length; i++) {
    if (distToSegment(p, { x: pts[i - 1][0], y: pts[i - 1][1] }, { x: pts[i][0], y: pts[i][1] }) <= r) return true;
  }
  return false;
}
