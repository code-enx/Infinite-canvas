import { useEffect, useState } from 'react';
import { penStats } from '../canvas/Canvas';
import { useStore } from '../store/useStore';
import { Icon } from './Icon';

/**
 * Live view of what the browser reports for the stylus. This is the first thing
 * to check on a new Linux setup: if `pointerType` stays "mouse" while using the
 * tablet, the shell/webview is flattening pen events (see docs/01).
 */
export function PenDiagnostics() {
  const toggle = useStore((s) => s.togglePenDiagnostics);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 100);
    return () => clearInterval(id);
  }, []);
  const p = penStats;
  const isPen = p.pointerType === 'pen';
  const verdict = isPen ? (p.pressureVaries ? 'Pressure varies — tablet pipeline OK' : 'Pen detected, waiting for a stroke to measure pressure…') : 'No pen seen yet. Draw with the stylus. If this stays "mouse", pen events are being flattened by the webview/compositor.';
  return (
    <div className="pen-diag" role="status">
      <div className="pen-diag-head">
        <strong>Pen diagnostics</strong>
        <button className="icon-btn" onClick={toggle} title="Close"><Icon name="close" size={14} /></button>
      </div>
      <dl>
        <dt>pointerType</dt><dd className={isPen ? 'ok' : ''}>{p.pointerType}</dd>
        <dt>pressure</dt><dd>{p.lastPressure.toFixed(3)}</dd>
        <dt>min / max (stroke)</dt><dd>{p.maxPressure >= p.minPressure ? `${p.minPressure.toFixed(2)} / ${p.maxPressure.toFixed(2)}` : '—'}</dd>
        <dt>tilt X / Y</dt><dd>{p.tiltX}° / {p.tiltY}°</dd>
        <dt>twist</dt><dd>{p.twist}°</dd>
        <dt>buttons</dt><dd>{p.buttons}{p.buttons & 32 ? ' (eraser)' : ''}{p.buttons & 2 ? ' (barrel)' : ''}</dd>
        <dt>events / s</dt><dd>{p.eventsPerSecond}</dd>
        <dt>coalesced / event</dt><dd>{p.coalescedPerEvent}</dd>
      </dl>
      <div className="pressure-bar"><div style={{ width: `${Math.round(p.lastPressure * 100)}%` }} /></div>
      <p className={`verdict${isPen && p.pressureVaries ? ' ok' : ''}`}>{verdict}</p>
    </div>
  );
}
