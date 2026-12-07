import type { Box } from '../model/geometry';

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const MIN_SIZE = 16;

/** Resize a box freely, or keep its ratio for corner handles when requested. */
export function resizeBox(orig: Box, handle: ResizeHandle, dx: number, dy: number, keepRatio: boolean): Box {
  let { x, y, w, h } = orig;
  if (handle.includes('e')) w = Math.max(MIN_SIZE, orig.w + dx);
  if (handle.includes('s')) h = Math.max(MIN_SIZE, orig.h + dy);
  if (handle.includes('w')) {
    w = Math.max(MIN_SIZE, orig.w - dx);
    x = orig.x + orig.w - w;
  }
  if (handle.includes('n')) {
    h = Math.max(MIN_SIZE, orig.h - dy);
    y = orig.y + orig.h - h;
  }
  if (keepRatio && handle.length === 2) {
    const ratio = orig.w / orig.h;
    if (w / h > ratio) w = h * ratio;
    else h = w / ratio;
    if (handle.includes('w')) x = orig.x + orig.w - w;
    if (handle.includes('n')) y = orig.y + orig.h - h;
  }
  return { x, y, w, h };
}

/**
 * Image resizing preserves the source box ratio on all eight handles unless Shift is held.
 * Side handles scale around the media centre on the inactive axis; corner handles stay anchored
 * to the opposite corner. The function works only on the media rectangle, never the note below it.
 */
export function resizeImageBox(orig: Box, handle: ResizeHandle, dx: number, dy: number, keepRatio: boolean): Box {
  if (!keepRatio) return resizeBox(orig, handle, dx, dy, false);

  const raw = resizeBox(orig, handle, dx, dy, false);
  const widthScale = raw.w / Math.max(1, orig.w);
  const heightScale = raw.h / Math.max(1, orig.h);
  let scale: number;
  if (handle === 'e' || handle === 'w') {
    scale = widthScale;
  } else if (handle === 'n' || handle === 's') {
    scale = heightScale;
  } else {
    scale = Math.abs(widthScale - 1) >= Math.abs(heightScale - 1) ? widthScale : heightScale;
  }
  scale = Math.max(MIN_SIZE / orig.w, MIN_SIZE / orig.h, scale);

  const w = orig.w * scale;
  const h = orig.h * scale;
  let x: number;
  let y: number;

  if (handle.includes('w')) x = orig.x + orig.w - w;
  else if (handle.includes('e')) x = orig.x;
  else x = orig.x + (orig.w - w) / 2;

  if (handle.includes('n')) y = orig.y + orig.h - h;
  else if (handle.includes('s')) y = orig.y;
  else y = orig.y + (orig.h - h) / 2;

  return { x, y, w, h };
}
