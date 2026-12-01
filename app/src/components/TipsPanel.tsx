import { useEffect } from 'react';
import { useStore } from '../store/useStore';
import { Icon } from './Icon';

const ROWS: [string, string][] = [
  ['Double-click the canvas', 'Write text (Enter edits the selected note)'],
  ['Drag from an object with K', 'Connector — snaps to objects, bends around things'],
  ['P / E', 'Pen with pressure / eraser (the stylus eraser end works too)'],
  ['Space + drag, middle mouse', 'Pan'],
  ['Ctrl + scroll, + / −, Ctrl+0', 'Zoom, reset zoom'],
  ['Shift+1 / Shift+2', 'Fit everything / fit selection'],
  ['Ctrl+Shift+H', 'Highlight the selected words in a note'],
  ['Drag or paste images, links, text', 'They land on the board where you drop them'],
  ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo (per board)'],
  ['Ctrl+D / Ctrl+C / Ctrl+V', 'Duplicate / copy / paste'],
  ['Ctrl+] / Ctrl+[', 'Bring forward / send backward (Shift = to front / back)'],
  ['Ctrl+L', 'Lock / unlock'],
  ['Right-click', 'Context menu for the object under the pointer'],
];

/** Compact tips & shortcuts card, opened from the Tips button or the Help menu. */
export function TipsPanel() {
  const setTips = useStore((s) => s.setTips);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTips(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setTips]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) setTips(false); }}>
      <div className="modal tips" role="dialog" aria-modal="true" aria-labelledby="tips-title">
        <div className="tips-head">
          <h3 id="tips-title">Tips</h3>
          <button className="icon-btn" onClick={() => setTips(false)} title="Close (Esc)"><Icon name="close" size={16} /></button>
        </div>
        <p>Tools are on the left: V select · H hand · T text · N note · C checklist · L link · R / O shapes · P pen · K connector · E eraser · I image.</p>
        <dl className="tips-list">
          {ROWS.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">Using a graphics tablet? Just draw — the stylus always draws while Select is active. <strong>Pen diagnostics</strong> in the top bar shows the pressure your tablet reports.</p>
      </div>
    </div>
  );
}
