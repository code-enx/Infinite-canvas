import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FONT_ALIASES, FONT_FAMILIES, HIGHLIGHT_COLORS, IMAGE_NOTE_GAP, IMAGE_NOTE_MIN_HEIGHT, type BoardObject, type ConnectorObject, type ImageObject, type LinkObject, type NoteObject, type ShapeObject, type StrokeObject } from '../model/types';
import { pointAlong } from '../model/routing';
import { splitHighlights, toggleHighlight } from '../model/highlight';
import { cachedStrokePath } from './strokes';
import { useStore } from '../store/useStore';
import { hostOf, imageContentBox, normalizeUrl } from '../model/document';
import { Icon } from '../components/Icon';
import { ChecklistView } from './ChecklistView';
import { CANVAS_BG, readableTextColor } from './contrast';

/** Effective canvas background: the user's override or the theme's canvas colour. */
export function useCanvasBackground(): string {
  const override = useStore((s) => s.project.settings.canvasColor);
  const theme = useStore((s) => s.theme);
  return override ?? CANVAS_BG[theme];
}

interface Props {
  object: BoardObject;
  selected: boolean;
  editing: boolean;
  zoom: number;
  /** Highlighted as the magnetic target while a connector is being dragged. */
  snapTarget?: boolean;
}

export function fontStack(name: string): string {
  return FONT_FAMILIES[name] ?? FONT_FAMILIES[FONT_ALIASES[name]] ?? name;
}

/**
 * One board object. Each object is a single absolutely-positioned element inside
 * the transformed world container, so z-order is simply DOM order. Memoised:
 * only re-renders when its own object, selection or editing state changes.
 */
export const ObjectView = memo(function ObjectView({ object, selected, editing, zoom, snapTarget }: Props) {
  const style: React.CSSProperties = {
    transform: `translate(${object.x}px, ${object.y}px) rotate(${object.rotation}rad)`,
    width: object.w,
    height: object.h,
  };
  const cls = `obj obj-${object.type}${selected ? ' is-selected' : ''}${object.locked ? ' is-locked' : ''}${editing ? ' is-editing' : ''}${snapTarget ? ' is-snap-target' : ''}`;
  return (
    <div className={cls} style={style} data-oid={object.id} data-locked={object.locked || undefined}>
      {object.type === 'note' && <NoteView o={object} editing={editing} zoom={zoom} />}
      {object.type === 'shape' && <ShapeView o={object} />}
      {object.type === 'stroke' && <StrokeView o={object} />}
      {object.type === 'image' && <ImageView o={object} editing={editing} />}
      {object.type === 'link' && <LinkView o={object} editing={editing} />}
      {object.type === 'checklist' && <ChecklistView o={object} editing={editing} />}
      {object.type === 'connector' && <ConnectorView o={object} selected={selected} zoom={zoom} />}
    </div>
  );
});

/** Text with ==marker== spans rendered as highlighted runs (newlines preserved by CSS pre-wrap). */
function renderHighlighted(text: string, color: string): React.ReactNode {
  const parts = splitHighlights(text);
  if (parts.length === 1 && !parts[0].hl) return text;
  return parts.map((p, i) => (p.hl ? <mark key={i} className="hl" style={{ background: color }}>{p.text}</mark> : <span key={i}>{p.text}</span>));
}

// ---------------------------------------------------------------------------
function NoteView({ o, editing, zoom }: { o: NoteObject; editing: boolean; zoom: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const updateObjects = useStore((s) => s.updateObjects);
  const setEditing = useStore((s) => s.setEditing);

  useEffect(() => {
    if (editing && ref.current) {
      ref.current.focus();
      const len = ref.current.value.length;
      ref.current.setSelectionRange(len, len);
    }
  }, [editing]);

  // Grow the object to fit its text while editing (never shrink below the user's chosen size).
  useLayoutEffect(() => {
    if (!editing || !ref.current) return;
    const pad = o.kind === 'box' ? 22 : 4;
    const needed = ref.current.scrollHeight + pad;
    if (needed > o.h) updateObjects({ [o.id]: { h: needed } });
  }, [o.text, o.h, o.id, o.kind, editing, updateObjects]);

  // Theme-aware: draw with a readable colour, but never change the stored one (see contrast.ts).
  const canvasBg = useCanvasBackground();
  const inkColor = readableTextColor(o.textColor, o.kind === 'box' ? o.color : canvasBg);
  const textStyle: React.CSSProperties = { fontSize: o.fontSize, fontFamily: fontStack(o.fontFamily), color: inkColor };
  return (
    <div className={`note note-${o.kind}`} style={{ background: o.kind === 'box' ? o.color : 'transparent', ...textStyle }}>
      {editing ? (
        <textarea
          ref={ref}
          className="note-editor"
          value={o.text}
          placeholder="Type here…"
          spellCheck
          style={textStyle}
          onChange={(e) => updateObjects({ [o.id]: { text: e.target.value } })}
          onBlur={() => setEditing(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(null);
            }
            if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'h') {
              e.preventDefault();
              const r = toggleHighlight(e.currentTarget.value, e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
              useStore.getState().commit();
              updateObjects({ [o.id]: { text: r.text } });
              const ta = e.currentTarget;
              requestAnimationFrame(() => ta.setSelectionRange(r.start, r.end));
            }
            e.stopPropagation();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => {
            const el = e.currentTarget;
            if (el.scrollHeight > el.clientHeight && zoom >= 0.5) e.stopPropagation();
          }}
        />
      ) : (
        <div className="note-text">{o.text ? renderHighlighted(o.text, o.highlightColor ?? HIGHLIGHT_COLORS[0]) : <span className="note-placeholder">Double-click to write</span>}</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
function ShapeView({ o }: { o: ShapeObject }) {
  const sw = o.strokeWidth;
  return (
    <svg className="shape" width={o.w} height={o.h} viewBox={`0 0 ${o.w} ${o.h}`} style={{ overflow: 'visible' }}>
      {o.kind === 'rect' ? (
        <rect x={sw / 2} y={sw / 2} width={Math.max(0, o.w - sw)} height={Math.max(0, o.h - sw)} rx={4} fill={o.fill} stroke={o.stroke} strokeWidth={sw} />
      ) : (
        <ellipse cx={o.w / 2} cy={o.h / 2} rx={Math.max(0, o.w / 2 - sw / 2)} ry={Math.max(0, o.h / 2 - sw / 2)} fill={o.fill} stroke={o.stroke} strokeWidth={sw} />
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
/** Arrowhead as a filled triangle at the end of the last segment (independent of zoom). */
function arrowHead(points: [number, number][], atStart: boolean, size: number): string {
  const n = points.length;
  if (n < 2) return '';
  const tip = atStart ? points[0] : points[n - 1];
  const prev = atStart ? points[1] : points[n - 2];
  const dx = tip[0] - prev[0];
  const dy = tip[1] - prev[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const bx = tip[0] - ux * size;
  const by = tip[1] - uy * size;
  const wx = -uy * size * 0.45;
  const wy = ux * size * 0.45;
  return `M${tip[0]},${tip[1]} L${bx + wx},${by + wy} L${bx - wx},${by - wy} Z`;
}

/**
 * Connector: an SVG that covers the connector's bounds (pointer events only on the stroke
 * itself, so the big transparent box never steals clicks from objects underneath).
 * Endpoint handles use data-handle="from|to" so the canvas can re-attach them by dragging.
 */
function ConnectorView({ o, selected, zoom }: { o: ConnectorObject; selected: boolean; zoom: number }) {
  const pts = o.points;
  if (pts.length < 2) return null;
  const head = Math.max(8, o.strokeWidth * 4);
  // Pull the visible line back under the arrowheads so the tip is crisp.
  const shrink = (p: [number, number], q: [number, number], by: number): [number, number] => {
    const dx = q[0] - p[0];
    const dy = q[1] - p[1];
    const len = Math.hypot(dx, dy) || 1;
    return [p[0] + (dx / len) * Math.min(by, len), p[1] + (dy / len) * Math.min(by, len)];
  };
  const linePts = pts.map((p) => [...p] as [number, number]);
  if (o.arrowEnd) linePts[linePts.length - 1] = shrink(pts[pts.length - 1], pts[pts.length - 2], head * 0.6);
  if (o.arrowStart) linePts[0] = shrink(pts[0], pts[1], head * 0.6);
  const d = linePts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  const mid = pointAlong(pts, 0.5);
  const hs = 7 / zoom; // handle radius, constant on screen
  return (
    <svg className="connector" width={o.w} height={o.h} viewBox={`${o.x} ${o.y} ${o.w} ${o.h}`} style={{ overflow: 'visible' }}>
      {/* fat invisible hit area so the thin line is easy to click / right-click / erase */}
      <path className="connector-hit" d={d} fill="none" stroke="transparent" strokeWidth={Math.max(14 / zoom, o.strokeWidth + 8)} strokeLinejoin="round" strokeLinecap="round" />
      {selected && <path d={d} fill="none" stroke="var(--accent)" strokeOpacity={0.25} strokeWidth={o.strokeWidth + 6 / zoom} strokeLinejoin="round" strokeLinecap="round" />}
      <path d={d} fill="none" stroke={o.stroke} strokeWidth={o.strokeWidth} strokeLinejoin="round" strokeLinecap="round" />
      {o.arrowEnd && <path d={arrowHead(pts, false, head)} fill={o.stroke} />}
      {o.arrowStart && <path d={arrowHead(pts, true, head)} fill={o.stroke} />}
      {o.label && (
        <g className="connector-label" transform={`translate(${mid.x}, ${mid.y})`}>
          <rect x={-o.label.length * 3.6 - 6} y={-10} width={o.label.length * 7.2 + 12} height={20} rx={5} />
          <text textAnchor="middle" dominantBaseline="central" fill={o.stroke}>{o.label}</text>
        </g>
      )}
      {selected && (
        <>
          <circle className={`connector-handle${o.from.objectId ? ' is-attached' : ''}`} data-handle="from" cx={pts[0][0]} cy={pts[0][1]} r={hs} strokeWidth={2 / zoom} />
          <circle className={`connector-handle${o.to.objectId ? ' is-attached' : ''}`} data-handle="to" cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={hs} strokeWidth={2 / zoom} />
        </>
      )}
    </svg>
  );
}

// ---------------------------------------------------------------------------
function StrokeView({ o }: { o: StrokeObject }) {
  const streamline = useStore((s) => s.pen.streamline);
  const d = cachedStrokePath(o, streamline);
  return (
    <svg className="stroke" width={o.w} height={o.h} viewBox={`${o.x} ${o.y} ${o.w} ${o.h}`} style={{ overflow: 'visible' }}>
      <path d={d} fill={o.color} fillOpacity={o.opacity} />
    </svg>
  );
}

// ---------------------------------------------------------------------------
function ImageView({ o, editing }: { o: ImageObject; editing: boolean }) {
  const asset = useStore((s) => (o.assetId ? s.project.assets[o.assetId] : undefined));
  const updateObjects = useStore((s) => s.updateObjects);
  const setEditing = useStore((s) => s.setEditing);
  const noteEditorRef = useRef<HTMLTextAreaElement>(null);
  const noteBodyRef = useRef<HTMLElement>(null);
  const [failed, setFailed] = useState(false);
  const src = asset?.data ?? o.src ?? '';
  const missing = !src || failed;
  const media = imageContentBox(o);

  useEffect(() => setFailed(false), [src]);

  useEffect(() => {
    if (!editing || !o.noteEnabled || !noteEditorRef.current) return;
    const el = noteEditorRef.current;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing, o.noteEnabled]);

  // Measure the note at its current width. This keeps the object bounds in sync with text wrapping
  // after edits, image resizing, and project loads (and lets the body shrink again when text does).
  useLayoutEffect(() => {
    if (!o.noteEnabled) return;
    const body = noteBodyRef.current;
    if (!body) return;
    const editor = noteEditorRef.current;
    if (editor) {
      editor.style.height = 'auto';
      editor.style.height = `${Math.max(IMAGE_NOTE_MIN_HEIGHT - 10, editor.scrollHeight)}px`;
    }
    const bodyH = Math.max(IMAGE_NOTE_MIN_HEIGHT, body.getBoundingClientRect().height);
    const requiredH = Math.ceil(o.mediaH + IMAGE_NOTE_GAP + bodyH);
    if (Math.abs(requiredH - o.h) > 1) updateObjects({ [o.id]: { h: requiredH } });
  }, [editing, o.id, o.h, o.mediaH, o.noteEnabled, o.noteText, o.w, updateObjects]);

  const imageContent = missing ? (
    <div className="image-missing">
      <Icon name="broken" size={28} />
      <small>{o.assetId ? 'Image data missing from project' : 'Image unavailable (offline or removed)'}</small>
      {o.src && <small className="muted">{hostOf(o.src)}</small>}
    </div>
  ) : (
    <img src={src} alt={o.caption || o.noteText} draggable={false} onError={() => setFailed(true)} />
  );

  return (
    <figure className={`image${o.noteEnabled ? ' image-note-enabled' : ''}${editing && o.noteEnabled ? ' image-note-editing' : ''}`}
      style={{ opacity: o.opacity }}>
      <div className="image-media" style={{ height: media.h, '--image-border-width': `${o.borderWidth}px` } as React.CSSProperties}>
        {imageContent}
        {o.caption && <figcaption className="image-caption-overlay">{o.caption}</figcaption>}
      </div>
      {o.noteEnabled && (
        <figcaption ref={noteBodyRef} className="image-note-body">
          {editing ? (
            <textarea
              ref={noteEditorRef}
              className="image-note-editor"
              value={o.noteText}
              placeholder="Write a note…"
              aria-label="Image note text"
              onChange={(e) => updateObjects({ [o.id]: { noteText: e.target.value } })}
              onBlur={() => setEditing(null)}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Escape') { e.preventDefault(); setEditing(null); }
              }}
            />
          ) : (
            <div className="image-note-text">
              {o.noteText || <span className="image-note-placeholder">Double-click to write a note</span>}
            </div>
          )}
        </figcaption>
      )}
    </figure>
  );
}

// ---------------------------------------------------------------------------
function LinkView({ o, editing }: { o: LinkObject; editing: boolean }) {
  const platform = useStore((s) => s.platform);
  const updateObjects = useStore((s) => s.updateObjects);
  const setEditing = useStore((s) => s.setEditing);
  const setToast = useStore((s) => s.setToast);
  const [draft, setDraft] = useState({ url: o.url, title: o.title, description: o.description });
  const firstRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editing) {
      setDraft({ url: o.url, title: o.title, description: o.description });
      setTimeout(() => firstRef.current?.focus(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);

  const commitDraft = () => {
    const url = normalizeUrl(draft.url) ?? draft.url.trim();
    updateObjects({ [o.id]: { url, title: draft.title.trim(), description: draft.description.trim(), h: draft.description.trim() ? 104 : 84 } });
    setEditing(null);
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  const host = hostOf(o.url);

  if (editing) {
    return (
      <form
        className="link link-edit"
        onPointerDown={stop}
        onDoubleClick={stop}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') setEditing(null);
        }}
        onSubmit={(e) => {
          e.preventDefault();
          commitDraft();
        }}
      >
        <input ref={firstRef} placeholder="https://www.blender.org/" value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
        <input placeholder="Display name (e.g. Blender Official Website)" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        <input placeholder="Description (optional)" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
        <div className="link-edit-actions">
          <button type="button" className="small-btn" onClick={() => setEditing(null)}>Cancel</button>
          <button type="submit" className="small-btn primary">Save</button>
        </div>
      </form>
    );
  }

  return (
    <div className="link" title={o.url}>
      <div className="link-icon" aria-hidden><Icon name="globe" /></div>
      <div className="link-body">
        <div className="link-title">{o.title || host || <span className="note-placeholder">Double-click to set a link</span>}</div>
        {o.description && <div className="link-desc">{o.description}</div>}
        <div className="link-host">{o.title ? host : o.url}</div>
      </div>
      {o.url && (
        <div className="link-actions" onPointerDown={stop} onDoubleClick={stop}>
          <button className="icon-btn" title="Open in browser" onClick={() => void platform.openExternal(o.url)}><Icon name="external" size={16} /></button>
          <button
            className="icon-btn"
            title="Copy URL"
            onClick={() => {
              void navigator.clipboard?.writeText(o.url).then(() => setToast('Link copied')).catch(() => setToast(o.url));
            }}
          >
            <Icon name="copy" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
