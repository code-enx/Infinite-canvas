import { describe, expect, it } from 'vitest';
import { createConnector, createNote, createShape, cloneObjects, parseProject, serializeProject, createProject } from './document';
import { anchorAtPoint, pointOnSide, relinkConnectors, routeConnector, routeOne, sideFacing, snapTarget, ROUTE_MARGIN } from './routing';
import type { BoardObject, ConnectorObject } from './types';
import { distToSegment } from './geometry';

const box = (x: number, y: number, w = 100, h = 60) => ({ x, y, w, h });

/** Minimum distance between a polyline and a box's interior (0 when it crosses). */
function clearance(points: [number, number][], b: { x: number; y: number; w: number; h: number }): number {
  let best = Infinity;
  const corners = [
    { x: b.x, y: b.y }, { x: b.x + b.w, y: b.y }, { x: b.x + b.w, y: b.y + b.h }, { x: b.x, y: b.y + b.h },
  ];
  for (let i = 1; i < points.length; i++) {
    const a = { x: points[i - 1][0], y: points[i - 1][1] };
    const c = { x: points[i][0], y: points[i][1] };
    // crossing test: any sample inside?
    for (let t = 0; t <= 1; t += 0.02) {
      const p = { x: a.x + (c.x - a.x) * t, y: a.y + (c.y - a.y) * t };
      if (p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h) return 0;
    }
    for (let k = 0; k < 4; k++) best = Math.min(best, distToSegment(corners[k], a, c));
  }
  return best;
}

const isOrthogonal = (pts: [number, number][]) => pts.every((p, i) => i === 0 || Math.abs(p[0] - pts[i - 1][0]) < 1e-6 || Math.abs(p[1] - pts[i - 1][1]) < 1e-6);

describe('routing', () => {
  it('leaves and enters boxes perpendicular to the facing sides', () => {
    const a = box(0, 0);
    const b = box(400, 0);
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'orthogonal', []);
    expect(pts[0]).toEqual([100, 30]); // east side centre of A
    expect(pts[pts.length - 1]).toEqual([400, 30]); // west side centre of B
    expect(isOrthogonal(pts)).toBe(true);
    expect(pts.length).toBe(2); // straight shot: no bends at all
  });

  it('creates normalized anchors at the nearest region and keeps them through resizing', () => {
    const original = box(10, 20, 200, 100);
    const anchor = anchorAtPoint(original, { x: 210, y: 45 });
    expect(anchor).toEqual({ side: 'e', offset: 0.25 });
    expect(pointOnSide(box(30, 40, 400, 200), anchor)).toEqual({ x: 430, y: 90 });
  });

  it('uses top/bottom sides when the target is below', () => {
    expect(sideFacing(box(0, 0), { x: 50, y: 500 })).toBe('s');
    expect(sideFacing(box(0, 0), { x: 500, y: 30 })).toBe('e');
    expect(sideFacing(box(0, 0, 400, 40), { x: 200, y: 300 })).toBe('s'); // wide card, target below-right: still bottom
  });

  it('does not route back through terminal objects when attached to chosen top regions', () => {
    const a = box(100, 200, 180, 100);
    const b = box(700, 500, 240, 160);
    const pts = routeConnector(
      { box: a, point: { x: 190, y: 200 }, anchor: { side: 'n', offset: 0.5 } },
      { box: b, point: { x: 780, y: 500 }, anchor: { side: 'n', offset: 1 / 3 } },
      'orthogonal',
      [],
    );
    expect(isOrthogonal(pts)).toBe(true);
    expect(pts[0]).toEqual([190, 200]);
    expect(pts[1]?.[1] ?? Infinity).toBeLessThan(a.y); // leave upward from the chosen top edge
    expect(pts.at(-1)).toEqual([780, 500]);
    expect(pts.at(-2)?.[1] ?? Infinity).toBeLessThan(b.y); // arrive from outside the target's top edge
    const crossesTerminal = [a, b].some((target) => pts.some((p, i) => {
      if (i === 0) return false;
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = p;
      for (let t = 0; t <= 1; t += 0.02) {
        const x = x0 + (x1 - x0) * t;
        const y = y0 + (y1 - y0) * t;
        if (x > target.x && x < target.x + target.w && y > target.y && y < target.y + target.h) return true;
      }
      return false;
    }));
    expect(crossesTerminal).toBe(false);
  });

  it('routes around an object sitting between the two ends', () => {
    const a = box(0, 0);
    const b = box(500, 0);
    const wall = box(220, -80, 60, 220); // tall obstacle straddling the direct line
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'orthogonal', [wall]);
    expect(isOrthogonal(pts)).toBe(true);
    expect(clearance(pts, wall)).toBeGreaterThanOrEqual(ROUTE_MARGIN - 0.01);
    expect(pts[0]).toEqual([100, 30]);
    expect(pts[pts.length - 1]).toEqual([500, 30]);
  });

  it('avoids several obstacles and keeps clearance from all of them', () => {
    const a = box(0, 0);
    const b = box(600, 300);
    const obstacles = [box(150, 0, 80, 200), box(300, 120, 200, 60), box(450, 260, 60, 120)];
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'orthogonal', obstacles);
    expect(isOrthogonal(pts)).toBe(true);
    for (const o of obstacles) expect(clearance(pts, o)).toBeGreaterThanOrEqual(ROUTE_MARGIN - 0.01);
  });

  it('falls back to a plain elbow when the corridor is completely sealed', () => {
    const a = box(0, 0);
    const b = box(400, 0);
    const seal = box(200, -5000, 40, 10000); // infinite wall: nothing can get around it
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'orthogonal', [seal]);
    expect(pts.length).toBeGreaterThanOrEqual(2);
    expect(isOrthogonal(pts)).toBe(true);
  });

  it('extends the stub past an object that crowds the start', () => {
    const a = box(0, 0);
    const b = box(500, 0);
    const crowd = box(110, -60, 40, 200); // 10px from A's east side, fully blocking the stub
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'orthogonal', [crowd]);
    expect(isOrthogonal(pts)).toBe(true);
    // The route cannot clear an obstacle that is closer than the margin, but it must go around it,
    // not through its body: the vertical extent must leave the obstacle's y-range.
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...ys) < crowd.y - 1 || Math.max(...ys) > crowd.y + crowd.h + 1).toBe(true);
  });

  it('supports a free end at an arbitrary point', () => {
    const a = box(0, 0);
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: null, point: { x: 300, y: 200 } }, 'orthogonal', []);
    expect(pts[pts.length - 1]).toEqual([300, 200]);
    expect(isOrthogonal(pts)).toBe(true);
  });

  it('straight style joins the nearest boundary points', () => {
    const pts = routeConnector({ box: box(0, 0), point: { x: 0, y: 0 } }, { box: box(400, 0), point: { x: 0, y: 0 } }, 'straight', [box(200, 0)]);
    expect(pts).toEqual([[100, 30], [400, 30]]);
  });
});

describe('curved style', () => {
  const horizontalAt = (pts: [number, number][], i: number) => Math.abs(pts[i][1] - pts[i - 1][1]) < Math.abs(pts[i][0] - pts[i - 1][0]) * 0.2;

  it('is a smooth S-curve leaving and entering horizontally when nothing is in the way', () => {
    const pts = routeConnector({ box: box(0, 0), point: { x: 0, y: 0 } }, { box: box(400, 120), point: { x: 0, y: 0 } }, 'curved', []);
    expect(pts[0]).toEqual([100, 30]);
    expect(pts[pts.length - 1]).toEqual([400, 150]);
    expect(pts.length).toBeGreaterThan(12);
    expect(horizontalAt(pts, 1)).toBe(true); // tangent at the start
    expect(horizontalAt(pts, pts.length - 1)).toBe(true); // tangent at the end
    // monotone in x: no loops
    for (let i = 1; i < pts.length; i++) expect(pts[i][0]).toBeGreaterThanOrEqual(pts[i - 1][0] - 1e-6);
    // every step is short → visually smooth
    for (let i = 1; i < pts.length; i++) expect(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])).toBeLessThan(40);
  });

  it('falls back to a rounded detour when the direct curve would cross an object', () => {
    const wall = box(220, -80, 60, 220);
    const pts = routeConnector({ box: box(0, 0), point: { x: 0, y: 0 } }, { box: box(500, 0), point: { x: 0, y: 0 } }, 'curved', [wall]);
    expect(clearance(pts, wall)).toBeGreaterThan(0);
    // rounded: no two consecutive segments meet at a sharp right angle
    for (let i = 2; i < pts.length; i++) {
      const ax = pts[i - 1][0] - pts[i - 2][0], ay = pts[i - 1][1] - pts[i - 2][1];
      const bx = pts[i][0] - pts[i - 1][0], by = pts[i][1] - pts[i - 1][1];
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la < 1e-6 || lb < 1e-6) continue;
      const cos = (ax * bx + ay * by) / (la * lb);
      expect(cos).toBeGreaterThan(0.3); // < ~72° turn per step
    }
  });

  it('never sweeps back through its own terminals', () => {
    // B sits up-left of A: the facing sides are A.top / B.bottom, far apart horizontally.
    const a = box(300, 300);
    const b = box(0, 0);
    const pts = routeConnector({ box: a, point: { x: 0, y: 0 } }, { box: b, point: { x: 0, y: 0 } }, 'curved', []);
    expect(clearance(pts.slice(3, -3), a)).toBeGreaterThanOrEqual(0);
    expect(pts.slice(3, -3).every(([x, y]) => !(x > a.x && x < a.x + a.w && y > a.y && y < a.y + a.h))).toBe(true);
  });
});

describe('relinkConnectors', () => {
  const setup = () => {
    const a = createNote(0, 0, { kind: 'box', text: 'A' });
    const b = createNote(400, 0, { kind: 'box', text: 'B' });
    const c = routeOne(createConnector({ objectId: a.id, x: 0, y: 0 }, { objectId: b.id, x: 0, y: 0 }), [a, b]);
    return { a, b, c, objects: [a, b, c] as BoardObject[] };
  };

  it('keeps endpoint attachment offsets on the same object regions when objects move and resize', () => {
    const a = createNote(0, 0, { kind: 'box', w: 200, h: 100 });
    const b = createNote(500, 0, { kind: 'box', w: 200, h: 100 });
    const c = routeOne(createConnector(
      { objectId: a.id, x: 200, y: 25, anchor: { side: 'e', offset: 0.25 } },
      { objectId: b.id, x: 500, y: 75, anchor: { side: 'w', offset: 0.75 } },
      { style: 'straight' },
    ), [a, b]);
    expect(c.from).toMatchObject({ x: 200, y: 25 });
    expect(c.to).toMatchObject({ x: 500, y: 75 });

    const resizedA = { ...a, x: 50, y: 20, w: 300, h: 200 };
    const resizedB = { ...b, x: 600, y: 40, w: 400, h: 160 };
    const next = relinkConnectors([a, b, c], [resizedA, resizedB, c]);
    const moved = next.find((o) => o.id === c.id) as ConnectorObject;
    expect(moved.from).toMatchObject({ x: 350, y: 70, anchor: { side: 'e', offset: 0.25 } });
    expect(moved.to).toMatchObject({ x: 600, y: 160, anchor: { side: 'w', offset: 0.75 } });
  });

  it('computes the route and bounds for a new connector', () => {
    const { a, b, c } = setup();
    expect(c.points[0]).toEqual([a.x + a.w, a.y + a.h / 2]);
    expect(c.points[c.points.length - 1]).toEqual([b.x, b.y + b.h / 2]);
    expect(c.w).toBeGreaterThan(0);
    expect(c.x).toBeLessThanOrEqual(a.x + a.w);
  });

  it('follows an object when it moves and leaves untouched connectors alone', () => {
    const { a, b, c, objects } = setup();
    const far = createNote(2000, 2000, { text: 'far' });
    const c2 = routeOne(createConnector({ objectId: far.id, x: 0, y: 0 }, { objectId: null, x: 2300, y: 2300 }), [far]);
    const all = [...objects, far, c2];
    const movedB = { ...b, y: 300 };
    const next = relinkConnectors(all, all.map((o) => (o.id === b.id ? movedB : o)));
    const nc = next.find((o) => o.id === c.id) as ConnectorObject;
    expect(nc.points[nc.points.length - 1][1]).toBeGreaterThan(200); // end moved down with B
    expect(nc).not.toBe(c);
    expect(next.find((o) => o.id === c2.id)).toBe(c2); // far connector not recomputed
    void a;
  });

  it('re-routes when an unrelated object is dropped onto the line', () => {
    const { c, objects } = setup();
    const before = c.points.length;
    const blocker = createShape({ x: 262, y: -40, w: 50, h: 140 }, 'rect'); // right next to A's edge, on the line
    const next = relinkConnectors(objects, [...objects, blocker]);
    const nc = next.find((o) => o.id === c.id) as ConnectorObject;
    expect(nc).not.toBe(c);
    expect(clearance(nc.points, blocker)).toBeGreaterThan(0); // only 2px of room exists next to A: goes around, never through
    void before;
  });

  it('detaches an end when its object is deleted, keeping the last anchor', () => {
    const { b, c, objects } = setup();
    const next = relinkConnectors(objects, objects.filter((o) => o.id !== b.id));
    const nc = next.find((o) => o.id === c.id) as ConnectorObject;
    expect(nc.to.objectId).toBeNull();
    expect(nc.to.x).toBe(b.x);
    expect(nc.to.y).toBe(b.y + b.h / 2);
  });

  it('survives a save / load round-trip and is re-routed on load', () => {
    const { objects } = setup();
    const p = createProject();
    p.boards[0].objects = objects;
    const back = parseProject(serializeProject(p));
    const nc = back.boards[0].objects.find((o) => o.type === 'connector') as ConnectorObject;
    expect(nc.from.objectId).toBe(objects[0].id);
    expect(nc.points.length).toBeGreaterThanOrEqual(2);
  });

  it('cloneObjects re-points connectors at the copies', () => {
    const { a, b, c } = setup();
    const copies = cloneObjects([a, b, c], 10, 10);
    const cc = copies.find((o) => o.type === 'connector') as ConnectorObject;
    expect(cc.from.objectId).toBe(copies[0].id);
    expect(cc.to.objectId).toBe(copies[1].id);
    const partial = cloneObjects([a, c], 10, 10);
    const pc = partial.find((o) => o.type === 'connector') as ConnectorObject;
    expect(pc.from.objectId).toBe(partial[0].id);
    expect(pc.to.objectId).toBeNull(); // B was not copied → free end
  });
});

describe('snapTarget', () => {
  it('prefers the object under the pointer, else the nearest within the radius', () => {
    const a = createNote(0, 0, { kind: 'box' });
    const b = createNote(50, 20, { kind: 'box' }); // overlaps A, on top
    expect(snapTarget({ x: 60, y: 30 }, [a, b], 20)?.id).toBe(b.id);
    expect(snapTarget({ x: -10, y: 30 }, [a, b], 20)?.id).toBe(a.id);
    expect(snapTarget({ x: -100, y: 30 }, [a, b], 20)).toBeNull();
  });
});
