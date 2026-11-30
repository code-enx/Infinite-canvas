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
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|svg|bmp|avif)(\?.*)?$/i;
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
  const mime = blob.type || 'image/png';
  let dataUrl = await blobToDataUrl(blob);
  const scaled = await maybeDownscale(dataUrl, mime, blob.size, notes);
  dataUrl = scaled.dataUrl;
  const id = await sha256Prefix(dataUrl);
  const asset: Asset = { id, mime: scaled.mime, data: dataUrl, name, bytes: dataUrl.length };
  useStore.getState().addAsset(asset);
  const { w, h } = await loadImageSize(dataUrl);
  return createImage(at.x, at.y, { assetId: id, naturalW: w, naturalH: h });
}

/** Image from a URL: try to download and embed; otherwise keep it as an external reference. */
export async function imageFromUrl(url: string, at: Point, notes: string[]): Promise<BoardObject> {
  const fetched = await useStore.getState().platform.fetchImage(url);
  if (fetched) {
    const blob = await (await fetch(fetched.dataUrl)).blob();
    return imageFromBlob(blob, at, url.split('/').pop()?.split('?')[0] || 'image', notes);
  }
  notes.push('Image could not be downloaded (offline or blocked by the site) — linked instead; it shows while online.');
  let size = { w: 400, h: 300 };
  try {
    size = await loadImageSize(url);
  } catch {
    /* keep default */
  }
  return createImage(at.x, at.y, { src: url, naturalW: size.w, naturalH: size.h });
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

/**
 * Main entry point for drop and paste. Objects are laid out in a row starting at `at`.
 */
export async function importDataTransfer(dt: DataTransfer, at: Point): Promise<ImportResult> {
  const notes: string[] = [];
  const objects: BoardObject[] = [];
  let cursor = { ...at };
  const place = (o: BoardObject) => {
    objects.push(o);
    cursor = { x: cursor.x + o.w + 24, y: cursor.y };
  };

  // 1. Real files (file manager, or Chromium handing us the image behind a web drag/paste).
  const files = Array.from(dt.files ?? []);
  for (const f of files) {
    if (IMAGE_MIME.test(f.type) || (!f.type && IMAGE_EXT.test(f.name))) {
      place(await imageFromBlob(f, cursor, f.name, notes));
    } else if (f.name.endsWith('.json')) {
      return { objects: [], projectJson: await f.text(), notes };
    } else if (f.type.startsWith('text/') || /\.(txt|md)$/i.test(f.name)) {
      place(textFromString(await f.text(), cursor));
    } else {
      notes.push(`"${f.name}" (${f.type || 'unknown type'}) is not supported yet — audio and documents arrive in Milestone 5.`);
    }
  }
  if (objects.length) return { objects, notes };

  // 2. Web drags: text/html usually carries the <img> or <a>; text/uri-list the URL.
  const html = dt.getData('text/html');
  const uris = dt.getData('text/uri-list').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  const text = dt.getData('text/plain');
  const frag = html ? parseHtmlFragment(html) : {};
  const pageUrl = uris[0] || (isProbablyUrl(text) ? text.trim() : undefined);

  if (frag.img) {
    const src = frag.img.startsWith('data:') ? frag.img : absolutize(frag.img, pageUrl);
    if (src.startsWith('data:')) {
      const blob = await (await fetch(src)).blob();
      place(await imageFromBlob(blob, cursor, 'pasted-image', notes));
    } else place(await imageFromUrl(src, cursor, notes));
    return { objects, notes };
  }

  const url = uris[0] || (isProbablyUrl(text) ? text.trim() : null);
  if (url) {
    if (IMAGE_EXT.test(url)) place(await imageFromUrl(url, cursor, notes));
    else place(linkFromUrl(url, cursor, frag.text && frag.text !== url ? frag.text : ''));
    return { objects, notes };
  }

  if (text && text.trim()) place(textFromString(text, cursor));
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
