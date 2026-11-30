import { describe, expect, it } from 'vitest';
import { contrastRatio, invertLightness, readableTextColor, CANVAS_BG } from './contrast';

describe('theme-aware text colour', () => {
  it('leaves readable colours exactly as stored', () => {
    expect(readableTextColor('#1f2430', CANVAS_BG.light)).toBe('#1f2430');
    expect(readableTextColor('#ffffff', CANVAS_BG.dark)).toBe('#ffffff');
    expect(readableTextColor('#dc2626', CANVAS_BG.light)).toBe('#dc2626'); // red stays red
    expect(readableTextColor('#2563eb', CANVAS_BG.dark)).toBe('#2563eb');
  });
  it('white text becomes dark on the light theme, dark text becomes light on the dark theme', () => {
    expect(readableTextColor('#ffffff', CANVAS_BG.light)).toBe('#000000');
    expect(readableTextColor('white', '#ffffff')).toBe('#000000');
    const onDark = readableTextColor('#1f2430', CANVAS_BG.dark);
    expect(onDark).not.toBe('#1f2430');
    expect(contrastRatio(onDark, CANVAS_BG.dark)).toBeGreaterThan(7);
  });
  it('keeps the hue when flipping (dark grey → light grey, not some other colour)', () => {
    expect(invertLightness('#ffffff')).toBe('#000000');
    expect(invertLightness('#000000')).toBe('#ffffff');
    expect(invertLightness('#1f2430')).toBe('#cfd4e0');
  });
  it('uses the box colour, not the canvas, for box notes', () => {
    // white text on a dark-blue box stays white regardless of theme
    expect(readableTextColor('#ffffff', '#1e3a8a')).toBe('#ffffff');
    // dark text on a white box stays dark even on the dark theme
    expect(readableTextColor('#1f2430', '#ffffff')).toBe('#1f2430');
  });
  it('falls back to black/white for mid-grey text on mid-grey canvas', () => {
    const c = readableTextColor('#808080', '#7f7f7f');
    expect(['#1f2430', '#f3f4f6']).toContain(c);
  });
  it('ignores colours it cannot parse', () => {
    expect(readableTextColor('var(--text)', '#ffffff')).toBe('var(--text)');
  });
});
