/**
 * Theme-aware text colour.
 *
 * Objects store the colour the user picked (e.g. white text written on the dark theme). When the
 * theme — and therefore the canvas background — changes, that stored colour can become unreadable
 * (white on white). Instead of rewriting the user's data we adapt it *at render time*: if the
 * contrast between the text and the surface it sits on is too low, the lightness of the colour is
 * inverted while hue and saturation are kept (white ↔ near-black, dark red ↔ light red, …).
 *
 * Only text is adapted; shapes, strokes and box fills are drawn exactly as stored.
 */

export const CANVAS_BG: Record<'light' | 'dark', string> = { light: '#ffffff', dark: '#1b1e25' };

type RGB = [number, number, number];

export function parseColor(c: unknown): RGB | null {
  if (typeof c !== 'string') return null;
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const h = m[1];
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
  if (m) return [parseInt(m[1].slice(0, 2), 16), parseInt(m[1].slice(2, 4), 16), parseInt(m[1].slice(4, 6), 16)];
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(s);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  if (s === 'white') return [255, 255, 255];
  if (s === 'black') return [0, 0, 0];
  return null;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance, 0 (black) … 1 (white). */
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG contrast ratio, 1 … 21. */
export function contrastRatio(a: unknown, b: unknown): number {
  const ca = parseColor(a);
  const cb = parseColor(b);
  if (!ca || !cb) return 21; // unknown colour → leave it alone
  const la = luminance(ca);
  const lb = luminance(cb);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Same hue/saturation, lightness mirrored (white → black, #1f2430 → light grey-blue). */
export function invertLightness(c: string): string {
  const rgb = parseColor(c);
  if (!rgb) return c;
  const [h, s, l] = rgbToHsl(rgb);
  return hslToHex(h, s, 1 - l);
}

/** Below this ratio text is considered unreadable on its background (WCAG AA is 4.5). */
export const MIN_TEXT_CONTRAST = 2.5;

/**
 * Colour to *draw* the text with. Returns the stored colour unchanged when it is readable on
 * `background`; otherwise the lightness-inverted colour (and, if even that is poor, plain
 * black/white). Pure function — safe to call during render.
 */
export function readableTextColor(stored: string | undefined, background: string): string {
  if (!stored) return 'var(--text)'; // legacy/partial objects: follow the theme
  if (contrastRatio(stored, background) >= MIN_TEXT_CONTRAST) return stored;
  const flipped = invertLightness(stored);
  if (contrastRatio(flipped, background) >= MIN_TEXT_CONTRAST) return flipped;
  const bg = parseColor(background);
  return bg && luminance(bg) > 0.5 ? '#1f2430' : '#f3f4f6';
}
