/**
 * Turn external content (dropped files, website drags, clipboard) into board objects.
 *
 * Supported sources:
 *  - image files (png/jpg/webp/gif/svg/bmp/avif) from the file manager or a browser
 *  - an <img> dragged from a web page (Chromium gives us the file, or text/html + text/uri-list)
 *  - a URL dragged from the address bar / a link → link card (or image if the URL is an image)
 *  - plain text → text object
 *  - *.icanvas.json → the caller is offered to open it as a project
 */
import { blobToDataUrl } from '../platform';
import { useStore } from '../store/useStore';
import { createImage, createLink, createNote, isProbablyUrl, normalizeUrl } from '../model/document';
import type { Asset, BoardObject } from '../model/types';
import type { Point } from '../model/geometry';

const IMAGE_MIME = /^image\/(png|jpe?g|webp|gif|svg\+xml|bmp|avif)$/i;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|bmp|avif)(?:[?#].*)?$/i;
const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif',
};
/** Bytes above which we re-encode large raster images to keep project files manageable. */
const MAX_EMBED_BYTES = 8 * 1024 * 1024;
const MAX_EDGE = 4096;

export interface ImportResult {
  objects: BoardObject[];
  projectJson?: string;
  notes: string[];
}

async function sha256Prefix(data: string): Promise<string> {
  try {
    const buf = new TextEncoder().encode(data);
    const hash = await crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(hash).slice(0, 12))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    // Non-secure context (plain http on LAN): fall back to a cheap but adequate hash.
    let h = 0;
    for (let i = 0; i < data.length; i++) h = (h * 31 + data.charCodeAt(i)) | 0;
    return 'h' + (h >>> 0).toString(16) + data.length.toString(16);
  }
}

function loadImageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth || 300, h: img.naturalHeight || 200 });
    img.onerror = () => reject(new Error('Not a decodable image'));
    img.src = src;
  });
}

/** Downscale huge rasters (never SVG) so a single photo cannot make the project unusable. */
async function maybeDownscale(dataUrl: string, mime: string, bytes: number, notes: string[]): Promise<{ dataUrl: string; mime: string }> {
  if (bytes <= MAX_EMBED_BYTES || mime === 'image/svg+xml' || mime === 'image/gif') return { dataUrl, mime };
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * scale);
  c.height = Math.round(img.naturalHeight * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  const out = mime === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
  notes.push(`Large image was downscaled to ${c.width}×${c.height} to keep the project file small.`);
  return { dataUrl: out, mime: mime === 'image/png' ? 'image/png' : 'image/jpeg' };
}

/** Embed a blob as an asset and return an image object placed at `at`. */
export async function imageFromBlob(blob: Blob, at: Point, name: string, notes: string[] = []): Promise<BoardObject> {
  const ext = name.match(/\.([^.\\/]+)$/)?.[1]?.toLowerCase() ?? '';
  const mime = blob.type && blob.type !== 'application/octet-stream' ? blob.type : MIME_BY_EXT[ext] ?? 'image/png';
  if (!mime.startsWith('image/')) throw new Error(`Unsupported image type: ${mime}`);
  const typedBlob = blob.type.toLowerCase() === mime.toLowerCase() ? blob : new Blob([blob], { type: mime });
  let dataUrl = await blobToDataUrl(typedBlob);
  const scaled = await maybeDownscale(dataUrl, mime, typedBlob.size, notes);
  dataUrl = scaled.dataUrl;
  const id = await sha256Prefix(dataUrl);
  const asset: Asset = { id, mime: scaled.mime, data: dataUrl, name: name || 'image', bytes: dataUrl.length };
  useStore.getState().addAsset(asset);
  const { w, h } = await loadImageSize(dataUrl);
  return createImage(at.x, at.y, { assetId: id, naturalW: w, naturalH: h });
}

async function imageFromFetched(fetched: { dataUrl: string; mime: string }, url: string, at: Point, notes: string[]): Promise<BoardObject> {
  const blob = await (await fetch(fetched.dataUrl)).blob();
  const name = url.split('/').pop()?.split(/[?#]/)[0] || 'image';
  return imageFromBlob(blob, at, name, notes);
}

/** Image from a URL: try to download and embed; otherwise keep it as an external reference. */
export async function imageFromUrl(url: string, at: Point, notes: string[]): Promise<BoardObject> {
  const fetched = await useStore.getState().platform.fetchImage(url);
  if (fetched) return imageFromFetched(fetched, url, at, notes);
  notes.push('Image could not be downloaded (offline or blocked by the site) — linked instead; it shows while online.');
  let size = { w: 400, h: 300 };
  try {
    size = await loadImageSize(url);
  } catch {
    /* keep default */
  }
  return createImage(at.x, at.y, { src: url, naturalW: size.w, naturalH: size.h });
}

/** Probe an ambiguous URL and return an image only when the server identifies it as one. */
async function imageFromUnknownUrl(url: string, at: Point, notes: string[]): Promise<BoardObject | null> {
  try {
    const fetched = await useStore.getState().platform.fetchImage(url);
    if (fetched && fetched.mime.toLowerCase().startsWith('image/')) return await imageFromFetched(fetched, url, at, notes);
  } catch {
    // A URL may be a normal webpage, blocked by CORS, or temporarily unavailable; try the browser image loader below.
  }
  // <img> can display many cross-origin image URLs even when fetch() is blocked by CORS.
  try {
    const size = await loadImageSize(url);
    return createImage(at.x, at.y, { src: url, naturalW: size.w, naturalH: size.h });
  } catch {
    return null;
  }
}

export function linkFromUrl(url: string, at: Point, title = ''): BoardObject {
  const href = normalizeUrl(url) ?? url;
  return createLink(at.x, at.y, { url: href, title: title.trim() });
}

export function textFromString(text: string, at: Point): BoardObject {
  const lines = text.split('\n').length;
  return createNote(at.x, at.y, { kind: 'text', text, w: Math.min(600, Math.max(200, text.length * 8)), h: Math.max(40, lines * 24 + 20) });
}

/** Pull <img src> / <a href> out of a text/html drag payload. */
export function parseHtmlFragment(html: string): { img?: string; href?: string; text?: string } {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const img = doc.querySelector('img')?.getAttribute('src') ?? undefined;
  const a = doc.querySelector('a[href]');
  return { img: img || undefined, href: a?.getAttribute('href') ?? undefined, text: a?.textContent?.trim() || doc.body.textContent?.trim() || undefined };
}

/** Absolute-ise a possibly relative src against the page it was dragged from (if known). */
function absolutize(src: string, base?: string): string {
  try {
    return new URL(src, base).href;
  } catch {
    return src;
  }
}

/** Read one string payload across browsers that expose drag data through different interfaces. */
async function transferString(dt: DataTransfer, type: string): Promise<string> {
  try {
    const direct = dt.getData(type);
    if (direct) return direct;
  } catch { /* some native drops expose only DataTransferItem.getAsString */ }
  const item = Array.from(dt.items ?? []).find((i) => i.kind === 'string' && i.type.toLowerCase() === type.toLowerCase());
  if (!item) return '';
  return new Promise((resolve) => {
    try { item.getAsString((value) => resolve(value || '')); }
    catch { resolve(''); }
  });
}

function filesFromTransfer(dt: DataTransfer): File[] {
  try {
    const list = Array.from(dt.files ?? []);
    if (list.length) return list; // FileList already contains the same items; do not double-import them.
  } catch { /* native source may deny files access; try DataTransferItem below */ }
  const files: File[] = [];
  try {
    for (const item of Array.from(dt.items ?? [])) {
      if (item.kind === 'file') {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  } catch { /* keep any files already obtained from the item list */ }
  return files;
}

function filePathFromUri(uri: string): string | null {
  try {
    const parsed = new URL(uri);
    if (parsed.protocol !== 'file:') return null;
    let path = decodeURIComponent(parsed.pathname);
    if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
    if (parsed.hostname && parsed.hostname !== 'localhost') path = `//${parsed.hostname}${path}`;
    return path;
  } catch {
    return null;
  }
}

function imageNameFromUrl(url: string): string {
  try { return decodeURIComponent(new URL(url).pathname.split('/').pop() || 'image'); }
  catch { return url.split('/').pop()?.split(/[?#]/)[0] || 'image'; }
}

async function imageFromDesktopPath(path: string, at: Point): Promise<BoardObject | null> {
  const platform = useStore.getState().platform;
  if (platform.kind !== 'electron') return null;
  try {
    const file = await platform.readImageFile(path);
    if (!file) return null;
    const blob = await (await fetch(file.dataUrl)).blob();
    return await imageFromBlob(blob, at, file.name);
  } catch {
    return null;
  }
}

function parseDownloadUrl(value: string): { mime: string; name: string; url: string } | null {
  const first = value.indexOf(':');
  const second = value.indexOf(':', first + 1);
  if (first < 0 || second < 0) return null;
  return { mime: value.slice(0, first).trim(), name: value.slice(first + 1, second).trim(), url: value.slice(second + 1).trim() };
}

function uriList(value: string): string[] {
  return value.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
}

/**
 * Main entry point for drop and paste. Objects are laid out in a row starting at `at`.
 * Native desktop file drags can arrive as Files, file:// URIs, or string-only transfer items;
 * website images vary between a real File, HTML <img>, DownloadURL, and URI-list payloads.
 */
export async function importDataTransfer(dt: DataTransfer, at: Point): Promise<ImportResult> {
  const notes: string[] = [];
  const objects: BoardObject[] = [];
  // Start extracting string payloads before the first async file read. Chromium may clear
  // protected drag data as soon as the native drop event dispatch finishes.
  const transferData = Promise.all([
    transferString(dt, 'text/html'),
    transferString(dt, 'text/uri-list'),
    transferString(dt, 'text/plain'),
    transferString(dt, 'DownloadURL'),
    transferString(dt, 'application/x-moz-url'),
  ]);
  let cursor = { ...at };
  const place = (o: BoardObject) => {
    objects.push(o);
    cursor = { x: cursor.x + o.w + 24, y: cursor.y };
  };

  // 1. Read Files from both the FileList and item list. Some native drag sources populate only one.
  for (const file of filesFromTransfer(dt)) {
    const path = (file as File & { path?: string }).path ?? '';
    const name = file.name || path.split(/[\\/]/).pop() || 'image';
    const extName = path || name;
    const isImage = IMAGE_MIME.test(file.type) || IMAGE_EXT.test(extName);
    if (isImage) {
      if (file.size > 0) place(await imageFromBlob(file, cursor, name, notes));
      else if (path) {
        const imported = await imageFromDesktopPath(path, cursor);
        if (imported) place(imported);
        else notes.push(`Could not read the dropped image file “${name}”.`);
      } else notes.push(`The dropped image “${name}” was empty or unreadable.`);
    } else if (/\.icanvas\.json$/i.test(name) || /\.json$/i.test(name)) {
      return { objects: [], projectJson: await file.text(), notes };
    } else if (file.type.startsWith('text/') || /\.(txt|md)$/i.test(name)) {
      place(textFromString(await file.text(), cursor));
    } else if (file.size === 0 && !path && (!file.type || file.type === 'application/octet-stream')) {
      // Some browser sites expose a URL drag as a nameless, empty native File instead of URL payloads.
      // Ignore this placeholder and let HTML/URI-list/DownloadURL parsing identify the actual item.
    } else {
      notes.push(`“${name}” (${file.type || 'unknown type'}) is not a supported image or text file.`);
    }
  }
  if (objects.length) return { objects, notes };

  // 2. Collect the common browser/OS string payloads (including Firefox/Chromium variants).
  const [html, uriText, text, downloadText, mozText] = await transferData;
  const uris = uriList(uriText);
  const mozUrl = uriList(mozText)[0] || '';
  const download = parseDownloadUrl(downloadText);
  const fragments = html ? parseHtmlFragment(html) : {};
  const textUrl = isProbablyUrl(text) ? text.trim() : '';
  const pageUrl = uris.find((u) => /^https?:/i.test(u)) || textUrl || mozUrl;
  const localUris = [...uris, ...uriList(text), ...(mozUrl ? [mozUrl] : [])]
    .map((u) => ({ uri: u, path: filePathFromUri(u) }))
    .filter((entry): entry is { uri: string; path: string } => !!entry.path);

  // 3. Local file-manager URIs. Electron can read them through the narrow preload bridge.
  for (const local of localUris) {
    if (!IMAGE_EXT.test(local.path)) continue;
    const imported = await imageFromDesktopPath(local.path, cursor);
    if (imported) place(imported);
    else notes.push(`Could not read the dropped image file “${local.path.split(/[\\/]/).pop()}”.`);
  }
  if (objects.length) return { objects, notes };

  // Some file managers put an absolute path in plain text rather than text/uri-list.
  if (useStore.getState().platform.kind === 'electron' && /^\/?[^\s]+\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(text.trim())) {
    const imported = await imageFromDesktopPath(text.trim(), cursor);
    if (imported) return { objects: [imported], notes };
  }

  // 4. Web image drags. Prefer actual pixel data; retain an external URL only when download is blocked.
  if (fragments.img) {
    const src = fragments.img.startsWith('data:') || fragments.img.startsWith('blob:')
      ? fragments.img
      : absolutize(fragments.img, pageUrl);
    if (src.startsWith('data:') || src.startsWith('blob:')) {
      try {
        const blob = await (await fetch(src)).blob();
        place(await imageFromBlob(blob, cursor, imageNameFromUrl(src), notes));
      } catch {
        notes.push('The browser did not expose the dragged image data. Try dragging the image again or use Insert image…');
      }
    } else if (/^file:/i.test(src)) {
      const path = filePathFromUri(src);
      const imported = path ? await imageFromDesktopPath(path, cursor) : null;
      if (imported) place(imported);
      else notes.push('The dropped local image could not be read. Try dragging the file from the file manager again.');
    } else if (/^https?:/i.test(src)) {
      place(await imageFromUrl(src, cursor, notes));
    } else {
      notes.push('The dragged image URL was not accessible. Try dragging the image itself or use Insert image…');
    }
    return { objects, notes };
  }

  // 5. An image URL may have no file extension (CDNs often use query-only routes).
  const downloadIsImage = download?.mime.toLowerCase().startsWith('image/') ?? false;
  const url = (downloadIsImage ? download?.url : '') || uris.find((u) => /^https?:/i.test(u)) || (textUrl ? textUrl : '') || (mozUrl && /^https?:/i.test(mozUrl) ? mozUrl : '') || download?.url || '';
  if (url) {
    const imageMime = downloadIsImage && url === download?.url;
    const likelyImage = IMAGE_EXT.test(url) || imageMime;
    if (likelyImage) place(await imageFromUrl(url, cursor, notes));
    else if (!fragments.href && (uris.length > 0 || download || mozUrl)) {
      const image = await imageFromUnknownUrl(url, cursor, notes);
      if (image) place(image);
      else place(linkFromUrl(url, cursor, fragments.text && fragments.text !== url ? fragments.text : text && !textUrl ? text : ''));
    } else {
      place(linkFromUrl(url, cursor, fragments.text && fragments.text !== url ? fragments.text : text && !textUrl ? text : ''));
    }
    return { objects, notes };
  }

  if (text.trim()) place(textFromString(text, cursor));
  if (!objects.length && !notes.length) notes.push('No file, image, link, or text data was provided by this drag. Try Insert image… or drop the actual image file.');
  return { objects, notes };
}

/** Open the OS file picker for images (used by the toolbar Image button). */
export function pickImageFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/bmp,image/avif';
    input.onchange = () => resolve(Array.from(input.files ?? []));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}
