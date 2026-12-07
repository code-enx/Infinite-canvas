import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CLIPBOARD_MARKER, useStore, type Tool } from '../store/useStore';
import { IMAGE_NOTE_GAP } from '../model/types';
import type { BoardObject, ConnectorAnchor, ConnectorObject, ImageObject, ObjectId } from '../model/types';
import {
  cameraToFit,
  expandBox,
  intersects,
  normalizeBox,
  screenToWorld,
  snap,
  unionBoxes,
  visibleWorldRect,
  zoomAround,
  type Box,
  type Point,
} from '../model/geometry';
import { createChecklist, createConnector, createLink, createNote, createShape, createStroke, imageContentBox, imageNoteAreaHeight, imageOriginalSize, translateObject, withImageNote } from '../model/document';
import { anchorAtPoint, pointOnSide, SNAP_PX, polylineHit, routeConnector, snapTarget } from '../model/routing';
import { importDataTransfer, type ImportResult } from './importers';
import { GridLayer } from './GridLayer';
import { resizeBox, resizeImageBox, type ResizeHandle } from './resize';
export { resizeBox } from './resize';
import { ObjectView } from './ObjectView';
import { strokeHit, strokeToPath } from './strokes';
import { hasRealPressure, isBarrelButton, isEraserButton, PenStats, samplesFromEvent } from './penInput';
import { ContextMenu, type MenuItem } from '../components/ContextMenu';
import { useFilePicker } from '../components/FilePickerContext';

type Handle = ResizeHandle;

type Gesture =
  | { kind: 'pan'; pointerId: number; startClient: Point; startCam: { x: number; y: number }; middle?: boolean }
  | { kind: 'marquee'; pointerId: number; start: Point; current: Point; additive: boolean; base: ObjectId[] }
  | { kind: 'move'; pointerId: number; start: Point; originals: BoardObject[]; moved: boolean }
  | { kind: 'resize'; pointerId: number; handle: Handle; id: ObjectId; orig: Box; imageOrig?: ImageObject; start: Point; committed: boolean }
  | { kind: 'draw'; pointerId: number; points: [number, number, number][]; pressureSource: 'pen' | 'simulated' }
  | { kind: 'create'; pointerId: number; shape: 'rect' | 'ellipse'; start: Point; current: Point }
  | { kind: 'erase'; pointerId: number; committed: boolean }
  /** Connector tool: drag from an object (or a free point) to another. */
  | { kind: 'connect'; pointerId: number; fromId: ObjectId | null; fromAnchor?: ConnectorAnchor; start: Point; current: Point; targetId: ObjectId | null }
  /** Select tool: dragging one end of an existing connector to re-attach / free it. */
  | { kind: 'connector-end'; pointerId: number; id: ObjectId; end: 'from' | 'to'; current: Point; targetId: ObjectId | null; committed: boolean }
  | { kind: 'pinch' };

export const penStats = new PenStats();

const HANDLE_CURSORS: Record<Handle, string> = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
};

export function Canvas() {
  const { saveImageFile } = useFilePicker();
  const rootRef = useRef<HTMLDivElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const touchesRef = useRef(new Map<number, Point>());
  const pinchRef = useRef<{ dist: number; mid: Point } | null>(null);
  const spaceRef = useRef(false);
  const suppressMiddlePasteUntilRef = useRef(0);
  const keyboardPasteUntilRef = useRef(0);
  const rafRef = useRef(0);

  const [size, setSize] = useState({ w: 800, h: 600 });
  const [liveStroke, setLiveStroke] = useState<{ points: [number, number, number][]; pressureSource: 'pen' | 'simulated' } | null>(null);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [creating, setCreating] = useState<Box | null>(null);
  /** Live connector preview while dragging with the connector tool. */
  const [connecting, setConnecting] = useState<{ points: [number, number][]; targetId: ObjectId | null; fromId: ObjectId | null } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [, bump] = useState(0);

  const board = useStore((s) => s.project.boards.find((b) => b.id === s.boardId) ?? s.project.boards[0]);
  const settings = useStore((s) => s.project.settings);
  const selection = useStore((s) => s.selection);
  const editingId = useStore((s) => s.editingId);
  const tool = useStore((s) => s.tool);
  const theme = useStore((s) => s.theme);
  const pen = useStore((s) => s.pen);
  const showDiag = useStore((s) => s.showPenDiagnostics);

  const camera = board.camera;
  const objects = board.objects;

  // --- viewport size -------------------------------------------------------
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect;
      setSize({ w: Math.max(1, r.width), h: Math.max(1, r.height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // --- space-to-pan ----------------------------------------------------------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTypingTarget(e.target)) {
        spaceRef.current = true;
        e.preventDefault();
        bump((n) => n + 1);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceRef.current = false;
        bump((n) => n + 1);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // --- helpers -------------------------------------------------------------
  const toWorld = useCallback(
    (clientX: number, clientY: number): Point => {
      const r = rootRef.current!.getBoundingClientRect();
      return screenToWorld({ x: clientX - r.left, y: clientY - r.top }, useStore.getState().board().camera);
    },
    [],
  );
  const toLocal = (clientX: number, clientY: number): Point => {
    const r = rootRef.current!.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const objectAt = (target: EventTarget | null): BoardObject | null => {
    const el = (target as HTMLElement | null)?.closest?.('[data-oid]') as HTMLElement | null;
    if (!el) return null;
    const id = el.dataset.oid!;
    return useStore.getState().board().objects.find((o) => o.id === id) ?? null;
  };

  const effectiveTool = (e: React.PointerEvent): Tool => {
    const s = useStore.getState();
    if (e.pointerType === 'pen') {
      if (isEraserButton(e.nativeEvent)) return 'eraser';
      if (isBarrelButton(e.nativeEvent)) return 'hand';
      if (s.pen.penAlwaysDraws && s.tool === 'select') return 'pen';
    }
    return s.tool;
  };

  // --- wheel: zoom (ctrl/pinch) or pan ---------------------------------------
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = useStore.getState();
      const cam = s.board().camera;
      const r = el.getBoundingClientRect();
      const anchor = { x: e.clientX - r.left, y: e.clientY - r.top };
      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0025));
        s.setCamera(zoomAround(cam, factor, anchor));
      } else {
        const k = e.deltaMode === 1 ? 20 : 1;
        const dx = (e.shiftKey ? e.deltaY : e.deltaX) * k;
        const dy = (e.shiftKey ? 0 : e.deltaY) * k;
        s.setCamera({ ...cam, x: cam.x - dx, y: cam.y - dy });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Mark keyboard paste shortcuts separately: ClipboardEvent itself has no modifier-key fields.
  // This keeps a deliberate Ctrl/Cmd+V working even immediately after a middle-button pan.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v') keyboardPasteUntilRef.current = Date.now() + 500;
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  // Linux/Electron can synthesize a system-clipboard paste after a middle click. Keep the
  // middle-button pan gesture, but cancel that auxiliary-click default so copied text is not
  // inserted on pointer release.
  useEffect(() => {
    const onMiddlePointerDown = (event: PointerEvent) => {
      if (event.button === 1 && rootRef.current?.contains(event.target as Node)) suppressMiddlePasteUntilRef.current = Date.now() + 400;
    };
    const onMiddleDown = (event: MouseEvent) => {
      if (event.button === 1 && rootRef.current?.contains(event.target as Node)) suppressMiddlePasteUntilRef.current = Date.now() + 400;
    };
    const onAuxClick = (event: MouseEvent) => {
      if (event.button !== 1 || !rootRef.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressMiddlePasteUntilRef.current = Date.now() + 900;
    };
    window.addEventListener('pointerdown', onMiddlePointerDown, true);
    window.addEventListener('mousedown', onMiddleDown, true);
    window.addEventListener('auxclick', onAuxClick, true);
    return () => {
      window.removeEventListener('pointerdown', onMiddlePointerDown, true);
      window.removeEventListener('mousedown', onMiddleDown, true);
      window.removeEventListener('auxclick', onAuxClick, true);
    };
  }, []);

  // --- pointer down ----------------------------------------------------------
  const onPointerDown = (e: React.PointerEvent) => {
    const s = useStore.getState();
    setMenu(null);
    if (e.pointerType === 'pen') penStats.push(e.nativeEvent, 1);

    // Touch: one finger pans, two fingers pinch-zoom.
    if (e.pointerType === 'touch') {
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      rootRef.current!.setPointerCapture(e.pointerId);
      if (touchesRef.current.size === 2) {
        const [a, b] = [...touchesRef.current.values()];
        pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
        gestureRef.current = { kind: 'pinch' };
      } else {
        gestureRef.current = { kind: 'pan', pointerId: e.pointerId, startClient: { x: e.clientX, y: e.clientY }, startCam: { x: s.board().camera.x, y: s.board().camera.y } };
      }
      return;
    }

    if (e.button === 2) return; // context menu handled separately

    const t = effectiveTool(e);
    const world = toWorld(e.clientX, e.clientY);
    const capture = () => rootRef.current!.setPointerCapture(e.pointerId);

    if (e.button === 1 || spaceRef.current || t === 'hand') {
      if (e.button === 1) suppressMiddlePasteUntilRef.current = Date.now() + 400;
      capture();
      gestureRef.current = { kind: 'pan', pointerId: e.pointerId, startClient: { x: e.clientX, y: e.clientY }, startCam: { x: s.board().camera.x, y: s.board().camera.y }, middle: e.button === 1 };
      e.preventDefault();
      return;
    }

    if (t === 'pen') {
      capture();
      const pressureSource = hasRealPressure(e.nativeEvent) ? 'pen' : 'simulated';
      penStats.reset();
      const points: [number, number, number][] = [[world.x, world.y, pressureSource === 'pen' ? e.pressure : 0.5]];
      gestureRef.current = { kind: 'draw', pointerId: e.pointerId, points, pressureSource };
      setLiveStroke({ points, pressureSource });
      if (s.selection.length) s.setSelection([]);
      s.setEditing(null);
      e.preventDefault();
      return;
    }

    if (t === 'eraser') {
      capture();
      gestureRef.current = { kind: 'erase', pointerId: e.pointerId, committed: false };
      eraseAt(world);
      e.preventDefault();
      return;
    }

    if (t === 'rect' || t === 'ellipse') {
      capture();
      gestureRef.current = { kind: 'create', pointerId: e.pointerId, shape: t, start: world, current: world };
      s.setEditing(null);
      e.preventDefault();
      return;
    }

    if (t === 'note' || t === 'text') {
      const g = settings.snapToGrid ? settings.gridSize : 1;
      const note = createNote(snap(world.x, g), snap(world.y, g), { kind: t === 'note' ? 'box' : 'text' });
      s.addObjects([note], true);
      s.setTool('select'); // setTool clears editing, so switch tools BEFORE entering edit mode
      s.setEditing(note.id);
      e.preventDefault();
      return;
    }

    if (t === 'checklist') {
      const list = createChecklist(world.x, world.y);
      s.addObjects([list], true);
      s.setTool('select');
      s.setEditing(list.id);
      e.preventDefault();
      return;
    }

    if (t === 'link') {
      const link = createLink(world.x, world.y);
      s.addObjects([link], true);
      s.setTool('select');
      s.setEditing(link.id);
      e.preventDefault();
      return;
    }

    if (t === 'connector') {
      capture();
      const from = snapTarget(world, s.board().objects, SNAP_PX / s.board().camera.zoom);
      const fromAnchor = from ? anchorAtPoint({ x: from.x, y: from.y, w: from.w, h: from.h }, world) : undefined;
      const fromId = from?.id ?? null;
      gestureRef.current = { kind: 'connect', pointerId: e.pointerId, fromId, fromAnchor, start: world, current: world, targetId: null };
      setConnecting({ points: previewRoute(s.board().objects, fromId, world, null, world, fromAnchor), targetId: fromId, fromId });
      s.setEditing(null);
      if (s.selection.length) s.setSelection([]);
      e.preventDefault();
      return;
    }

    // ---- select tool
    const handleEl = (e.target as HTMLElement).closest?.('[data-handle]') as HTMLElement | null;
    if (handleEl && s.selection.length === 1) {
      const o = s.board().objects.find((x) => x.id === s.selection[0]);
      if (o && o.type === 'connector' && !o.locked && (handleEl.dataset.handle === 'from' || handleEl.dataset.handle === 'to')) {
        capture();
        gestureRef.current = { kind: 'connector-end', pointerId: e.pointerId, id: o.id, end: handleEl.dataset.handle, current: world, targetId: null, committed: false };
        e.preventDefault();
        return;
      }
      if (o && !o.locked && o.type !== 'connector') {
        capture();
        gestureRef.current = {
          kind: 'resize',
          pointerId: e.pointerId,
          handle: handleEl.dataset.handle as Handle,
          id: o.id,
          orig: { x: o.x, y: o.y, w: o.w, h: o.h },
          ...(o.type === 'image' ? { imageOrig: o } : {}),
          start: world,
          committed: false,
        };
        e.preventDefault();
        return;
      }
    }

    const hit = objectAt(e.target);
    if (hit) {
      if (s.editingId === hit.id) return; // let the text editor handle it
      s.setEditing(null);
      let sel = s.selection;
      if (e.shiftKey) {
        sel = sel.includes(hit.id) ? sel.filter((id) => id !== hit.id) : [...sel, hit.id];
        s.setSelection(sel);
      } else if (!sel.includes(hit.id)) {
        sel = [hit.id];
        s.setSelection(sel);
      }
      capture();
      const selSet = new Set(sel);
      const originals = s.board().objects.filter((o) => selSet.has(o.id) && !o.locked);
      gestureRef.current = { kind: 'move', pointerId: e.pointerId, start: world, originals, moved: false };
      e.preventDefault();
      return;
    }

    // empty canvas → marquee
    s.setEditing(null);
    if (!e.shiftKey && s.selection.length) s.setSelection([]);
    capture();
    gestureRef.current = { kind: 'marquee', pointerId: e.pointerId, start: world, current: world, additive: e.shiftKey, base: e.shiftKey ? s.selection : [] };
    e.preventDefault();
  };

  // --- pointer move ----------------------------------------------------------
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    const s = useStore.getState();
    if (e.pointerType === 'pen') penStats.push(e.nativeEvent, e.nativeEvent.getCoalescedEvents?.().length ?? 1);
    if (showDiag && e.pointerType === 'pen' && !g) bump((n) => n + 1);
    if (!g) return;

    if (g.kind === 'pinch') {
      if (e.pointerType !== 'touch') return;
      touchesRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...touchesRef.current.values()];
      if (pts.length < 2 || !pinchRef.current) return;
      const [a, b] = pts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const cam = s.board().camera;
      const anchor = toLocal(mid.x, mid.y);
      let next = zoomAround(cam, dist / pinchRef.current.dist, anchor);
      next = { ...next, x: next.x + (mid.x - pinchRef.current.mid.x), y: next.y + (mid.y - pinchRef.current.mid.y) };
      s.setCamera(next);
      pinchRef.current = { dist, mid };
      return;
    }

    if ('pointerId' in g && g.pointerId !== e.pointerId) return;

    switch (g.kind) {
      case 'pan': {
        const cam = s.board().camera;
        s.setCamera({ ...cam, x: g.startCam.x + (e.clientX - g.startClient.x), y: g.startCam.y + (e.clientY - g.startClient.y) });
        return;
      }
      case 'marquee': {
        g.current = toWorld(e.clientX, e.clientY);
        const box = normalizeBox(g.start, g.current);
        setMarquee(box);
        const hits = s
          .board()
          .objects.filter((o) => intersects(box, o))
          .map((o) => o.id);
        const next = g.additive ? Array.from(new Set([...g.base, ...hits])) : hits;
        if (next.length !== s.selection.length || next.some((id, i) => id !== s.selection[i])) s.setSelection(next);
        return;
      }
      case 'move': {
        const w = toWorld(e.clientX, e.clientY);
        let dx = w.x - g.start.x;
        let dy = w.y - g.start.y;
        if (!g.moved) {
          if (Math.hypot(dx, dy) * s.board().camera.zoom < 3) return; // drag threshold
          g.moved = true;
          s.commit();
        }
        if (settings.snapToGrid && g.originals.length) {
          const gs = settings.gridSize;
          const o = g.originals[0];
          dx = snap(o.x + dx, gs) - o.x;
          dy = snap(o.y + dy, gs) - o.y;
        }
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        s.replaceObjects(g.originals.map((o) => translateObject(o, dx, dy)));
        return;
      }
      case 'resize': {
        if (!g.committed) {
          g.committed = true;
          s.commit();
        }
        const w = toWorld(e.clientX, e.clientY);
        const dx = w.x - g.start.x;
        const dy = w.y - g.start.y;

        // Always resize from the dimensions captured on pointer-down. Using live object bounds
        // here compounds the same pointer delta on every move event and makes images jump/stretch.
        if (g.imageOrig) {
          const originalMedia = imageContentBox(g.imageOrig);
          const media = resizeImageBox(originalMedia, g.handle, dx, dy, !e.shiftKey);
          if (settings.snapToGrid) {
            const gs = settings.gridSize;
            if (e.shiftKey) {
              media.w = Math.max(16, snap(media.w, gs));
              media.h = Math.max(16, snap(media.h, gs));
            } else {
              const snappedWidth = Math.max(16, snap(media.w, gs));
              const scale = Math.max(16 / originalMedia.w, 16 / originalMedia.h, snappedWidth / originalMedia.w);
              media.w = originalMedia.w * scale;
              media.h = originalMedia.h * scale;
              if (g.handle.includes('w')) media.x = originalMedia.x + originalMedia.w - media.w;
              else if (g.handle.includes('e')) media.x = originalMedia.x;
              else media.x = originalMedia.x + (originalMedia.w - media.w) / 2;
              if (g.handle.includes('n')) media.y = originalMedia.y + originalMedia.h - media.h;
              else if (g.handle.includes('s')) media.y = originalMedia.y;
              else media.y = originalMedia.y + (originalMedia.h - media.h) / 2;
            }
            media.x = snap(media.x, gs);
            media.y = snap(media.y, gs);
          }
          const noteH = g.imageOrig.noteEnabled ? imageNoteAreaHeight(g.imageOrig) : 0;
          s.updateObjects({
            [g.id]: {
              x: media.x,
              y: media.y,
              w: media.w,
              mediaH: media.h,
              h: media.h + (g.imageOrig.noteEnabled ? IMAGE_NOTE_GAP + noteH : 0),
            },
          });
        } else {
          const box = resizeBox(g.orig, g.handle, dx, dy, e.shiftKey);
          if (settings.snapToGrid) {
            const gs = settings.gridSize;
            box.x = snap(box.x, gs);
            box.y = snap(box.y, gs);
            box.w = Math.max(gs, snap(box.w, gs));
            box.h = Math.max(gs, snap(box.h, gs));
          }
          s.updateObjects({ [g.id]: box });
        }
        return;
      }
      case 'draw': {
        const cam = s.board().camera;
        const r = rootRef.current!.getBoundingClientRect();
        for (const ev of samplesFromEvent(e.nativeEvent)) {
          const p = screenToWorld({ x: ev.clientX - r.left, y: ev.clientY - r.top }, cam);
          const pressure = g.pressureSource === 'pen' ? ev.pressure : 0.5;
          const last = g.points[g.points.length - 1];
          if (last && Math.abs(last[0] - p.x) < 0.01 && Math.abs(last[1] - p.y) < 0.01) continue;
          g.points.push([p.x, p.y, pressure]);
        }
        if (!rafRef.current) {
          rafRef.current = requestAnimationFrame(() => {
            rafRef.current = 0;
            setLiveStroke({ points: g.points.slice(), pressureSource: g.pressureSource });
          });
        }
        return;
      }
      case 'create': {
        g.current = toWorld(e.clientX, e.clientY);
        let box = normalizeBox(g.start, g.current);
        if (e.shiftKey) {
          const d = Math.max(box.w, box.h);
          box = { x: g.current.x < g.start.x ? g.start.x - d : g.start.x, y: g.current.y < g.start.y ? g.start.y - d : g.start.y, w: d, h: d };
        }
        setCreating(box);
        return;
      }
      case 'erase': {
        for (const ev of samplesFromEvent(e.nativeEvent)) eraseAt(toWorld(ev.clientX, ev.clientY));
        return;
      }
      case 'connect': {
        const w = toWorld(e.clientX, e.clientY);
        const objs = s.board().objects;
        const target = snapTarget(w, objs, SNAP_PX / s.board().camera.zoom, g.fromId);
        const toAnchor = target ? anchorAtPoint({ x: target.x, y: target.y, w: target.w, h: target.h }, w) : undefined;
        g.current = w;
        g.targetId = target?.id ?? null;
        setConnecting({ points: previewRoute(objs, g.fromId, g.start, target?.id ?? null, w, g.fromAnchor, toAnchor), targetId: g.targetId, fromId: g.fromId });
        return;
      }
      case 'connector-end': {
        const w = toWorld(e.clientX, e.clientY);
        const c = s.board().objects.find((o) => o.id === g.id) as ConnectorObject | undefined;
        if (!c) return;
        if (!g.committed) {
          g.committed = true;
          s.commit();
        }
        const otherId = g.end === 'from' ? c.to.objectId : c.from.objectId;
        const target = snapTarget(w, s.board().objects, SNAP_PX / s.board().camera.zoom, otherId);
        const anchor = target ? anchorAtPoint({ x: target.x, y: target.y, w: target.w, h: target.h }, w) : undefined;
        const point = target && anchor ? pointOnSide({ x: target.x, y: target.y, w: target.w, h: target.h }, anchor) : w;
        g.targetId = target?.id ?? null;
        g.current = w;
        s.updateObjects({ [c.id]: { [g.end]: { objectId: target?.id ?? null, x: point.x, y: point.y, ...(anchor ? { anchor } : {}) } } as Partial<ConnectorObject> });
        return;
      }
    }
  };

  /** Preview polyline for the connector being dragged (same router as the real thing). */
  const previewRoute = (objs: BoardObject[], fromId: ObjectId | null, start: Point, toId: ObjectId | null, cur: Point, fromAnchor?: ConnectorAnchor, toAnchor?: ConnectorAnchor): [number, number][] => {
    const byId = new Map(objs.map((o) => [o.id, o]));
    const fo = fromId ? byId.get(fromId) : undefined;
    const to = toId ? byId.get(toId) : undefined;
    const obstacles = objs.filter((o) => o.type !== 'connector' && o.type !== 'stroke' && o.id !== fromId && o.id !== toId);
    return routeConnector(
      { box: fo ? { x: fo.x, y: fo.y, w: fo.w, h: fo.h } : null, point: start, anchor: fromAnchor },
      { box: to ? { x: to.x, y: to.y, w: to.w, h: to.h } : null, point: cur, anchor: toAnchor },
      useStore.getState().connectorStyle,
      obstacles,
    );
  };

  // --- pointer up / cancel ---------------------------------------------------
  const finish = (e: React.PointerEvent) => {
    const g = gestureRef.current;
    const s = useStore.getState();
    if (e.pointerType === 'touch') {
      touchesRef.current.delete(e.pointerId);
      if (touchesRef.current.size < 2) pinchRef.current = null;
      if (touchesRef.current.size === 0) gestureRef.current = null;
      else if (touchesRef.current.size === 1) {
        const [[id, p]] = [...touchesRef.current.entries()];
        gestureRef.current = { kind: 'pan', pointerId: id, startClient: p, startCam: { x: s.board().camera.x, y: s.board().camera.y } };
      }
      return;
    }
    if (!g || !('pointerId' in g) || g.pointerId !== e.pointerId) return;
    if (g.kind === 'pan' && g.middle) suppressMiddlePasteUntilRef.current = Date.now() + 900;
    gestureRef.current = null;
    try {
      rootRef.current!.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }

    switch (g.kind) {
      case 'marquee':
        setMarquee(null);
        break;
      case 'draw': {
        if (rafRef.current) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = 0;
        }
        setLiveStroke(null);
        if (g.points.length >= 1) {
          const sz = s.pen.size;
          const stroke = createStroke(g.points.length === 1 ? [g.points[0], [g.points[0][0] + 0.1, g.points[0][1], g.points[0][2]]] : g.points, {
            color: s.pen.color,
            size: sz,
            opacity: s.pen.opacity,
            pressureSource: g.pressureSource,
          });
          s.addObjects([stroke], false);
        }
        break;
      }
      case 'create': {
        setCreating(null);
        let box = normalizeBox(g.start, g.current);
        if (box.w < 4 && box.h < 4) box = { x: g.start.x, y: g.start.y, w: 160, h: 100 };
        const shape = createShape(box, g.shape, { stroke: theme === 'dark' ? '#93c5fd' : '#3b82f6' });
        s.addObjects([shape], true);
        s.setTool('select');
        break;
      }
      case 'connect': {
        setConnecting(null);
        const objs = s.board().objects;
        const len = Math.hypot(g.current.x - g.start.x, g.current.y - g.start.y) * s.board().camera.zoom;
        // A plain click (no drag) with the tool does nothing — it is not a mistake worth an object.
        if (len < 6 && !(g.fromId && g.targetId)) break;
        if (g.fromId && g.fromId === g.targetId) break;
        const pref = { style: s.connectorStyle, stroke: s.connectorColor, arrowEnd: s.connectorArrow };
        const byId = new Map(objs.map((o) => [o.id, o]));
        const fromObject = g.fromId ? byId.get(g.fromId) : undefined;
        const toObject = g.targetId ? byId.get(g.targetId) : undefined;
        const fromBox = fromObject ? { x: fromObject.x, y: fromObject.y, w: fromObject.w, h: fromObject.h } : null;
        const toBox = toObject ? { x: toObject.x, y: toObject.y, w: toObject.w, h: toObject.h } : null;
        const fromAnchor = fromBox ? g.fromAnchor ?? anchorAtPoint(fromBox, g.start) : undefined;
        const toAnchor = toBox ? anchorAtPoint(toBox, g.current) : undefined;
        const fromPoint = fromBox && fromAnchor ? pointOnSide(fromBox, fromAnchor) : g.start;
        const toPoint = toBox && toAnchor ? pointOnSide(toBox, toAnchor) : g.current;
        const c = createConnector(
          { objectId: g.fromId, x: fromPoint.x, y: fromPoint.y, ...(fromAnchor ? { anchor: fromAnchor } : {}) },
          { objectId: g.targetId, x: toPoint.x, y: toPoint.y, ...(toAnchor ? { anchor: toAnchor } : {}) },
          pref,
        );
        s.addObjects([c], true);
        if (!e.shiftKey) s.setTool('select'); // hold Shift to keep connecting
        break;
      }
      case 'connector-end': {
        const c = s.board().objects.find((o) => o.id === g.id) as ConnectorObject | undefined;
        // Dropping both ends on the same object makes no sense: snap the moved end free instead.
        if (c && c.from.objectId && c.from.objectId === c.to.objectId) s.updateObjects({ [c.id]: { [g.end]: { ...c[g.end], objectId: null, anchor: undefined } } as Partial<ConnectorObject> });
        break;
      }
      case 'move':
      case 'resize':
      case 'erase':
      case 'pan':
        break;
    }
  };

  const eraseAt = (world: Point) => {
    const s = useStore.getState();
    const radius = Math.max(6, s.pen.size) / s.board().camera.zoom;
    // Milestone 1: the eraser removes whole strokes. Partial (segment) erasing arrives in Milestone 4.
    // The eraser removes whole strokes — and connectors, which are the other "line" object.
    const victims = s
      .board()
      .objects.filter((o) => !o.locked && ((o.type === 'stroke' && strokeHit(o, world, radius)) || (o.type === 'connector' && polylineHit(o.points, world, radius + 4))))
      .map((o) => o.id);
    if (!victims.length) return;
    const g = gestureRef.current;
    const alreadyCommitted = g?.kind === 'erase' && g.committed;
    if (g?.kind === 'erase') g.committed = true;
    s.deleteObjects(victims, !alreadyCommitted);
  };

  // --- double click: edit note / create note ---------------------------------
  const onDoubleClick = (e: React.MouseEvent) => {
    const s = useStore.getState();
    if (s.tool !== 'select') return;
    // Pointer capture during the preceding click retargets dblclick to the root; hit-test by position instead.
    const targetEl = document.elementFromPoint(e.clientX, e.clientY);
    const hit = objectAt(targetEl);
    const onImageNote = hit?.type === 'image' && hit.noteEnabled && !!targetEl?.closest('.image-note-body');
    if (hit && (hit.type === 'note' || hit.type === 'link' || hit.type === 'checklist' || onImageNote)) {
      if (hit.locked) return;
      s.setSelection([hit.id]);
      s.commit();
      s.setEditing(hit.id);
      return;
    }
    if (!hit) {
      const w = toWorld(e.clientX, e.clientY);
      const g = settings.snapToGrid ? settings.gridSize : 1;
      const note = createNote(snap(w.x - 8, g), snap(w.y - 16, g), { kind: 'text' });
      s.addObjects([note], true);
      s.setEditing(note.id);
    }
  };

  // --- context menu ----------------------------------------------------------
  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const s = useStore.getState();
    const hit = objectAt(document.elementFromPoint(e.clientX, e.clientY) ?? e.target);
    const local = toLocal(e.clientX, e.clientY);
    if (hit) {
      const ids = s.selection.includes(hit.id) ? s.selection : [hit.id];
      if (!s.selection.includes(hit.id)) s.setSelection([hit.id]);
      const anyLocked = s.board().objects.some((o) => ids.includes(o.id) && o.locked);
      const extra: MenuItem[] = [];
      if (hit.type === 'link') {
        extra.push(
          { label: 'Open link in browser', disabled: !hit.url, onSelect: () => void s.platform.openExternal(hit.url) },
          { label: 'Edit link…', onSelect: () => { s.commit(); s.setEditing(hit.id); } },
          { label: 'Copy URL', disabled: !hit.url, onSelect: () => void navigator.clipboard?.writeText(hit.url) },
          { separator: true },
        );
      }
      if (hit.type === 'checklist') {
        const allDone = hit.items.every((i) => i.done);
        extra.push(
          { label: allDone ? 'Uncheck all' : 'Check all', onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { items: hit.items.map((i) => ({ ...i, done: !allDone })) } }); } },
          { label: 'Remove completed items', disabled: !hit.items.some((i) => i.done) || hit.items.every((i) => i.done), onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { items: hit.items.filter((i) => !i.done) } }); } },
          { separator: true },
        );
      }
      if (hit.type === 'connector') {
        const flip = () => { s.commit(); s.updateObjects({ [hit.id]: { from: hit.to, to: hit.from } }); };
        extra.push(
          { label: 'Curved', disabled: hit.style === 'curved', onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { style: 'curved' } }); } },
          { label: 'Angled (right-angle bends)', disabled: hit.style === 'orthogonal', onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { style: 'orthogonal' } }); } },
          { label: 'Straight', disabled: hit.style === 'straight', onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { style: 'straight' } }); } },
          { label: 'Reverse direction', onSelect: flip },
          { label: hit.label ? 'Edit label…' : 'Add label…', onSelect: () => { const v = window.prompt('Connector label', hit.label); if (v !== null) { s.commit(); s.updateObjects({ [hit.id]: { label: v.trim() } }); } } },
          { label: 'Detach both ends', disabled: !hit.from.objectId && !hit.to.objectId, onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: { from: { ...hit.from, objectId: null, anchor: undefined }, to: { ...hit.to, objectId: null, anchor: undefined } } }); } },
          { separator: true },
          { label: 'Remove connector', shortcut: 'Del', danger: true, onSelect: () => s.deleteObjects([hit.id]) },
          { separator: true },
        );
      }
      if (hit.type === 'image') {
        const asset = hit.assetId ? s.project.assets[hit.assetId] : undefined;
        extra.push(
          {
            label: hit.noteEnabled ? 'Hide note below image' : 'Add note below image',
            onSelect: () => {
              s.commit();
              const next = withImageNote(hit, !hit.noteEnabled);
              s.updateObjects({ [hit.id]: { x: next.x, y: next.y, w: next.w, h: next.h, mediaH: next.mediaH, noteEnabled: next.noteEnabled } });
            },
          },
          { label: 'Reset to original size', onSelect: () => { s.commit(); s.updateObjects({ [hit.id]: imageOriginalSize(hit) }); } },
          {
            label: asset ? 'Export original image…' : 'Open image source',
            onSelect: () => {
              if (asset) {
                if (s.platform.kind === 'electron') void saveImageFile(asset.data, asset.name);
                else void s.platform.exportDataUrl(asset.data, asset.name);
              } else if (hit.src) void s.platform.openExternal(hit.src);
            },
          },
          { separator: true },
        );
      }
      setMenu({
        x: local.x,
        y: local.y,
        items: [
          ...extra,
          { label: 'Duplicate', shortcut: 'Ctrl+D', onSelect: () => s.duplicateSelection() },
          { label: 'Copy', shortcut: 'Ctrl+C', onSelect: () => s.copySelection() },
          { label: anyLocked ? 'Unlock' : 'Lock', shortcut: 'Ctrl+L', onSelect: () => s.toggleLock(ids) },
          { separator: true },
          { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', onSelect: () => s.bringForward(ids, true) },
          { label: 'Bring forward', shortcut: 'Ctrl+]', onSelect: () => s.bringForward(ids) },
          { label: 'Send backward', shortcut: 'Ctrl+[', onSelect: () => s.sendBackward(ids) },
          { label: 'Send to back', shortcut: 'Ctrl+Shift+[', onSelect: () => s.sendBackward(ids, true) },
          { separator: true },
          { label: 'Delete', shortcut: 'Del', danger: true, onSelect: () => s.deleteObjects(ids) },
        ],
      });
    } else {
      const w = toWorld(e.clientX, e.clientY);
      setMenu({
        x: local.x,
        y: local.y,
        items: [
          { label: 'New text here', onSelect: () => { const n = createNote(w.x, w.y, { kind: 'text' }); s.addObjects([n]); s.setEditing(n.id); } },
          { label: 'New box note here', onSelect: () => { const n = createNote(w.x, w.y, { kind: 'box' }); s.addObjects([n]); s.setEditing(n.id); } },
          { label: 'New checklist here', onSelect: () => { const n = createChecklist(w.x, w.y); s.addObjects([n]); s.setEditing(n.id); } },
          { label: 'New link here', onSelect: () => { const n = createLink(w.x, w.y); s.addObjects([n]); s.setEditing(n.id); } },
          { label: 'Paste', shortcut: 'Ctrl+V', disabled: s.clipboard.length === 0, onSelect: () => s.pasteClipboard() },
          { separator: true },
          { label: 'Select all', shortcut: 'Ctrl+A', onSelect: () => s.setSelection(s.board().objects.map((o) => o.id)) },
          { label: 'Zoom to fit', shortcut: 'Shift+1', onSelect: () => zoomToFit() },
        ],
      });
    }
  };

  // --- drop & paste (files, website images, URLs, text) --------------------------
  const applyImport = useCallback((r: ImportResult) => {
    const s = useStore.getState();
    if (r.projectJson !== undefined) {
      if (!s.dirty || window.confirm('Open this project file? Unsaved changes in the current project will be discarded (autosave keeps a recovery copy).')) {
        try {
          s.loadProjectFromJson(r.projectJson, null);
          s.setToast('Project opened from dropped file');
        } catch (e) {
          window.alert(String((e as Error).message ?? e));
        }
      }
      return;
    }
    if (r.objects.length) {
      s.addObjects(r.objects, true);
      s.setTool('select');
    }
    if (r.notes.length) s.setToast(r.notes[0]);
    else if (!r.objects.length) s.setToast('Nothing importable was dropped');
  }, []);

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOver(false);
    const at = toWorld(e.clientX, e.clientY);
    void importDataTransfer(e.dataTransfer, at).then(applyImport).catch((err) => useStore.getState().setToast(`Import failed: ${String(err)}`));
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (Date.now() < suppressMiddlePasteUntilRef.current && Date.now() >= keyboardPasteUntilRef.current) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (isTypingTarget(e.target) || !e.clipboardData) return;
      const s = useStore.getState();
      const text = e.clipboardData.getData('text/plain');
      // Our own objects (copied with Ctrl+C) win over the plain-text mirror we wrote.
      if ((text.startsWith(CLIPBOARD_MARKER) || (!text && e.clipboardData.files.length === 0)) && s.clipboard.length) {
        e.preventDefault();
        s.pasteClipboard();
        return;
      }
      e.preventDefault();
      const at = viewportApi.centerWorld();
      void importDataTransfer(e.clipboardData, { x: at.x - 120, y: at.y - 60 }).then((r) => {
        if (!r.objects.length && !r.projectJson && s.clipboard.length) s.pasteClipboard();
        else applyImport(r);
      });
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [applyImport]);

  const zoomToFit = useCallback(() => {
    const s = useStore.getState();
    const box = unionBoxes(s.board().objects.map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h })));
    if (box) s.setCamera(cameraToFit(box, size.w, size.h));
    else s.setCamera({ x: size.w / 2, y: size.h / 2, zoom: 1 });
  }, [size]);

  // Expose viewport-dependent actions to the keyboard hook / toolbar.
  useEffect(() => {
    viewportApi.zoomToFit = zoomToFit;
    viewportApi.zoomToSelection = () => {
      const s = useStore.getState();
      const sel = new Set(s.selection);
      const box = unionBoxes(s.board().objects.filter((o) => sel.has(o.id)).map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h })));
      if (box) s.setCamera(cameraToFit(box, size.w, size.h, 120));
    };
    viewportApi.zoomBy = (f) => {
      const s = useStore.getState();
      s.setCamera(zoomAround(s.board().camera, f, { x: size.w / 2, y: size.h / 2 }));
    };
    viewportApi.resetZoom = () => {
      const s = useStore.getState();
      const cam = s.board().camera;
      const centre = screenToWorld({ x: size.w / 2, y: size.h / 2 }, cam);
      s.setCamera({ zoom: 1, x: size.w / 2 - centre.x, y: size.h / 2 - centre.y });
    };
    viewportApi.centerWorld = () => ({ x: (size.w / 2 - camera.x) / camera.zoom, y: (size.h / 2 - camera.y) / camera.zoom });
  }, [zoomToFit, size, camera]);

  // --- culling -----------------------------------------------------------------
  const visible = useMemo(() => {
    const rect = expandBox(visibleWorldRect(camera, size.w, size.h), 200 / camera.zoom);
    return objects.filter((o) => intersects(rect, o));
  }, [objects, camera, size]);

  const selSet = useMemo(() => new Set(selection), [selection]);
  const selectionBox = useMemo(() => unionBoxes(objects.filter((o) => selSet.has(o.id)).map((o) => ({ x: o.x, y: o.y, w: o.w, h: o.h }))), [objects, selSet]);
  const single = selection.length === 1 ? objects.find((o) => o.id === selection[0]) : undefined;
  const g0 = gestureRef.current;
  const snapId = connecting ? connecting.targetId ?? connecting.fromId : g0?.kind === 'connector-end' ? g0.targetId : null;

  const cursor = (() => {
    const g = gestureRef.current;
    if (g?.kind === 'pan' || spaceRef.current || tool === 'hand') return g?.kind === 'pan' ? 'grabbing' : 'grab';
    if (tool === 'pen') return 'crosshair';
    if (tool === 'eraser') return 'cell';
    if (tool === 'rect' || tool === 'ellipse' || tool === 'note' || tool === 'connector') return 'crosshair';
    return 'default';
  })();

  const dark = theme === 'dark';
  const hs = 8 / camera.zoom; // handle size in world units

  return (
    <div
      ref={rootRef}
      className="canvas-root"
      style={{ cursor, background: settings.canvasColor ?? undefined, touchAction: 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={finish}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      onDragOverCapture={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDropCapture={onDrop}
    >
      <GridLayer camera={camera} width={size.w} height={size.h} grid={settings.grid} gridSize={settings.gridSize} dark={dark} />

      <div className="world" style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}>
        {visible.map((o) => (
          <ObjectView key={o.id} object={o} selected={selSet.has(o.id)} editing={editingId === o.id} zoom={camera.zoom} snapTarget={o.id === snapId} />
        ))}

        {connecting && connecting.points.length >= 2 && (
          <svg className="live-stroke connector-preview" style={{ overflow: 'visible' }}>
            <path d={connecting.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ')} fill="none" stroke="var(--accent)" strokeWidth={2 / camera.zoom} strokeDasharray={connecting.targetId ? undefined : `${6 / camera.zoom} ${5 / camera.zoom}`} strokeLinejoin="round" strokeLinecap="round" />
            <circle cx={connecting.points[connecting.points.length - 1][0]} cy={connecting.points[connecting.points.length - 1][1]} r={(connecting.targetId ? 5 : 4) / camera.zoom} fill={connecting.targetId ? 'var(--accent)' : 'var(--panel)'} stroke="var(--accent)" strokeWidth={1.5 / camera.zoom} />
          </svg>
        )}

        {liveStroke && liveStroke.points.length > 0 && (
          <svg className="live-stroke" style={{ overflow: 'visible' }}>
            <path
              d={strokeToPath(liveStroke.points, { size: pen.size, pressureSource: liveStroke.pressureSource, streamline: pen.streamline, live: true })}
              fill={pen.color}
              fillOpacity={pen.opacity}
            />
          </svg>
        )}

        {creating && <div className={`creating creating-${tool}`} style={{ transform: `translate(${creating.x}px, ${creating.y}px)`, width: creating.w, height: creating.h, borderWidth: 2 / camera.zoom }} />}

        {marquee && <div className="marquee" style={{ transform: `translate(${marquee.x}px, ${marquee.y}px)`, width: marquee.w, height: marquee.h, borderWidth: 1 / camera.zoom }} />}

        {selectionBox && !editingId && single?.type !== 'connector' && (
          <div className="selection-box" style={{ transform: `translate(${selectionBox.x}px, ${selectionBox.y}px)`, width: selectionBox.w, height: selectionBox.h, borderWidth: 1.5 / camera.zoom }}>
            {single && single.type !== 'stroke' && !single.locked &&
              ((single.type === 'checklist' ? ['e', 'w'] : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) as Handle[]).map((h) => (
                <div
                  key={h}
                  data-handle={h}
                  className="handle"
                  style={{
                    width: hs,
                    height: hs,
                    borderWidth: 1.5 / camera.zoom,
                    cursor: HANDLE_CURSORS[h],
                    left: h.includes('w') ? -hs / 2 : h.includes('e') ? selectionBox.w - hs / 2 : selectionBox.w / 2 - hs / 2,
                    top: h.includes('n') ? -hs / 2 : h.includes('s') ? selectionBox.h - hs / 2 : selectionBox.h / 2 - hs / 2,
                  }}
                />
              ))}
            {single?.locked && <div className="lock-badge" style={{ fontSize: 10 / camera.zoom, padding: `${2 / camera.zoom}px ${5 / camera.zoom}px` }}>LOCKED</div>}
          </div>
        )}
      </div>

      {dragOver && <div className="drop-overlay">Drop to add to the board</div>}

      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}

      {objects.length === 0 && !liveStroke && (
        <div className="empty-hint">
          Double-click to write · drop images or links · <kbd>P</kbd> pen · <kbd>K</kbd> connector · <button className="link-btn" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useStore.getState().setTips(true); }}>more tips</button>
        </div>
      )}
    </div>
  );
}

/** Imperative hooks the toolbar and shortcuts use for viewport-size-dependent actions. */
export const viewportApi: {
  zoomToFit: () => void;
  zoomToSelection: () => void;
  zoomBy: (factor: number) => void;
  resetZoom: () => void;
  centerWorld: () => Point;
} = {
  zoomToFit: () => {},
  zoomToSelection: () => {},
  zoomBy: () => {},
  resetZoom: () => {},
  centerWorld: () => ({ x: 0, y: 0 }),
};

export function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

