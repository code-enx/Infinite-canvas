import { useStore, type Tool } from '../store/useStore';
import { FONT_FAMILIES, NOTE_COLORS } from '../model/types';
import { imageFromBlob, pickImageFiles } from '../canvas/importers';
import { viewportApi } from '../canvas/Canvas';
import { Icon } from './Icon';

const TOOLS: { id: Tool; label: string; key: string; icon: string }[] = [
  { id: 'select', label: 'Select / move', key: 'V', icon: 'select' },
  { id: 'hand', label: 'Pan (hold Space or middle mouse)', key: 'H', icon: 'hand' },
  { id: 'text', label: 'Text — plain text without a box (or double-click the canvas)', key: 'T', icon: 'text' },
  { id: 'note', label: 'Box note — text in a bordered card', key: 'N', icon: 'box' },
  { id: 'checklist', label: 'Checklist — checkbox with text; the whole list moves together', key: 'C', icon: 'checklist' },
  { id: 'link', label: 'Link card with a custom display name (or drop/paste a URL)', key: 'L', icon: 'link' },
  { id: 'rect', label: 'Rectangle (Shift = square)', key: 'R', icon: 'rect' },
  { id: 'ellipse', label: 'Ellipse (Shift = circle)', key: 'O', icon: 'ellipse' },
  { id: 'pen', label: 'Pen — pressure sensitive with a stylus', key: 'P', icon: 'pen' },
  { id: 'eraser', label: 'Eraser (removes strokes; stylus eraser end also works)', key: 'E', icon: 'eraser' },
];

const TEXT_COLORS = ['#1f2430', '#6b7280', '#dc2626', '#d97706', '#059669', '#2563eb', '#7c3aed', '#ffffff'];
const PEN_COLORS = ['#1f2937', '#ef4444', '#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ffffff'];

export function Toolbar() {
  const tool = useStore((s) => s.tool);
  const setTool = useStore((s) => s.setTool);
  const pen = useStore((s) => s.pen);
  const setPen = useStore((s) => s.setPen);
  const selection = useStore((s) => s.selection);
  const objects = useStore((s) => (s.project.boards.find((b) => b.id === s.boardId) ?? s.project.boards[0]).objects);
  const updateObjects = useStore((s) => s.updateObjects);
  const commit = useStore((s) => s.commit);

  const selected = objects.filter((o) => selection.includes(o.id));
  const notes = selected.filter((o): o is Extract<typeof o, { type: 'note' }> => o.type === 'note');
  const shapes = selected.filter((o) => o.type === 'shape');
  const lists = selected.filter((o): o is Extract<typeof o, { type: 'checklist' }> => o.type === 'checklist');
  const images = selected.filter((o): o is Extract<typeof o, { type: 'image' }> => o.type === 'image');
  const setToast = useStore((s) => s.setToast);
  const addObjects = useStore((s) => s.addObjects);

  const importImages = async () => {
    const files = await pickImageFiles();
    if (!files.length) return;
    const c = viewportApi.centerWorld();
    const notesOut: string[] = [];
    const objs = [];
    let x = c.x - 200;
    for (const f of files) {
      const o = await imageFromBlob(f, { x, y: c.y - 150 }, f.name, notesOut);
      objs.push(o);
      x += o.w + 24;
    }
    addObjects(objs, true);
    if (notesOut.length) setToast(notesOut[0]);
  };

  return (
    <div className="toolbar-wrap">
      <div className="toolbar" role="toolbar" aria-label="Tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`tool${tool === t.id ? ' active' : ''}`}
            title={`${t.label}  [${t.key}]`}
            aria-pressed={tool === t.id}
            onClick={() => setTool(t.id)}
          >
            <Icon name={t.icon} />
          </button>
        ))}
        <button className="tool" title="Insert image from file…  [I]  (or drag & drop / paste)" onClick={() => void importImages()}>
          <Icon name="image" />
        </button>
      </div>

      {(tool === 'pen' || tool === 'eraser' || tool === 'select') && (
        <div className="toolbar sub" aria-label="Pen options">
          <span className="sub-label">Pen</span>
          {PEN_COLORS.map((c) => (
            <button key={c} className={`swatch${pen.color === c ? ' active' : ''}`} style={{ background: c }} title={c} onClick={() => setPen({ color: c })} />
          ))}
          <label className="range" title="Pen size">
            <span>Size</span>
            <input type="range" min={1} max={40} step={1} value={pen.size} onChange={(e) => setPen({ size: Number(e.target.value) })} />
            <span className="val">{pen.size}</span>
          </label>
          <label className="range" title="Opacity (use ~0.35 for a highlighter)">
            <span>Opacity</span>
            <input type="range" min={0.1} max={1} step={0.05} value={pen.opacity} onChange={(e) => setPen({ opacity: Number(e.target.value) })} />
            <span className="val">{pen.opacity.toFixed(2)}</span>
          </label>
          <label className="range" title="Stroke stabilisation">
            <span>Smooth</span>
            <input type="range" min={0} max={0.9} step={0.05} value={pen.streamline} onChange={(e) => setPen({ streamline: Number(e.target.value) })} />
          </label>
          <label className="check" title="With this on, a stylus draws even when the Select tool is active (mouse still selects).">
            <input type="checkbox" checked={pen.penAlwaysDraws} onChange={(e) => setPen({ penAlwaysDraws: e.target.checked })} />
            Stylus always draws
          </label>
        </div>
      )}

      {notes.length > 0 && (
        <div className="toolbar sub" aria-label="Text options">
          <span className="sub-label">Text</span>
          <div className="seg">
            <button className={notes.every((n) => n.kind === 'text') ? 'active' : ''} title="Plain text, no box" onClick={() => { commit(); updateObjects(Object.fromEntries(notes.map((n) => [n.id, { kind: 'text' }]))); }}>Text</button>
            <button className={notes.every((n) => n.kind === 'box') ? 'active' : ''} title="Box with 1 px border" onClick={() => { commit(); updateObjects(Object.fromEntries(notes.map((n) => [n.id, { kind: 'box' }]))); }}>Box</button>
          </div>
          <select
            value={notes[0].fontFamily}
            title="Font"
            onChange={(e) => { commit(); updateObjects(Object.fromEntries(notes.map((n) => [n.id, { fontFamily: e.target.value }]))); }}
          >
            {Object.keys(FONT_FAMILIES).map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <label className="range" title="Font size">
            <span>Aa</span>
            <input
              type="range"
              min={10}
              max={72}
              step={1}
              value={notes[0].fontSize}
              onPointerDown={() => commit()}
              onChange={(e) => updateObjects(Object.fromEntries(notes.map((n) => [n.id, { fontSize: Number(e.target.value) }])))}
            />
            <span className="val">{notes[0].fontSize}</span>
          </label>
          <span className="sub-label">Colour</span>
          {TEXT_COLORS.map((c) => (
            <button key={c} className={`swatch${notes.every((n) => n.textColor === c) ? ' active' : ''}`} style={{ background: c }} title="Text colour" onClick={() => { commit(); updateObjects(Object.fromEntries(notes.map((n) => [n.id, { textColor: c }]))); }} />
          ))}
          {notes.some((n) => n.kind === 'box') && (
            <>
              <span className="sub-label">Box</span>
              {NOTE_COLORS.map((c) => (
                <button key={c} className={`swatch${notes.every((n) => n.color === c) ? ' active' : ''}`} style={{ background: c }} title="Box colour" onClick={() => { commit(); updateObjects(Object.fromEntries(notes.map((n) => [n.id, { color: c }]))); }} />
              ))}
            </>
          )}
        </div>
      )}

      {lists.length > 0 && (
        <div className="toolbar sub" aria-label="Checklist options">
          <span className="sub-label">Checklist</span>
          <div className="seg">
            <button className={lists.every((n) => n.frame === 'none') ? 'active' : ''} title="Bare checkboxes" onClick={() => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { frame: 'none' }]))); }}>Plain</button>
            <button className={lists.every((n) => n.frame === 'box') ? 'active' : ''} title="Bordered card" onClick={() => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { frame: 'box' }]))); }}>Box</button>
          </div>
          <select value={lists[0].fontFamily} title="Font" onChange={(e) => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { fontFamily: e.target.value }]))); }}>
            {Object.keys(FONT_FAMILIES).map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <label className="range" title="Font size">
            <span>Aa</span>
            <input type="range" min={11} max={40} step={1} value={lists[0].fontSize} onPointerDown={() => commit()} onChange={(e) => updateObjects(Object.fromEntries(lists.map((n) => [n.id, { fontSize: Number(e.target.value) }])))} />
            <span className="val">{lists[0].fontSize}</span>
          </label>
          {TEXT_COLORS.map((c) => (
            <button key={c} className={`swatch${lists.every((n) => n.textColor === c) ? ' active' : ''}`} style={{ background: c }} title="Text colour" onClick={() => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { textColor: c }]))); }} />
          ))}
          <label className="check">
            <input type="checkbox" checked={lists.every((n) => n.showProgress)} onChange={(e) => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { showProgress: e.target.checked }]))); }} />
            Progress
          </label>
          {lists.some((n) => n.frame === 'box') &&
            NOTE_COLORS.map((c) => (
              <button key={c} className={`swatch${lists.every((n) => n.color === c) ? ' active' : ''}`} style={{ background: c }} title="Box colour" onClick={() => { commit(); updateObjects(Object.fromEntries(lists.map((n) => [n.id, { color: c }]))); }} />
            ))}
        </div>
      )}

      {images.length > 0 && (
        <div className="toolbar sub" aria-label="Image options">
          <span className="sub-label">Image</span>
          <label className="range" title="Opacity">
            <span>Opacity</span>
            <input type="range" min={0.1} max={1} step={0.05} value={images[0].opacity} onPointerDown={() => commit()} onChange={(e) => updateObjects(Object.fromEntries(images.map((n) => [n.id, { opacity: Number(e.target.value) }])))} />
          </label>
          <label className="range" title="Border">
            <span>Border</span>
            <input type="range" min={0} max={12} step={1} value={images[0].borderWidth} onPointerDown={() => commit()} onChange={(e) => updateObjects(Object.fromEntries(images.map((n) => [n.id, { borderWidth: Number(e.target.value) }])))} />
          </label>
          <button className="small-btn" title="Reset to the image's original pixel size" onClick={() => { commit(); updateObjects(Object.fromEntries(images.map((n) => [n.id, { w: n.naturalW, h: n.naturalH }]))); }}>1:1</button>
          <input
            className="text-input caption"
            placeholder="Caption…"
            value={images[0].caption}
            onFocus={() => commit()}
            onChange={(e) => updateObjects(Object.fromEntries(images.map((n) => [n.id, { caption: e.target.value }])))}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {shapes.length > 0 && (
        <div className="toolbar sub" aria-label="Shape options">
          <span className="sub-label">Shape</span>
          {PEN_COLORS.map((c) => (
            <button
              key={c}
              className="swatch"
              style={{ background: c }}
              title="Outline colour"
              onClick={() => {
                commit();
                updateObjects(Object.fromEntries(shapes.map((n) => [n.id, { stroke: c }])));
              }}
            />
          ))}
          <label className="check">
            <input
              type="checkbox"
              checked={shapes.every((s) => s.type === 'shape' && s.fill !== 'transparent')}
              onChange={(e) => {
                commit();
                updateObjects(Object.fromEntries(shapes.map((n) => [n.id, { fill: e.target.checked ? (n.type === 'shape' ? n.stroke + '33' : 'transparent') : 'transparent' }])));
              }}
            />
            Fill
          </label>
        </div>
      )}
    </div>
  );
}
