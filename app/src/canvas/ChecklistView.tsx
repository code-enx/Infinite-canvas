import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChecklistItem, ChecklistObject } from '../model/types';
import { createChecklistItem } from '../model/document';
import { useStore } from '../store/useStore';
import { fontStack, useCanvasBackground } from './ObjectView';
import { readableTextColor } from './contrast';
import { Icon } from '../components/Icon';

/**
 * Checkbox list. The checkbox and its text are rows of ONE object, so dragging any part of it
 * moves everything together. Clicking a checkbox toggles it in any mode; double-click (or Enter)
 * edits the text in place. Height follows the content automatically.
 */
export function ChecklistView({ o, editing }: { o: ChecklistObject; editing: boolean }) {
  const updateObjects = useStore((s) => s.updateObjects);
  const commit = useStore((s) => s.commit);
  const setEditing = useStore((s) => s.setEditing);
  const contentRef = useRef<HTMLDivElement>(null);
  const [focusIdx, setFocusIdx] = useState<number | 'title' | null>(null);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const done = o.items.filter((i) => i.done).length;
  const canvasBg = useCanvasBackground();
  const inkColor = readableTextColor(o.textColor, o.frame === 'box' ? o.color : canvasBg);
  const textStyle: React.CSSProperties = { fontSize: o.fontSize, fontFamily: fontStack(o.fontFamily), color: inkColor };

  // ---- auto height: the object is exactly as tall as its content.
  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const needed = Math.ceil(el.scrollHeight) + (o.frame === 'box' ? 2 : 0);
    if (Math.abs(needed - o.h) > 1) updateObjects({ [o.id]: { h: needed } });
  }, [o.items, o.title, o.w, o.fontSize, o.frame, o.showProgress, o.h, o.id, editing, updateObjects]);

  // ---- focus management while editing
  useEffect(() => {
    if (!editing) {
      setFocusIdx(null);
      return;
    }
    if (focusIdx === null) setFocusIdx(o.items.length - 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  useEffect(() => {
    if (!editing || focusIdx === null || focusIdx === 'title') return;
    const el = inputRefs.current[focusIdx];
    if (el && document.activeElement !== el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, [focusIdx, editing, o.items.length]);

  const setItems = (items: ChecklistItem[]) => updateObjects({ [o.id]: { items } });

  const toggle = (idx: number) => {
    if (o.locked) return;
    commit();
    setItems(o.items.map((it, i) => (i === idx ? { ...it, done: !it.done } : it)));
  };

  const onItemKey = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    e.stopPropagation();
    const it = o.items[idx];
    if (e.key === 'Enter') {
      e.preventDefault();
      const items = [...o.items];
      items.splice(idx + 1, 0, createChecklistItem('', it.indent));
      setItems(items);
      setFocusIdx(idx + 1);
    } else if (e.key === 'Backspace' && it.text === '') {
      e.preventDefault();
      if (o.items.length === 1) return;
      setItems(o.items.filter((_, i) => i !== idx));
      setFocusIdx(Math.max(0, idx - 1));
    } else if (e.key === 'ArrowUp' && idx > 0) {
      e.preventDefault();
      setFocusIdx(idx - 1);
    } else if (e.key === 'ArrowDown' && idx < o.items.length - 1) {
      e.preventDefault();
      setFocusIdx(idx + 1);
    } else if (e.key === 'Tab') {
      e.preventDefault();
      setItems(o.items.map((x, i) => (i === idx ? { ...x, indent: e.shiftKey ? 0 : 1 } : x)));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditing(null);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      toggle(idx);
    }
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      className={`checklist checklist-${o.frame}${editing ? ' is-editing' : ''}`}
      style={{ background: o.frame === 'box' ? o.color : 'transparent', ...textStyle }}
      onBlur={(e) => {
        // Leave edit mode when focus moves outside the whole list.
        if (editing && !e.currentTarget.contains(e.relatedTarget as Node | null)) setEditing(null);
      }}
    >
      <div ref={contentRef} className="checklist-content">
        {(o.title || editing || o.showProgress) && (
          <div className="checklist-head">
            {editing ? (
              <input
                className="checklist-title-input"
                placeholder="Title (optional)"
                value={o.title}
                style={{ fontFamily: textStyle.fontFamily, color: inkColor }}
                onChange={(e) => updateObjects({ [o.id]: { title: e.target.value } })}
                onFocus={() => setFocusIdx('title')}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Enter' || e.key === 'ArrowDown') {
                    e.preventDefault();
                    setFocusIdx(0);
                  }
                  if (e.key === 'Escape') setEditing(null);
                }}
                onPointerDown={stop}
              />
            ) : (
              o.title && <div className="checklist-title">{o.title}</div>
            )}
            {o.showProgress && o.items.length > 0 && (
              <div className="checklist-progress" title={`${done} of ${o.items.length} done`}>
                <span className="checklist-progress-text">{done}/{o.items.length}</span>
                <span className="checklist-progress-bar"><span style={{ width: `${(done / o.items.length) * 100}%` }} /></span>
              </div>
            )}
          </div>
        )}

        {o.items.map((it, idx) => (
          <div key={it.id} className={`check-row${it.done ? ' done' : ''}`} style={{ paddingLeft: it.indent * 22 }}>
            <button
              type="button"
              className={`checkbox${it.done ? ' checked' : ''}`}
              role="checkbox"
              aria-checked={it.done}
              aria-label={it.text || 'checkbox'}
              style={{ width: o.fontSize + 3, height: o.fontSize + 3 }}
              onPointerDown={stop}
              onDoubleClick={stop}
              onClick={(e) => {
                e.stopPropagation();
                toggle(idx);
              }}
            >
              {it.done && <Icon name="check" size={o.fontSize - 1} />}
            </button>
            {editing ? (
              <input
                ref={(el) => (inputRefs.current[idx] = el)}
                className="check-input"
                value={it.text}
                placeholder={idx === 0 && o.items.length === 1 ? 'Task… (Enter adds another, Tab indents)' : 'Task…'}
                style={textStyle}
                onChange={(e) => setItems(o.items.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)))}
                onFocus={() => setFocusIdx(idx)}
                onKeyDown={(e) => onItemKey(e, idx)}
                onPointerDown={stop}
              />
            ) : (
              <span className="check-text">{it.text || <span className="note-placeholder">Double-click to edit</span>}</span>
            )}
            {editing && o.items.length > 1 && (
              <button
                type="button"
                className="icon-btn check-remove"
                title="Remove item"
                tabIndex={-1}
                onPointerDown={stop}
                onClick={(e) => {
                  e.stopPropagation();
                  commit();
                  setItems(o.items.filter((_, i) => i !== idx));
                  setFocusIdx(Math.max(0, idx - 1));
                }}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
