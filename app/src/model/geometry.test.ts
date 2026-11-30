import { describe, expect, it } from 'vitest';
import { cameraToFit, distToSegment, intersects, screenToWorld, unionBoxes, visibleWorldRect, worldToScreen, zoomAround } from './geometry';

describe('camera maths', () => {
  it('screen<->world are inverses', () => {
    const cam = { x: 123, y: -45, zoom: 0.37 };
    const p = { x: 400, y: 300 };
    const back = worldToScreen(screenToWorld(p, cam), cam);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it('zoomAround keeps the anchor point fixed in world space', () => {
    const cam = { x: 50, y: 80, zoom: 1 };
    const anchor = { x: 300, y: 200 };
    const before = screenToWorld(anchor, cam);
    const after = screenToWorld(anchor, zoomAround(cam, 2.5, anchor));
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it('zoom is clamped', () => {
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, 1e9, { x: 0, y: 0 }).zoom).toBe(16);
    expect(zoomAround({ x: 0, y: 0, zoom: 1 }, 1e-9, { x: 0, y: 0 }).zoom).toBe(0.02);
  });

  it('cameraToFit centres the box', () => {
    const cam = cameraToFit({ x: 1000, y: 1000, w: 200, h: 100 }, 800, 600);
    const centre = screenToWorld({ x: 400, y: 300 }, cam);
    expect(centre.x).toBeCloseTo(1100);
    expect(centre.y).toBeCloseTo(1050);
  });

  it('visibleWorldRect grows as zoom shrinks (used for culling)', () => {
    const a = visibleWorldRect({ x: 0, y: 0, zoom: 1 }, 800, 600);
    const b = visibleWorldRect({ x: 0, y: 0, zoom: 0.5 }, 800, 600);
    expect(b.w).toBeCloseTo(a.w * 2);
    expect(intersects(a, { x: 790, y: 590, w: 50, h: 50 })).toBe(true);
    expect(intersects(a, { x: 801, y: 0, w: 50, h: 50 })).toBe(false);
  });

  it('unionBoxes and distToSegment', () => {
    expect(unionBoxes([{ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 20, h: 1 }])).toEqual({ x: 0, y: 0, w: 25, h: 10 });
    expect(unionBoxes([])).toBeNull();
    expect(distToSegment({ x: 5, y: 3 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(3);
    expect(distToSegment({ x: 15, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 })).toBe(5);
  });
});
