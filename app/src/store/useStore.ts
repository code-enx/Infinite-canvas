/**
 * Application state (zustand). Holds the open project, the active board, the
 * selection, the camera, the active tool, and per-board undo/redo history.
 *
 * History model (Milestone 1): snapshot of the board's object array at each
 * "commit" boundary (end of drag, end of text edit, create, delete, …).
 * Arrays are shared structurally, so a snapshot costs one array copy, not a deep
 * copy. Milestone 2 may switch to inverse patches if profiling shows a need.
 */
import { create } from 'zustand';
import {
  cloneObjects,
  createBoard,
  createProject,
  parseProject,
  serializeProject,
  translateObject,
} from '../model/document';
import type { Asset, Board, BoardObject, Camera, ObjectId, Project, ProjectSettings } from '../model/types';
import { clampZoom } from '../model/geometry';
import { relinkConnectors } from '../model/routing';
import { detectPlatform, type Platform } from '../platform';

export type Tool = 'select' | 'hand' | 'text' | 'note' | 'checklist' | 'link' | 'rect' | 'ellipse' | 'pen' | 'eraser' | 'connector';

/** A project the user opened or saved before (persisted in preferences, newest first). */
export interface RecentProject {
  /** Platform location: a file path on the desktop, a file name in the browser. */
  location: string;
  name: string;
  /** ms since epoch */
  openedAt: number;
  boards: number;
}
export const RECENT_LIMIT = 12;
export type Theme = 'light' | 'dark';

export interface PenSettings {
  color: string;
  size: number;
  opacity: number;
  /** When true, a stylus always draws regardless of the active tool (mouse keeps the active tool). */
  penAlwaysDraws: boolean;
  /** Stroke smoothing 0..1 (perfect-freehand `streamline`). */
  streamline: number;
}

interface History {
  past: BoardObject[][];
  future: BoardObject[][];
}

const HISTORY_LIMIT = 200;
/** Prefix written to the system clipboard when board objects are copied. */
export const CLIPBOARD_MARKER = '\u200b\u200bic:';

export interface AppState {
  platform: Platform;
  project: Project;
  /** Where the project was last saved; null = never saved. Never persisted inside the project. */
  location: string | null;
  dirty: boolean;
  lastSavedAt: number | null;
  boardId: string;
  selection: ObjectId[];
  editingId: ObjectId | null;
  tool: Tool;
  theme: Theme;
  pen: PenSettings;
  histories: Record<string, History>;
  clipboard: BoardObject[];
  toast: string | null;
  showPenDiagnostics: boolean;
  sidebarOpen: boolean;
  /** Start screen (new / open / recent projects). Shown at launch and via the Home button. */
  showHome: boolean;
  showTips: boolean;
  recents: RecentProject[];
  /** Defaults for new connectors (the sub-toolbar edits these when nothing is selected). */
  connectorStyle: 'curved' | 'orthogonal' | 'straight';
  connectorColor: string;
  connectorArrow: boolean;

  // ---- derived helpers
  board(): Board;

  // ---- project / boards
  newProject(): void;
  loadProjectFromJson(json: string, location: string | null): void;
  replaceProject(p: Project, location: string | null): void;
  renameProject(name: string): void;
  updateSettings(patch: Partial<ProjectSettings>): void;
  addBoard(name?: string): void;
  renameBoard(id: string, name: string): void;
  deleteBoard(id: string): void;
  duplicateBoard(id: string): void;
  switchBoard(id: string): void;
  markSaved(location: string): void;
  setHome(open: boolean): void;
  setTips(open: boolean): void;
  setConnectorDefaults(p: Partial<{ connectorStyle: 'curved' | 'orthogonal' | 'straight'; connectorColor: string; connectorArrow: boolean }>): void;
  /** Replace the recent list (startup) or record a project at a location (open/save). */
  setRecents(list: RecentProject[]): void;
  rememberRecent(location: string, p: Project): void;
  forgetRecent(location: string): void;

  // ---- assets
  addAsset(asset: Asset): void;

  // ---- camera
  setCamera(cam: Camera): void;

  // ---- objects
  addObjects(objs: BoardObject[], select?: boolean): void;
  /** Live update without creating history (used during drags). */
  updateObjects(patches: Record<ObjectId, Partial<BoardObject>>): void;
  /** Replace an object fully (live, no history). */
  replaceObjects(objs: BoardObject[]): void;
  /** Record the current state as an undo point. Call once per user gesture, BEFORE mutating. */
  commit(): void;
  /** Delete objects. Pass recordHistory=false when the calling gesture already committed. Locked objects are skipped. */
  deleteObjects(ids: ObjectId[], recordHistory?: boolean): void;
  duplicateSelection(): void;
  copySelection(): void;
  pasteClipboard(): void;
  nudgeSelection(dx: number, dy: number): void;
  bringForward(ids: ObjectId[], toFront?: boolean): void;
  sendBackward(ids: ObjectId[], toBack?: boolean): void;
  toggleLock(ids: ObjectId[]): void;
  undo(): void;
  redo(): void;
  canUndo(): boolean;
  canRedo(): boolean;

  // ---- selection / tools / ui
  setSelection(ids: ObjectId[]): void;
  setEditing(id: ObjectId | null): void;
  setTool(t: Tool): void;
  setTheme(t: Theme): void;
  setPen(patch: Partial<PenSettings>): void;
  setToast(msg: string | null): void;
  togglePenDiagnostics(): void;
  toggleSidebar(): void;
}

function touch(p: Project, boardId: string, mut: (b: Board) => Board): Project {
  const t = new Date().toISOString();
  return { ...p, updatedAt: t, boards: p.boards.map((b) => (b.id === boardId ? { ...mut(b), updatedAt: t } : b)) };
}

export const useStore = create<AppState>()((set, get) => {
  const initial = createProject();

  // Every board mutation goes through here, so connectors are always re-routed against the
  // objects they attach to / must avoid (cheap: only connectors near a changed box recompute).
  const setObjects = (objects: BoardObject[]) =>
    set((s) => {
      const prev = s.board().objects;
      const next = relinkConnectors(prev, objects);
      return { dirty: true, project: touch(s.project, s.boardId, (b) => ({ ...b, objects: next })) };
    });

  return {
    platform: detectPlatform(),
    project: initial,
    location: null,
    dirty: false,
    lastSavedAt: null,
    boardId: initial.boards[0].id,
    selection: [],
    editingId: null,
    tool: 'select',
    theme: 'light',
    pen: { color: '#1f2937', size: 4, opacity: 1, penAlwaysDraws: true, streamline: 0.45 },
    histories: {},
    clipboard: [],
    toast: null,
    showPenDiagnostics: false,
    sidebarOpen: true,
    showHome: true,
    showTips: false,
    recents: [],
    connectorStyle: 'curved',
    connectorColor: '#64748b',
    connectorArrow: true,

    board() {
      const s = get();
      return s.project.boards.find((b) => b.id === s.boardId) ?? s.project.boards[0];
    },

    newProject() {
      const p = createProject();
      set({ project: p, boardId: p.boards[0].id, location: null, dirty: false, selection: [], editingId: null, histories: {}, showHome: false });
    },
    loadProjectFromJson(json, location) {
      const p = parseProject(json);
      get().replaceProject(p, location);
    },
    replaceProject(p, location) {
      set({ project: p, boardId: p.boards[0].id, location, dirty: false, selection: [], editingId: null, histories: {}, showHome: false });
      if (location) get().rememberRecent(location, p);
    },
    renameProject(name) {
      set((s) => ({ dirty: true, project: { ...s.project, name } }));
    },
    updateSettings(patch) {
      set((s) => ({ dirty: true, project: { ...s.project, settings: { ...s.project.settings, ...patch } } }));
    },
    addBoard(name) {
      const b = createBoard(name ?? `Board ${get().project.boards.length + 1}`);
      set((s) => ({ dirty: true, project: { ...s.project, boards: [...s.project.boards, b] }, boardId: b.id, selection: [], editingId: null }));
    },
    renameBoard(id, name) {
      set((s) => ({ dirty: true, project: { ...s.project, boards: s.project.boards.map((b) => (b.id === id ? { ...b, name } : b)) } }));
    },
    deleteBoard(id) {
      set((s) => {
        if (s.project.boards.length <= 1) return {};
        const boards = s.project.boards.filter((b) => b.id !== id);
        const boardId = s.boardId === id ? boards[0].id : s.boardId;
        const histories = { ...s.histories };
        delete histories[id];
        return { dirty: true, project: { ...s.project, boards }, boardId, histories, selection: [], editingId: null };
      });
    },
    duplicateBoard(id) {
      set((s) => {
        const src = s.project.boards.find((b) => b.id === id);
        if (!src) return {};
        const copy: Board = { ...createBoard(src.name + ' (copy)'), camera: { ...src.camera }, objects: cloneObjects(src.objects) };
        const idx = s.project.boards.findIndex((b) => b.id === id);
        const boards = [...s.project.boards];
        boards.splice(idx + 1, 0, copy);
        return { dirty: true, project: { ...s.project, boards }, boardId: copy.id, selection: [] };
      });
    },
    switchBoard(id) {
      if (get().project.boards.some((b) => b.id === id)) set({ boardId: id, selection: [], editingId: null });
    },
    markSaved(location) {
      set({ location, dirty: false, lastSavedAt: Date.now() });
      get().rememberRecent(location, get().project);
    },
    setConnectorDefaults(p) {
      set(p);
    },
    setHome(open) {
      set({ showHome: open, editingId: null });
    },
    setTips(open) {
      set({ showTips: open });
    },
    setRecents(list) {
      set({ recents: list });
    },
    rememberRecent(location, p) {
      const entry: RecentProject = { location, name: p.name, openedAt: Date.now(), boards: p.boards.length };
      const recents = [entry, ...get().recents.filter((r) => r.location !== location)].slice(0, RECENT_LIMIT);
      set({ recents });
      void get().platform.setPref('recentProjects', recents);
    },
    forgetRecent(location) {
      const recents = get().recents.filter((r) => r.location !== location);
      set({ recents });
      void get().platform.setPref('recentProjects', recents);
    },

    addAsset(asset) {
      set((s) => (s.project.assets[asset.id] ? {} : { dirty: true, project: { ...s.project, assets: { ...s.project.assets, [asset.id]: asset } } }));
    },

    setCamera(cam) {
      const c = { x: cam.x, y: cam.y, zoom: clampZoom(cam.zoom) };
      // Camera changes are persisted with the board but do not mark the project dirty.
      set((s) => ({ project: { ...s.project, boards: s.project.boards.map((b) => (b.id === s.boardId ? { ...b, camera: c } : b)) } }));
    },

    addObjects(objs, select = true) {
      get().commit();
      setObjects([...get().board().objects, ...objs]);
      if (select) set({ selection: objs.map((o) => o.id) });
    },
    updateObjects(patches) {
      const objects = get().board().objects.map((o) => (patches[o.id] ? ({ ...o, ...patches[o.id] } as BoardObject) : o));
      setObjects(objects);
    },
    replaceObjects(objs) {
      const map = new Map(objs.map((o) => [o.id, o]));
      setObjects(get().board().objects.map((o) => map.get(o.id) ?? o));
    },
    commit() {
      set((s) => {
        const b = s.board();
        const h = s.histories[b.id] ?? { past: [], future: [] };
        const past = [...h.past, b.objects];
        if (past.length > HISTORY_LIMIT) past.shift();
        return { histories: { ...s.histories, [b.id]: { past, future: [] } } };
      });
    },
    deleteObjects(ids, recordHistory = true) {
      const set_ = new Set(ids);
      const remaining = get().board().objects.filter((o) => !set_.has(o.id) || o.locked);
      if (remaining.length === get().board().objects.length) return;
      if (recordHistory) get().commit();
      setObjects(remaining);
      set((s) => ({ selection: s.selection.filter((id) => !set_.has(id)), editingId: s.editingId && set_.has(s.editingId) ? null : s.editingId }));
    },
    duplicateSelection() {
      const s = get();
      const sel = new Set(s.selection);
      const copies = cloneObjects(s.board().objects.filter((o) => sel.has(o.id)), 24, 24);
      if (copies.length) s.addObjects(copies, true);
    },
    copySelection() {
      const s = get();
      const sel = new Set(s.selection);
      const objs = s.board().objects.filter((o) => sel.has(o.id)).map((o) => structuredClone(o));
      if (!objs.length) return;
      set({ clipboard: objs });
      // Mirror to the system clipboard so paste can tell "our objects" from external text/images.
      // Plain-text fallback: the text of notes/links, which is useful in other apps too.
      const plain = objs.map((o) => (o.type === 'note' ? o.text : o.type === 'link' ? o.url : '')).filter(Boolean).join('\n');
      if (typeof navigator !== "undefined") void navigator.clipboard?.writeText(`${CLIPBOARD_MARKER}${plain}`).catch(() => {});
    },
    pasteClipboard() {
      const s = get();
      if (!s.clipboard.length) return;
      s.addObjects(cloneObjects(s.clipboard, 32, 32), true);
    },
    nudgeSelection(dx, dy) {
      const s = get();
      const sel = new Set(s.selection);
      if (!sel.size) return;
      s.commit();
      setObjects(s.board().objects.map((o) => (sel.has(o.id) && !o.locked ? translateObject(o, dx, dy) : o)));
    },
    bringForward(ids, toFront = false) {
      const s = get();
      const sel = new Set(ids);
      const objs = s.board().objects;
      s.commit();
      if (toFront) {
        setObjects([...objs.filter((o) => !sel.has(o.id)), ...objs.filter((o) => sel.has(o.id))]);
        return;
      }
      const arr = [...objs];
      for (let i = arr.length - 2; i >= 0; i--) {
        if (sel.has(arr[i].id) && !sel.has(arr[i + 1].id)) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
      }
      setObjects(arr);
    },
    sendBackward(ids, toBack = false) {
      const s = get();
      const sel = new Set(ids);
      const objs = s.board().objects;
      s.commit();
      if (toBack) {
        setObjects([...objs.filter((o) => sel.has(o.id)), ...objs.filter((o) => !sel.has(o.id))]);
        return;
      }
      const arr = [...objs];
      for (let i = 1; i < arr.length; i++) {
        if (sel.has(arr[i].id) && !sel.has(arr[i - 1].id)) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
      }
      setObjects(arr);
    },
    toggleLock(ids) {
      const s = get();
      const sel = new Set(ids);
      s.commit();
      setObjects(s.board().objects.map((o) => (sel.has(o.id) ? { ...o, locked: !o.locked } : o)));
    },
    undo() {
      const s = get();
      const b = s.board();
      const h = s.histories[b.id];
      if (!h || h.past.length === 0) return;
      const past = [...h.past];
      const prev = past.pop()!;
      set({ histories: { ...s.histories, [b.id]: { past, future: [b.objects, ...h.future] } }, selection: [], editingId: null });
      setObjects(prev);
    },
    redo() {
      const s = get();
      const b = s.board();
      const h = s.histories[b.id];
      if (!h || h.future.length === 0) return;
      const [next, ...future] = h.future;
      set({ histories: { ...s.histories, [b.id]: { past: [...h.past, b.objects], future } }, selection: [], editingId: null });
      setObjects(next);
    },
    canUndo() {
      const s = get();
      return (s.histories[s.boardId]?.past.length ?? 0) > 0;
    },
    canRedo() {
      const s = get();
      return (s.histories[s.boardId]?.future.length ?? 0) > 0;
    },

    setSelection(ids) {
      set({ selection: ids });
    },
    setEditing(id) {
      set({ editingId: id });
    },
    setTool(t) {
      set({ tool: t, editingId: null });
    },
    setTheme(t) {
      set({ theme: t });
      void get().platform.setPref('theme', t);
    },
    setPen(patch) {
      set((s) => {
        const pen = { ...s.pen, ...patch };
        void s.platform.setPref('pen', pen);
        return { pen };
      });
    },
    setToast(msg) {
      set({ toast: msg });
    },
    togglePenDiagnostics() {
      set((s) => ({ showPenDiagnostics: !s.showPenDiagnostics }));
    },
    toggleSidebar() {
      set((s) => ({ sidebarOpen: !s.sidebarOpen }));
    },
  };
});

/** Serialize the current project for saving. */
export function currentProjectJson(): string {
  return serializeProject(useStore.getState().project);
}
