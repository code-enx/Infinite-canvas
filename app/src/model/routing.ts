/**
 * Connector routing.
 *
 * A connector joins two "terminals". A terminal is either an object's box (attached end) or a
 * bare point (free end). Routing produces a polyline in world coordinates:
 *
 *  - `straight`   : one segment between the boxes' nearest boundary points.
 *  - `orthogonal` : axis-aligned segments that leave/enter boxes perpendicular to a side and
 *                   avoid every other object on the board (text, images, cards…). The search
 *                   runs an A* over a sparse grid built from the obstacles' edges, with a
 *                   penalty per bend so routes stay calm. If no obstacle-free route exists the
 *                   plain three-segment route is used instead.
 *
 * Everything here is pure and synchronous so it can run inside the store on every change.
 */
import type { Box, Point } from './geometry';
import { distToSegment, intersects, pointInBox } from './geometry';
import type { BoardObject, ConnectorAnchor, ConnectorEnd, ConnectorObject, ConnectorSide } from './types';

export type Side = ConnectorSide;

export interface Terminal {
  box: Box | null;
  point: Point;
  /** Exact attachment on a target's side; absent means legacy auto-centred attachment. */
  anchor?: ConnectorAnchor;
}

/** Clearance kept between a route and any obstacle (world units). */
export const ROUTE_MARGIN = 18;
/** How far an attached end travels straight out of its side before it may turn. */
export const STUB = 20;
/** Screen-pixel radius within which a dragged end snaps to an object. */
export const SNAP_PX = 28;

const centre = (b: Box): Point => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

export function anchorOnSide(b: Box, side: Side): Point {
  switch (side) {
    case 'n': return { x: b.x + b.w / 2, y: b.y };
    case 's': return { x: b.x + b.w / 2, y: b.y + b.h };
    case 'w': return { x: b.x, y: b.y + b.h / 2 };
    case 'e': return { x: b.x + b.w, y: b.y + b.h / 2 };
  }
}

const OUT: Record<Side, Point> = { n: { x: 0, y: -1 }, s: { x: 0, y: 1 }, e: { x: 1, y: 0 }, w: { x: -1, y: 0 } };

/** Side of `b` that faces `target` — prefers horizontal sides when the target is mostly beside it. */
export function sideFacing(b: Box, target: Point): Side {
  const c = centre(b);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  // Normalise by the box's size so wide cards prefer top/bottom exits when the target is above/below.
  const nx = dx / Math.max(1, b.w);
  const ny = dy / Math.max(1, b.h);
  if (Math.abs(nx) > Math.abs(ny)) return dx >= 0 ? 'e' : 'w';
  return dy >= 0 ? 's' : 'n';
}

/** Where a box's boundary meets the segment from its centre towards `target` (for straight lines). */
export function boundaryTowards(b: Box, target: Point): Point {
  const c = centre(b);
  const dx = target.x - c.x;
  const dy = target.y - c.y;
  if (dx === 0 && dy === 0) return c;
  const sx = dx !== 0 ? (b.w / 2) / Math.abs(dx) : Infinity;
  const sy = dy !== 0 ? (b.h / 2) / Math.abs(dy) : Infinity;
  const t = Math.min(sx, sy);
  return { x: c.x + dx * t, y: c.y + dy * t };
}

/** Nearest point on a box's boundary to `p` and the side it lies on (used for magnetic snapping). */
export function nearestSide(b: Box, p: Point): { side: Side; point: Point; dist: number } {
  const cands: { side: Side; point: Point }[] = [
    { side: 'n', point: { x: clamp(p.x, b.x, b.x + b.w), y: b.y } },
    { side: 's', point: { x: clamp(p.x, b.x, b.x + b.w), y: b.y + b.h } },
    { side: 'w', point: { x: b.x, y: clamp(p.y, b.y, b.y + b.h) } },
    { side: 'e', point: { x: b.x + b.w, y: clamp(p.y, b.y, b.y + b.h) } },
  ];
  let best = { ...cands[0], dist: Infinity };
  for (const c of cands) {
    const d = Math.hypot(c.point.x - p.x, c.point.y - p.y);
    if (d < best.dist) best = { ...c, dist: d };
  }
  return best;
}

/** Convert a boundary point into a stable, resize-aware side anchor. */
export function anchorAtPoint(b: Box, p: Point): ConnectorAnchor {
  const nearest = nearestSide(b, p);
  const offset = nearest.side === 'n' || nearest.side === 's'
    ? (nearest.point.x - b.x) / Math.max(1, b.w)
    : (nearest.point.y - b.y) / Math.max(1, b.h);
  return { side: nearest.side, offset: clamp(offset, 0, 1) };
}

/** World point for a normalized side anchor. */
export function pointOnSide(b: Box, anchor: ConnectorAnchor): Point {
  const t = clamp(anchor.offset, 0, 1);
  switch (anchor.side) {
    case 'n': return { x: b.x + b.w * t, y: b.y };
    case 's': return { x: b.x + b.w * t, y: b.y + b.h };
    case 'w': return { x: b.x, y: b.y + b.h * t };
    case 'e': return { x: b.x + b.w, y: b.y + b.h * t };
  }
}

function clamp(v: number, a: number, b: number) {
  return Math.max(a, Math.min(b, v));
}

// ---------------------------------------------------------------------------
// Public routing entry point
// ---------------------------------------------------------------------------

export function routeConnector(from: Terminal, to: Terminal, style: ConnectorObject['style'], obstacles: Box[]): [number, number][] {
  if (style === 'straight') {
    const a = from.box
      ? from.anchor ? pointOnSide(from.box, from.anchor) : boundaryTowards(from.box, to.box ? centre(to.box) : to.point)
      : from.point;
    const b = to.box
      ? to.anchor ? pointOnSide(to.box, to.anchor) : boundaryTowards(to.box, from.box ? centre(from.box) : from.point)
      : to.point;
    return [[a.x, a.y], [b.x, b.y]];
  }
  const way = routeOrthogonal(from, to, obstacles);
  if (style === 'orthogonal') return way.map((p) => [p.x, p.y]);
  return curveFromWaypoints(way, obstacles, from.box, to.box).map((p) => [p.x, p.y]);
}

/** Bézier control-arm length for the curved style: longer for distant ends, like a node editor. */
export const CURVE_MIN_ARM = 32;
export const CURVE_MAX_ARM = 240;
/** Corner radius used when a curve has to follow an obstacle-avoiding route. */
export const FILLET_RADIUS = 48;

/**
 * Curved style. Preferred shape is one cubic Bézier between the two ends whose tangents leave the
 * objects perpendicular to their sides (the Blender / node-editor "S" curve). That curve is only
 * used when it stays clear of other objects (and does not sweep back through its own terminals);
 * otherwise the obstacle-avoiding waypoints are kept and their corners are rounded off, so the
 * line still bends smoothly but follows the safe corridor.
 */
export function curveFromWaypoints(way: Point[], obstacles: Box[], fromBox: Box | null, toBox: Box | null): Point[] {
  if (way.length < 2) return way;
  const n = way.length;
  const p0 = way[0];
  const p3 = way[n - 1];
  const d0 = unit({ x: way[1].x - p0.x, y: way[1].y - p0.y });
  const d3 = unit({ x: way[n - 2].x - p3.x, y: way[n - 2].y - p3.y });
  const dist = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  if (dist < 1) return way;
  const arm = Math.min(CURVE_MAX_ARM, Math.max(CURVE_MIN_ARM, dist * 0.45));
  const c1 = { x: p0.x + d0.x * arm, y: p0.y + d0.y * arm };
  const c2 = { x: p3.x + d3.x * arm, y: p3.y + d3.y * arm };
  const samples = sampleCubic(p0, c1, c2, p3, sampleCount(dist * 1.3));
  const blocks = obstacles.map((o) => inflate(o, ROUTE_MARGIN * 0.5));
  const terminals = [fromBox, toBox].filter((b): b is Box => !!b).map((b) => inflate(b, -1));
  const clear = samples.every((s, i) => {
    if (blocks.some((b) => strictlyInside(s, b))) return false;
    // Skip the first/last few samples: they legitimately touch the terminal's boundary.
    if (i > 3 && i < samples.length - 4 && terminals.some((b) => strictlyInside(s, b))) return false;
    return true;
  });
  if (clear) return samples;
  // Rounded corners must not cut into an object the waypoints squeezed past (tiny clearance).
  const solid = obstacles.map((o) => inflate(o, 1));
  return filletPolyline(way, FILLET_RADIUS, (p) => strictlyInside(p, solid));
}

function unit(v: Point): Point {
  const l = Math.hypot(v.x, v.y) || 1;
  return { x: v.x / l, y: v.y / l };
}

function sampleCount(len: number): number {
  return Math.max(12, Math.min(96, Math.round(len / 10)));
}

export function sampleCubic(p0: Point, c1: Point, c2: Point, p3: Point, n: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    const a = mt * mt * mt;
    const b = 3 * mt * mt * t;
    const c = 3 * mt * t * t;
    const d = t * t * t;
    out.push({ x: a * p0.x + b * c1.x + c * c2.x + d * p3.x, y: a * p0.y + b * c1.y + c * c2.y + d * p3.y });
  }
  return out;
}

/** Round every interior corner of a polyline with a quadratic arc (radius limited by the adjacent segments). */
export function filletPolyline(way: Point[], radius: number, blocked: (p: Point) => boolean = () => false): Point[] {
  if (way.length < 3) return way;
  const out: Point[] = [way[0]];
  for (let i = 1; i < way.length - 1; i++) {
    const prev = way[i - 1];
    const cur = way[i];
    const next = way[i + 1];
    const lin = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const lout = Math.hypot(next.x - cur.x, next.y - cur.y);
    const din = unit({ x: cur.x - prev.x, y: cur.y - prev.y });
    const dout = unit({ x: next.x - cur.x, y: next.y - cur.y });
    let r = Math.min(radius, lin / 2, lout / 2);
    let arc: Point[] | null = null;
    // Shrink the radius until the arc stays out of every object (it bulges toward the inside of the turn).
    while (r >= 2) {
      const a = { x: cur.x - din.x * r, y: cur.y - din.y * r };
      const b = { x: cur.x + dout.x * r, y: cur.y + dout.y * r };
      const steps = Math.max(4, Math.min(12, Math.round(r / 5)));
      const pts: Point[] = [];
      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const mt = 1 - t;
        pts.push({ x: mt * mt * a.x + 2 * mt * t * cur.x + t * t * b.x, y: mt * mt * a.y + 2 * mt * t * cur.y + t * t * b.y });
      }
      if (!pts.some(blocked)) { arc = pts; break; }
      r /= 2;
    }
    if (arc) out.push(...arc);
    else out.push(cur);
  }
  out.push(way[way.length - 1]);
  return out;
}

function routeOrthogonal(from: Terminal, to: Terminal, obstacles: Box[]): Point[] {
  // Pick exit/entry sides facing the other terminal.
  const toRef = to.box ? centre(to.box) : to.point;
  const fromRef = from.box ? centre(from.box) : from.point;
  const sideA = from.box ? from.anchor?.side ?? sideFacing(from.box, toRef) : null;
  const sideB = to.box ? to.anchor?.side ?? sideFacing(to.box, fromRef) : null;
  const a = from.box && sideA ? (from.anchor ? pointOnSide(from.box, from.anchor) : anchorOnSide(from.box, sideA)) : from.point;
  const b = to.box && sideB ? (to.anchor ? pointOnSide(to.box, to.anchor) : anchorOnSide(to.box, sideB)) : to.point;
  let exitA = sideA ? { x: a.x + OUT[sideA].x * STUB, y: a.y + OUT[sideA].y * STUB } : a;
  let exitB = sideB ? { x: b.x + OUT[sideB].x * STUB, y: b.y + OUT[sideB].y * STUB } : b;

  // Obstacles that matter: everything near the corridor between the two stubs, plus the
  // terminal bodies themselves. Stubs start outside those bodies; routing must not reverse back
  // through a terminal when both endpoints happen to use top/bottom (or left/right) sides.
  const corridor = inflate(bounds([exitA, exitB]), ROUTE_MARGIN * 6);
  let raws = obstacles.filter((o) => intersects(corridor, inflate(o, ROUTE_MARGIN))).slice(0, 60);
  // A free end placed on top of an object is not "blocked" by it.
  if (!sideA) raws = raws.filter((o) => !strictlyInside(exitA, inflate(o, ROUTE_MARGIN)));
  if (!sideB) raws = raws.filter((o) => !strictlyInside(exitB, inflate(o, ROUTE_MARGIN)));
  // Crowded ends: an object right next to the side we leave from. Stop the stub before that
  // non-terminal body's edge and give it only the clearance that exists.
  if (sideA) exitA = shortenStub(a, exitA, OUT[sideA], raws);
  if (sideB) exitB = shortenStub(b, exitB, OUT[sideB], raws);
  const terminalBoxes = [from.box, to.box].filter((b): b is Box => !!b);
  const routeObstacles = [...raws, ...terminalBoxes];
  const blocks = routeObstacles
    .map((o) => {
      let m = ROUTE_MARGIN;
      for (const p of [exitA, exitB]) if (strictlyInside(p, inflate(o, m))) m = Math.min(m, distToBox(p, o) - 0.5);
      return m > 0.25 ? inflate(o, m) : null;
    })
    .filter((o): o is Box => o !== null);
  const inside = (p: Point) => blocks.some((o) => strictlyInside(p, o));

  let mid: Point[] | null = null;
  if (blocks.length && !inside(exitA) && !inside(exitB)) mid = gridSearch(exitA, exitB, blocks, sideA, sideB);
  if (!mid) mid = simpleElbow(exitA, exitB, sideA, sideB);

  return simplify([a, exitA, ...mid, exitB, b]);
}

/** If the stub anchor→exit runs into an object's body, end the stub just before that body. */
function shortenStub(anchor: Point, exit: Point, dir: Point, bodies: Box[]): Point {
  let e = exit;
  for (const o of bodies) {
    if (dir.x !== 0) {
      if (!(anchor.y > o.y && anchor.y < o.y + o.h)) continue;
      const near = dir.x > 0 ? o.x : o.x + o.w;
      const hits = dir.x > 0 ? near < e.x && o.x + o.w > anchor.x : near > e.x && o.x < anchor.x;
      if (hits) e = { x: near - dir.x * 2, y: e.y };
    } else {
      if (!(anchor.x > o.x && anchor.x < o.x + o.w)) continue;
      const near = dir.y > 0 ? o.y : o.y + o.h;
      const hits = dir.y > 0 ? near < e.y && o.y + o.h > anchor.y : near > e.y && o.y < anchor.y;
      if (hits) e = { x: e.x, y: near - dir.y * 2 };
    }
  }
  // Never shorter than a hair, and never behind the anchor.
  if ((e.x - anchor.x) * dir.x + (e.y - anchor.y) * dir.y < 1) e = { x: anchor.x + dir.x, y: anchor.y + dir.y };
  return e;
}

function distToBox(p: Point, b: Box): number {
  const dx = Math.max(b.x - p.x, 0, p.x - (b.x + b.w));
  const dy = Math.max(b.y - p.y, 0, p.y - (b.y + b.h));
  return Math.hypot(dx, dy);
}

/** Three-segment fallback: leave along the exit axis, cross at the midpoint, arrive along the entry axis. */
function simpleElbow(p: Point, q: Point, sideA: Side | null, sideB: Side | null): Point[] {
  const horizA = sideA === 'e' || sideA === 'w';
  const horizB = sideB === 'e' || sideB === 'w';
  if (sideA && sideB && horizA !== horizB) {
    // Perpendicular sides → one bend.
    return horizA ? [{ x: q.x, y: p.y }] : [{ x: p.x, y: q.y }];
  }
  const horizontal = sideA ? horizA : sideB ? horizB : Math.abs(q.x - p.x) >= Math.abs(q.y - p.y);
  if (horizontal) {
    const mx = (p.x + q.x) / 2;
    return [{ x: mx, y: p.y }, { x: mx, y: q.y }];
  }
  const my = (p.y + q.y) / 2;
  return [{ x: p.x, y: my }, { x: q.x, y: my }];
}

// ---------------------------------------------------------------------------
// Sparse-grid A*
// ---------------------------------------------------------------------------

const TURN_COST = 40;

function gridSearch(start: Point, goal: Point, blocks: Box[], sideA: Side | null, sideB: Side | null): Point[] | null {
  // Candidate coordinates: obstacle edges, the terminals, and the midline between them.
  const xs = new Set<number>([start.x, goal.x, (start.x + goal.x) / 2]);
  const ys = new Set<number>([start.y, goal.y, (start.y + goal.y) / 2]);
  for (const b of blocks) {
    xs.add(b.x); xs.add(b.x + b.w);
    ys.add(b.y); ys.add(b.y + b.h);
  }
  const X = [...xs].sort((p, q) => p - q);
  const Y = [...ys].sort((p, q) => p - q);
  if (X.length * Y.length > 40_000) return null; // absurdly dense board: fall back
  const W = X.length;
  const H = Y.length;
  const xi = new Map(X.map((v, i) => [v, i]));
  const yi = new Map(Y.map((v, i) => [v, i]));
  const sIdx = xi.get(start.x)! + yi.get(start.y)! * W;
  const gIdx = xi.get(goal.x)! + yi.get(goal.y)! * W;

  // Node is usable when it is not strictly inside an obstacle.
  const free = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) free[i + j * W] = strictlyInside({ x: X[i], y: Y[j] }, blocks) ? 0 : 1;
  free[sIdx] = 1;
  free[gIdx] = 1;
  // An edge between neighbouring grid nodes is blocked when its midpoint is inside an obstacle
  // (every obstacle edge is a grid line, so a cell edge is either fully inside or fully outside).
  const edgeFree = (i1: number, j1: number, i2: number, j2: number) => {
    const m = { x: (X[i1] + X[i2]) / 2, y: (Y[j1] + Y[j2]) / 2 };
    return !strictlyInside(m, blocks);
  };

  // State: node + incoming direction (0 none, 1 horizontal, 2 vertical).
  const N = W * H * 3;
  const g = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = new MinHeap();
  const h = (idx: number) => Math.abs(X[idx % W] - goal.x) + Math.abs(Y[(idx / W) | 0] - goal.y);
  const startDir = sideA ? (sideA === 'e' || sideA === 'w' ? 1 : 2) : 0;
  const s0 = sIdx * 3 + startDir;
  g[s0] = 0;
  heap.push(h(sIdx), s0);
  const goalDir = sideB ? (sideB === 'e' || sideB === 'w' ? 1 : 2) : 0;

  let found = -1;
  let guard = 0;
  while (heap.size && guard++ < 400_000) {
    const cur = heap.pop();
    if (closed[cur]) continue;
    closed[cur] = 1;
    const idx = (cur / 3) | 0;
    const dir = cur % 3;
    if (idx === gIdx && (goalDir === 0 || dir === goalDir)) { found = cur; break; }
    const i = idx % W;
    const j = (idx / W) | 0;
    const tryStep = (ni: number, nj: number, ndir: 1 | 2) => {
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) return;
      const nidx = ni + nj * W;
      if (!free[nidx] || !edgeFree(i, j, ni, nj)) return;
      const step = ndir === 1 ? Math.abs(X[ni] - X[i]) : Math.abs(Y[nj] - Y[j]);
      const cost = g[cur] + step + (dir !== 0 && dir !== ndir ? TURN_COST : 0);
      const ns = nidx * 3 + ndir;
      if (cost < g[ns]) {
        g[ns] = cost;
        prev[ns] = cur;
        heap.push(cost + h(nidx), ns);
      }
    };
    tryStep(i - 1, j, 1);
    tryStep(i + 1, j, 1);
    tryStep(i, j - 1, 2);
    tryStep(i, j + 1, 2);
  }
  if (found < 0) return null;
  const path: Point[] = [];
  for (let s = found; s >= 0; s = prev[s]) {
    const idx = (s / 3) | 0;
    path.push({ x: X[idx % W], y: Y[(idx / W) | 0] });
  }
  path.reverse();
  return path.slice(1, -1); // caller adds the exit/entry points themselves
}

class MinHeap {
  private k: number[] = [];
  private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v;
    k.push(key); v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): number {
    const k = this.k, v = this.v;
    const top = v[0];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      k[0] = lk; v[0] = lv;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

function strictlyInside(p: Point, boxes: Box[] | Box): boolean {
  const list = Array.isArray(boxes) ? boxes : [boxes];
  const eps = 0.01;
  return list.some((b) => p.x > b.x + eps && p.x < b.x + b.w - eps && p.y > b.y + eps && p.y < b.y + b.h - eps);
}

export function inflate(b: Box, m: number): Box {
  return { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 };
}

function bounds(pts: Point[]): Box {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

/** Drop repeated and collinear points. */
export function simplify(pts: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of pts) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (b && Math.abs(b.x - p.x) < 0.01 && Math.abs(b.y - p.y) < 0.01) continue;
    if (a && b && ((Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - p.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - p.y) < 0.01))) out.pop();
    out.push(p);
  }
  return out;
}

export function polylineBounds(points: [number, number][], pad: number): Box {
  if (!points.length) return { x: 0, y: 0, w: 1, h: 1 };
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const [x, y] of points) { x1 = Math.min(x1, x); y1 = Math.min(y1, y); x2 = Math.max(x2, x); y2 = Math.max(y2, y); }
  return { x: x1 - pad, y: y1 - pad, w: Math.max(1, x2 - x1 + pad * 2), h: Math.max(1, y2 - y1 + pad * 2) };
}

/** True when `p` is within `radius` of any segment of the polyline. */
export function polylineHit(points: [number, number][], p: Point, radius: number): boolean {
  for (let i = 1; i < points.length; i++) {
    if (distToSegment(p, { x: points[i - 1][0], y: points[i - 1][1] }, { x: points[i][0], y: points[i][1] }) <= radius) return true;
  }
  return false;
}

export function polylineLength(points: [number, number][]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) l += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  return l;
}

/** Point at a fraction of the polyline's length (label / delete-button placement). */
export function pointAlong(points: [number, number][], t: number): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return { x: points[0][0], y: points[0][1] };
  const target = polylineLength(points) * t;
  let acc = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const seg = Math.hypot(bx - ax, by - ay);
    if (acc + seg >= target && seg > 0) {
      const k = (target - acc) / seg;
      return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k };
    }
    acc += seg;
  }
  const [lx, ly] = points[points.length - 1];
  return { x: lx, y: ly };
}

// ---------------------------------------------------------------------------
// Board-level relinking
// ---------------------------------------------------------------------------

/** Objects a connector can attach to / must route around. */
export function isAttachable(o: BoardObject): boolean {
  return o.type !== 'connector' && o.type !== 'stroke';
}

function terminalFor(end: ConnectorEnd, byId: Map<string, BoardObject>): Terminal {
  const o = end.objectId ? byId.get(end.objectId) : undefined;
  if (o) return { box: { x: o.x, y: o.y, w: o.w, h: o.h }, point: { x: end.x, y: end.y }, anchor: end.anchor };
  return { box: null, point: { x: end.x, y: end.y } };
}

/** Recompute one connector's route, bounds and stored end positions against the given objects. */
export function routeOne(c: ConnectorObject, objects: BoardObject[], byId = new Map(objects.map((o) => [o.id, o]))): ConnectorObject {
  const from = terminalFor(c.from, byId);
  const to = terminalFor(c.to, byId);
  const obstacles = objects
    .filter((o) => isAttachable(o) && o.id !== c.from.objectId && o.id !== c.to.objectId)
    .map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }));
  const points = routeConnector(from, to, c.style, obstacles);
  const first = points[0];
  const last = points[points.length - 1];
  const b = polylineBounds(points, Math.max(8, c.strokeWidth * 3));
  return {
    ...c,
    points,
    x: b.x, y: b.y, w: b.w, h: b.h,
    from: { ...c.from, x: first[0], y: first[1] },
    to: { ...c.to, x: last[0], y: last[1] },
  };
}

/**
 * Re-route every connector that could be affected by the change from `prev` to `next`:
 * one of its ends moved, or any attachable object whose box changed lies near its route.
 * Connectors whose target object disappeared become free at their last anchor.
 */
export function relinkConnectors(prev: BoardObject[] | null, next: BoardObject[]): BoardObject[] {
  if (!next.some((o) => o.type === 'connector')) return next;
  const prevById = prev ? new Map(prev.map((o) => [o.id, o])) : null;
  const byId = new Map(next.map((o) => [o.id, o]));
  // Boxes that changed (moved/resized/added/removed) since prev.
  const changed: Box[] = [];
  const changedIds = new Set<string>();
  const sameBox = (a: BoardObject, b: BoardObject) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  if (prevById) {
    for (const o of next) {
      if (!isAttachable(o)) continue;
      const p = prevById.get(o.id);
      if (!p || !sameBox(p, o)) { changed.push(inflate(o, ROUTE_MARGIN * 2)); changedIds.add(o.id); if (p) changed.push(inflate(p, ROUTE_MARGIN * 2)); }
    }
    for (const p of prev!) if (isAttachable(p) && !byId.has(p.id)) { changed.push(inflate(p, ROUTE_MARGIN * 2)); changedIds.add(p.id); }
  }
  let touched = false;
  const out = next.map((o) => {
    if (o.type !== 'connector') return o;
    const pc = prevById?.get(o.id) as ConnectorObject | undefined;
    const sameAnchor = (a?: ConnectorAnchor, b?: ConnectorAnchor) => a?.side === b?.side && a?.offset === b?.offset;
    const endsChanged = !pc || pc.from.objectId !== o.from.objectId || pc.to.objectId !== o.to.objectId || pc.style !== o.style || pc.strokeWidth !== o.strokeWidth
      || !sameAnchor(pc.from.anchor, o.from.anchor) || !sameAnchor(pc.to.anchor, o.to.anchor)
      || (!o.from.objectId && (pc.from.x !== o.from.x || pc.from.y !== o.from.y)) || (!o.to.objectId && (pc.to.x !== o.to.x || pc.to.y !== o.to.y));
    const targetChanged = (o.from.objectId && changedIds.has(o.from.objectId)) || (o.to.objectId && changedIds.has(o.to.objectId));
    const nearChange = !prevById || changed.some((b) => intersects(b, o));
    // A lost target: detach (keep the last anchor so the line stays where it was).
    let c = o;
    if (c.from.objectId && !byId.has(c.from.objectId)) c = { ...c, from: { ...c.from, objectId: null, anchor: undefined } };
    if (c.to.objectId && !byId.has(c.to.objectId)) c = { ...c, to: { ...c.to, objectId: null, anchor: undefined } };
    if (!endsChanged && !targetChanged && !nearChange && c === o && o.points.length) return o;
    touched = true;
    return routeOne(c, next, byId);
  });
  return touched ? out : next;
}

/** Objects under / near a world point that a connector end may snap to (topmost first). */
export function snapTarget(p: Point, objects: BoardObject[], radius: number, exclude?: string | null): BoardObject | null {
  let best: BoardObject | null = null;
  let bestDist = Infinity;
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i];
    if (!isAttachable(o) || o.id === exclude) continue;
    if (pointInBox(p, o)) return o; // inside wins, topmost first
    if (pointInBox(p, o, radius)) {
      const d = nearestSide(o, p).dist;
      if (d < bestDist) { bestDist = d; best = o; }
    }
  }
  return best;
}
