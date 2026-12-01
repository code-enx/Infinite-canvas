/**
 * Marker highlights inside plain note text. Syntax: ==like this== — the same convention Obsidian
 * and Markdown-extra use, so text copied out of the app still reads naturally. Notes stay plain
 * strings (searchable, diffable, no rich-text engine); only the display turns the markers into
 * coloured runs. Hidden while editing? No: the markers are visible in the editor on purpose so
 * they can be removed by hand as well as with the button.
 */

export const MARK = '==';

export interface Run {
  text: string;
  hl: boolean;
}

/** Split text into highlighted / plain runs. Unbalanced or empty markers are left as literal text. */
export function splitHighlights(text: string): Run[] {
  const out: Run[] = [];
  let i = 0;
  let plainStart = 0;
  while (i < text.length) {
    const open = text.indexOf(MARK, i);
    if (open < 0) break;
    const close = text.indexOf(MARK, open + MARK.length);
    if (close < 0) break;
    const inner = text.slice(open + MARK.length, close);
    if (inner.length === 0 || inner.includes('\n')) {
      // "====" or a marker spanning lines is not a highlight; keep scanning after the first marker.
      i = open + MARK.length;
      continue;
    }
    if (open > plainStart) out.push({ text: text.slice(plainStart, open), hl: false });
    out.push({ text: inner, hl: true });
    i = plainStart = close + MARK.length;
  }
  if (plainStart < text.length) out.push({ text: text.slice(plainStart), hl: false });
  if (out.length === 0) out.push({ text, hl: false });
  return out;
}

/** True when the text contains at least one highlighted run. */
export function hasHighlight(text: string): boolean {
  return splitHighlights(text).some((r) => r.hl);
}

/** Remove every marker pair. */
export function stripHighlights(text: string): string {
  return splitHighlights(text).map((r) => r.text).join('');
}

/**
 * Toggle the highlight on a selection of a textarea's value. With an empty selection the word under
 * the caret is used; with a selection that already is (or sits inside) a highlight, the highlight is
 * removed. Returns the new text and the selection to restore.
 */
export function toggleHighlight(text: string, selStart: number, selEnd: number): { text: string; start: number; end: number } {
  let s = Math.min(selStart, selEnd);
  let e = Math.max(selStart, selEnd);
  if (s === e) {
    // expand to the word under the caret
    while (s > 0 && !/\s/.test(text[s - 1])) s--;
    while (e < text.length && !/\s/.test(text[e])) e++;
    if (s === e) return { text, start: selStart, end: selEnd };
  }
  // Already wrapped exactly: ==sel== → sel
  if (text.slice(s - MARK.length, s) === MARK && text.slice(e, e + MARK.length) === MARK) {
    return { text: text.slice(0, s - MARK.length) + text.slice(s, e) + text.slice(e + MARK.length), start: s - MARK.length, end: e - MARK.length };
  }
  // Selection itself includes the markers: remove them
  const sel = text.slice(s, e);
  if (sel.startsWith(MARK) && sel.endsWith(MARK) && sel.length > MARK.length * 2) {
    const inner = sel.slice(MARK.length, -MARK.length);
    return { text: text.slice(0, s) + inner + text.slice(e), start: s, end: s + inner.length };
  }
  // Selection inside an existing highlight: unwrap that highlight
  const before = text.lastIndexOf(MARK, s - 1);
  const after = text.indexOf(MARK, e);
  if (before >= 0 && after >= 0) {
    const inner = text.slice(before + MARK.length, after);
    const closedBefore = (text.slice(0, before).match(/==/g) ?? []).length % 2 === 0; // `before` is an opening marker
    if (closedBefore && !inner.includes('\n') && inner.length > 0) {
      return { text: text.slice(0, before) + inner + text.slice(after + MARK.length), start: s - MARK.length, end: e - MARK.length };
    }
  }
  // Wrap. Trim whitespace at the edges of the selection so markers hug the words.
  let ws = s;
  let we = e;
  while (ws < we && /\s/.test(text[ws])) ws++;
  while (we > ws && /\s/.test(text[we - 1])) we--;
  if (ws === we) return { text, start: selStart, end: selEnd };
  // Multi-line selections: highlight each line separately so markers never span a newline.
  const chunk = text.slice(ws, we);
  const wrapped = chunk
    .split('\n')
    .map((line) => {
      const t = line.trim();
      if (!t) return line;
      const lead = line.slice(0, line.indexOf(t));
      const tail = line.slice(lead.length + t.length);
      return lead + MARK + stripHighlights(t) + MARK + tail;
    })
    .join('\n');
  return { text: text.slice(0, ws) + wrapped + text.slice(we), start: ws, end: ws + wrapped.length };
}
