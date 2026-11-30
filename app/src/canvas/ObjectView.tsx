import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FONT_FAMILIES, type BoardObject, type ImageObject, type LinkObject, type NoteObject, type ShapeObject, type StrokeObject } from '../model/types';
import { cachedStrokePath } from './strokes';
import { useStore } from '../store/useStore';
import { hostOf, normalizeUrl } from '../model/document';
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
}

export function fontStack(name: string): string {
  return FONT_FAMILIES[name] ?? name;
}

/**
 * One board object. Each object is a single absolutely-positioned element inside
 * the transformed world container, so z-order is simply DOM order. Memoised:
 * only re-renders when its own object, selection or editing state changes.
 */
export const ObjectView = memo(function ObjectView({ object, selected, editing, zoom }: Props) {
  const style: React.CSSProperties = {
    transform: `translate(${object.x}px, ${object.y}px) rotate(${object.rotation}rad)`,
    width: object.w,
    height: object.h,
  };
  const cls = `obj obj-${object.type}${selected ? ' is-selected' : ''}${object.locked ? ' is-locked' : ''}${editing ? ' is-editing' : ''}`;
  return (
    <div className={cls} style={style} data-oid={object.id} data-locked={object.locked || undefined}>
      {object.type === 'note' && <NoteView o={object} editing={editing} zoom={zoom} />}
      {object.type === 'shape' && <ShapeView o={object} />}
      {object.type === 'stroke' && <StrokeView o={object} />}
      {object.type === 'image' && <ImageView o={object} />}
      {object.type === 'link' && <LinkView o={object} editing={editing} />}
      {object.type === 'checklist' && <ChecklistView o={object} editing={editing} />}
    </div>
  );
});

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
            e.stopPropagation();
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => {
            const el = e.currentTarget;
            if (el.scrollHeight > el.clientHeight && zoom >= 0.5) e.stopPropagation();
          }}
        />
      ) : (
        <div className="note-text">{o.text || <span className="note-placeholder">Double-click to write</span>}</div>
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
function ImageView({ o }: { o: ImageObject }) {
  const asset = useStore((s) => (o.assetId ? s.project.assets[o.assetId] : undefined));
  const [failed, setFailed] = useState(false);
  const src = asset?.data ?? o.src ?? '';
  const missing = !src || failed;
  return (
    <figure className="image" style={{ opacity: o.opacity, borderWidth: o.borderWidth }}>
      {missing ? (
        <div className="image-missing">
          <Icon name="broken" size={28} />
          <small>{o.assetId ? 'Image data missing from project' : 'Image unavailable (offline or removed)'}</small>
          {o.src && <small className="muted">{hostOf(o.src)}</small>}
        </div>
      ) : (
        <img src={src} alt={o.caption} draggable={false} onError={() => setFailed(true)} />
      )}
      {o.caption && <figcaption>{o.caption}</figcaption>}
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
