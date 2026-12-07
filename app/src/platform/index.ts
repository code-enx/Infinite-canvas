/**
 * Platform abstraction. The canvas/UI code only ever talks to this interface.
 *
 *  - ElectronPlatform: real files through the preload bridge (desktop build).
 *  - BrowserPlatform : IndexedDB autosave + download/upload (used for `vite dev`,
 *                      automated tests, and the in-browser preview).
 *
 * Keeping this boundary strict is what lets us swap the shell (e.g. to Tauri if
 * WebKitGTK ever ships proper pen events) without touching the application.
 */
import type { Project } from '../model/types';
import { FILE_EXTENSION } from '../model/document';

export interface SaveResult {
  /** Opaque handle/path that identifies where the project lives. Never stored inside the project. */
  location: string;
  cancelled: boolean;
}

export interface OpenResult {
  json: string;
  location: string;
  cancelled: boolean;
}

export interface DirectoryEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedAt: number;
}

export interface SpecialFolder {
  label: string;
  path: string;
}

export interface Platform {
  readonly kind: 'electron' | 'browser';
  /** Save to a known location (atomic write on desktop). */
  save(location: string, json: string): Promise<void>;
  /** Ask the user where to save. */
  saveAs(json: string, suggestedName: string): Promise<SaveResult>;
  /** Ask the user which project file to open. */
  open(): Promise<OpenResult>;
  /**
   * Read a project from a location obtained earlier (recent-projects list). Resolves null when it
   * no longer exists or cannot be accessed; the caller then offers to forget the entry.
   */
  readLocation(location: string): Promise<string | null>;
  /** Fast local autosave for crash recovery (not the user's file). */
  writeAutosave(project: Project): Promise<void>;
  readAutosave(): Promise<Project | null>;
  clearAutosave(): Promise<void>;
  /** Read/write small preferences (theme, last tool…). */
  getPref<T>(key: string, fallback: T): Promise<T>;
  setPref<T>(key: string, value: T): Promise<void>;
  openExternal(url: string): Promise<void>;
  /**
   * Download an image URL (for images dragged from websites). Returns a data: URL or null when
   * it cannot be fetched (offline, CORS in browser mode, not an image).
   */
  fetchImage(url: string): Promise<{ dataUrl: string; mime: string } | null>;
  /** Read an image dropped as a file:// URI in the desktop shell. */
  readImageFile(path: string): Promise<{ name: string; mime: string; dataUrl: string } | null>;
  /** Save a data: URL to a user-chosen location (export original image). */
  exportDataUrl(dataUrl: string, suggestedName: string): Promise<void>;
  /** Whether the host shows its own unsaved-changes dialog on close (desktop). */
  readonly handlesCloseGuard: boolean;
  /** Inform the host of the dirty state (no-op in the browser). */
  setDirty(dirty: boolean): void;
  /** Report the result of a host-requested save (no-op in the browser). */
  saveDone(ok: boolean): void;
  /** Answer the host's "unsaved changes" prompt (no-op in the browser). */
  closeDecision(decision: 'save' | 'discard' | 'cancel'): void;
}

// ---------------------------------------------------------------------------
// Electron bridge typing (implemented in desktop/preload.cjs)
// ---------------------------------------------------------------------------
export interface DesktopBridge {
  saveFile(path: string, contents: string): Promise<void>;
  saveFileAs(contents: string, suggestedName: string): Promise<{ path: string | null }>;
  openFile(): Promise<{ path: string; contents: string } | null>;
  writeAutosave(contents: string): Promise<void>;
  readAutosave(): Promise<string | null>;
  clearAutosave(): Promise<void>;
  getPref(key: string): Promise<unknown>;
  setPref(key: string, value: unknown): Promise<void>;
  openExternal(url: string): Promise<void>;
  fetchImage(url: string): Promise<{ dataUrl: string; mime: string } | null>;
  exportDataUrl(dataUrl: string, suggestedName: string): Promise<void>;
  /** Read a file by path (recent projects). Null when missing. */
  readFile?(path: string): Promise<string | null>;
  /** Tell the shell whether there are unsaved changes (drives the native close dialog). */
  setDirty?(dirty: boolean): void;
  /** Answer the shell's save-before-close request. */
  saveDone?(ok: boolean): void;
  /** Answer the shell's close confirmation. */
  closeDecision?(decision: 'save' | 'discard' | 'cancel'): void;
  /** Close the Electron window through its guarded close path. */
  closeWindow(): void;
  /** List folders/files for the app-themed desktop file picker. */
  listDirectory(path: string, relativeTo?: string): Promise<{ path: string; parentPath: string | null; entries: DirectoryEntry[] }>;
  getSpecialFolders(): Promise<SpecialFolder[]>;
  createDirectory(parentPath: string, name: string): Promise<void>;
  readImageFile(path: string): Promise<{ name: string; mime: string; dataUrl: string }>;
  writeDataUrl(path: string, dataUrl: string): Promise<void>;
}

declare global {
  interface Window {
    icDesktop?: DesktopBridge;
  }
}

// ---------------------------------------------------------------------------
// IndexedDB helper (tiny, dependency-free)
// ---------------------------------------------------------------------------
const DB_NAME = 'infinite-canvas';
const STORE = 'kv';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDel(key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

// ---------------------------------------------------------------------------
// Browser platform
// ---------------------------------------------------------------------------
const AUTOSAVE_KEY = 'autosave';

export class BrowserPlatform implements Platform {
  readonly kind = 'browser' as const;
  readonly handlesCloseGuard = false;
  setDirty() {}
  saveDone() {}
  closeDecision() {}
  private handles = new Map<string, FileSystemFileHandle>();

  async save(location: string, json: string): Promise<void> {
    const handle = this.handles.get(location);
    if (handle) {
      const w = await handle.createWritable();
      await w.write(json);
      await w.close();
      return;
    }
    // No handle for this location (e.g. project restored from autosave after a restart, or a
    // download-only browser): pick a destination once via Save As; falls back to a download.
    if ('showSaveFilePicker' in window) throw Object.assign(new Error('No file handle for ' + location), { name: 'NoFileHandle' });
    downloadText(location.endsWith(FILE_EXTENSION) ? location : location + FILE_EXTENSION, json);
  }

  async saveAs(json: string, suggestedName: string): Promise<SaveResult> {
    const name = suggestedName.endsWith(FILE_EXTENSION) ? suggestedName : suggestedName + FILE_EXTENSION;
    const picker = (window as unknown as { showSaveFilePicker?: (o: unknown) => Promise<FileSystemFileHandle> }).showSaveFilePicker;
    if (picker) {
      try {
        const handle = await picker({
          suggestedName: name,
          types: [{ description: 'Infinite Canvas project', accept: { 'application/json': ['.json'] } }],
        });
        const w = await handle.createWritable();
        await w.write(json);
        await w.close();
        this.handles.set(handle.name, handle);
        void idbSet('handle:' + handle.name, handle).catch(() => {});
        return { location: handle.name, cancelled: false };
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return { location: '', cancelled: true };
        // SecurityError inside sandboxed iframes etc. -> fall through to download.
      }
    }
    downloadText(name, json);
    return { location: name, cancelled: false };
  }

  async open(): Promise<OpenResult> {
    // Prefer the File System Access API (Chromium family): we keep the handle, so a later
    // Ctrl+S writes back to the same file instead of downloading a copy.
    const picker = (window as unknown as { showOpenFilePicker?: (o: unknown) => Promise<FileSystemFileHandle[]> }).showOpenFilePicker;
    if (picker) {
      try {
        const [handle] = await picker({
          multiple: false,
          types: [{ description: 'Infinite Canvas project', accept: { 'application/json': ['.json'] } }],
        });
        const file = await handle.getFile();
        this.handles.set(handle.name, handle);
        void idbSet('handle:' + handle.name, handle).catch(() => {});
        return { json: await file.text(), location: handle.name, cancelled: false };
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return { json: '', location: '', cancelled: true };
        // SecurityError / NotAllowedError (e.g. sandboxed iframe) -> fall back to the upload input.
      }
    }
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return resolve({ json: '', location: '', cancelled: true });
        resolve({ json: await file.text(), location: file.name, cancelled: false });
      };
      // If the dialog is dismissed, `change` never fires; `cancel` does in modern browsers.
      input.addEventListener('cancel', () => resolve({ json: '', location: '', cancelled: true }));
      input.click();
    });
  }

  /** Recent projects in the browser: file handles survive reloads in IndexedDB; the browser may ask for permission again. */
  async readLocation(location: string): Promise<string | null> {
    let handle = this.handles.get(location);
    if (!handle) {
      try { handle = await idbGet<FileSystemFileHandle>('handle:' + location); } catch { handle = undefined; }
    }
    if (!handle) return null;
    try {
      const h = handle as FileSystemFileHandle & { queryPermission?: (o: unknown) => Promise<string>; requestPermission?: (o: unknown) => Promise<string> };
      if (h.queryPermission && (await h.queryPermission({ mode: 'readwrite' })) !== 'granted') {
        if (!h.requestPermission || (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') return null;
      }
      const file = await handle.getFile();
      this.handles.set(location, handle);
      return await file.text();
    } catch {
      return null;
    }
  }

  async writeAutosave(project: Project): Promise<void> {
    await idbSet(AUTOSAVE_KEY, { savedAt: Date.now(), project });
  }

  async readAutosave(): Promise<Project | null> {
    const v = await idbGet<{ project: Project }>(AUTOSAVE_KEY);
    return v?.project ?? null;
  }

  async clearAutosave(): Promise<void> {
    await idbDel(AUTOSAVE_KEY);
  }

  async getPref<T>(key: string, fallback: T): Promise<T> {
    try {
      const raw = localStorage.getItem('pref:' + key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  }

  async setPref<T>(key: string, value: T): Promise<void> {
    try {
      localStorage.setItem('pref:' + key, JSON.stringify(value));
    } catch {
      /* private mode / quota / non-browser test environment */
    }
  }

  async openExternal(url: string): Promise<void> {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async fetchImage(url: string) {
    try {
      const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (!blob.type.startsWith('image/')) return null;
      return { dataUrl: await blobToDataUrl(blob), mime: blob.type };
    } catch {
      return null; // typical: CORS blocked in browser mode → caller falls back to an external image
    }
  }

  async readImageFile(_path: string) {
    return null; // Browsers cannot read arbitrary file:// paths; use the file picker instead.
  }

  async exportDataUrl(dataUrl: string, suggestedName: string) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = suggestedName;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------------------
// Electron platform
// ---------------------------------------------------------------------------
export class ElectronPlatform implements Platform {
  readonly kind = 'electron' as const;
  readonly handlesCloseGuard = true;
  setDirty(dirty: boolean) {
    this.bridge.setDirty?.(dirty);
  }
  saveDone(ok: boolean) {
    this.bridge.saveDone?.(ok);
  }
  closeDecision(decision: 'save' | 'discard' | 'cancel') {
    this.bridge.closeDecision?.(decision);
  }
  constructor(private bridge: DesktopBridge) {}

  save(location: string, json: string) {
    return this.bridge.saveFile(location, json);
  }
  async saveAs(json: string, suggestedName: string): Promise<SaveResult> {
    const r = await this.bridge.saveFileAs(json, suggestedName.endsWith(FILE_EXTENSION) ? suggestedName : suggestedName + FILE_EXTENSION);
    return r.path ? { location: r.path, cancelled: false } : { location: '', cancelled: true };
  }
  async open(): Promise<OpenResult> {
    const r = await this.bridge.openFile();
    return r ? { json: r.contents, location: r.path, cancelled: false } : { json: '', location: '', cancelled: true };
  }
  async readLocation(location: string): Promise<string | null> {
    if (!this.bridge.readFile) return null;
    return this.bridge.readFile(location);
  }
  writeAutosave(project: Project) {
    return this.bridge.writeAutosave(JSON.stringify(project));
  }
  async readAutosave(): Promise<Project | null> {
    const s = await this.bridge.readAutosave();
    if (!s) return null;
    try {
      return JSON.parse(s) as Project;
    } catch {
      return null;
    }
  }
  clearAutosave() {
    return this.bridge.clearAutosave();
  }
  async getPref<T>(key: string, fallback: T): Promise<T> {
    const v = await this.bridge.getPref(key);
    return v === undefined || v === null ? fallback : (v as T);
  }
  setPref<T>(key: string, value: T) {
    return this.bridge.setPref(key, value);
  }
  openExternal(url: string) {
    return this.bridge.openExternal(url);
  }
  fetchImage(url: string) {
    return this.bridge.fetchImage(url);
  }
  readImageFile(path: string) {
    return this.bridge.readImageFile(path);
  }
  exportDataUrl(dataUrl: string, suggestedName: string) {
    return this.bridge.exportDataUrl(dataUrl, suggestedName);
  }
}

export function detectPlatform(): Platform {
  if (typeof window !== 'undefined' && window.icDesktop) return new ElectronPlatform(window.icDesktop);
  return new BrowserPlatform();
}
