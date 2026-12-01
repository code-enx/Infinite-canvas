import { describe, expect, it } from 'vitest';
import { hasHighlight, splitHighlights, stripHighlights, toggleHighlight } from './highlight';

describe('splitHighlights', () => {
  it('finds marked runs', () => {
    expect(splitHighlights('a ==b== c')).toEqual([{ text: 'a ', hl: false }, { text: 'b', hl: true }, { text: ' c', hl: false }]);
  });
  it('ignores empty or unbalanced markers', () => {
    expect(splitHighlights('==== x')).toEqual([{ text: '==== x', hl: false }]);
    expect(splitHighlights('a ==b')).toEqual([{ text: 'a ==b', hl: false }]);
    expect(splitHighlights('a ==b\nc== d')).toEqual([{ text: 'a ==b\nc== d', hl: false }]);
  });
  it('round-trips strip', () => {
    expect(stripHighlights('==one== two ==three==')).toBe('one two three');
    expect(hasHighlight('==x==')).toBe(true);
    expect(hasHighlight('x')).toBe(false);
  });
});

describe('toggleHighlight', () => {
  it('wraps a selection and keeps it selected', () => {
    const r = toggleHighlight('hello big world', 6, 9);
    expect(r.text).toBe('hello ==big== world');
    expect(r.text.slice(r.start, r.end)).toBe('==big==');
  });
  it('uses the word under the caret when nothing is selected', () => {
    expect(toggleHighlight('hello big world', 7, 7).text).toBe('hello ==big== world');
  });
  it('unwraps when the selection is exactly the highlighted word', () => {
    const r = toggleHighlight('hello ==big== world', 8, 11);
    expect(r.text).toBe('hello big world');
    expect(r.text.slice(r.start, r.end)).toBe('big');
  });
  it('unwraps when the markers are part of the selection or the caret is inside', () => {
    expect(toggleHighlight('hello ==big== world', 6, 13).text).toBe('hello big world');
    expect(toggleHighlight('hello ==big== world', 9, 9).text).toBe('hello big world');
  });
  it('trims whitespace and highlights line by line', () => {
    expect(toggleHighlight('one two\nthree four', 4, 13).text).toBe('one ==two==\n==three== four');
    expect(toggleHighlight(' x ', 0, 3).text).toBe(' ==x== ');
  });
});
