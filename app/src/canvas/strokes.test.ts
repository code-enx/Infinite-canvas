import { describe, expect, it } from 'vitest';
import { strokeHit, strokeToPath } from './strokes';
import { createStroke } from '../model/document';
import { resizeBox } from './Canvas';
import { resizeImageBox } from './resize';

describe('pressure-sensitive stroke rendering', () => {
  it('real pen pressure changes the outline (thin vs thick)', () => {
    const line: [number, number, number][] = Array.from({ length: 20 }, (_, i) => [i * 5, 0, 0.5]);
    const thin = line.map(([x, y]) => [x, y, 0.1] as [number, number, number]);
    const thick = line.map(([x, y]) => [x, y, 1.0] as [number, number, number]);
    const area = (d: string) => {
      // crude: vertical extent from path numbers
      const ys = [...d.matchAll(/[\d.-]+ ([\d.-]+)/g)].map((m) => Number(m[1]));
      return Math.max(...ys) - Math.min(...ys);
    };
    const pThin = strokeToPath(thin, { size: 10, pressureSource: 'pen' });
    const pThick = strokeToPath(thick, { size: 10, pressureSource: 'pen' });
    expect(area(pThick)).toBeGreaterThan(area(pThin) * 1.5);
  });

  it('produces a closed SVG path and handles degenerate single-point strokes', () => {
    const d = strokeToPath([[0, 0, 0.5], [0.1, 0, 0.5]], { size: 8, pressureSource: 'pen' });
    expect(d.startsWith('M')).toBe(true);
    expect(d.endsWith('Z')).toBe(true);
    expect(strokeToPath([], { size: 8, pressureSource: 'pen' })).toBe('');
  });

  it('eraser hit-testing uses the stroke centre-line, not the bounding box', () => {
    // An L-shaped stroke: its bbox has a big empty corner.
    const s = createStroke([[0, 0, 0.5], [100, 0, 0.5], [100, 100, 0.5]], { color: '#000', size: 4, opacity: 1, pressureSource: 'pen' });
    expect(strokeHit(s, { x: 50, y: 1 }, 2)).toBe(true);
    expect(strokeHit(s, { x: 99, y: 60 }, 2)).toBe(true);
    expect(strokeHit(s, { x: 20, y: 80 }, 2)).toBe(false); // inside bbox, far from ink
  });
});

describe('resize handles', () => {
  const orig = { x: 100, y: 100, w: 200, h: 100 };
  it('east/south grow, west/north move the origin', () => {
    expect(resizeBox(orig, 'se', 20, 10, false)).toEqual({ x: 100, y: 100, w: 220, h: 110 });
    expect(resizeBox(orig, 'nw', 20, 10, false)).toEqual({ x: 120, y: 110, w: 180, h: 90 });
  });
  it('enforces a minimum size', () => {
    expect(resizeBox(orig, 'e', -500, 0, false).w).toBe(16);
  });
  it('keeps aspect ratio with shift on corners', () => {
    const r = resizeBox(orig, 'se', 200, 0, true);
    expect(r.w / r.h).toBeCloseTo(2);
  });

  it('keeps image ratio on side and corner handles, but lets Shift distort it', () => {
    const east = resizeImageBox(orig, 'e', 100, 0, true);
    const south = resizeImageBox(orig, 's', 0, 50, true);
    const corner = resizeImageBox(orig, 'se', 100, 50, true);
    expect(east).toMatchObject({ x: 100, y: 75, w: 300, h: 150 });
    expect(south).toMatchObject({ x: 50, y: 100, w: 300, h: 150 });
    expect(corner.w / corner.h).toBeCloseTo(2);
    expect(resizeImageBox(orig, 'e', 100, 0, false)).toMatchObject({ x: 100, y: 100, w: 300, h: 100 });
  });
});
