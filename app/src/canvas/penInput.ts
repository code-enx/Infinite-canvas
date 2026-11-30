/**
 * Pen/stylus input helpers.
 *
 * Everything funnels through the standard Pointer Events API. On Linux this
 * works in Chromium (Electron) under X11/XWayland. See docs/01 for the
 * WebKitGTK/Wayland caveats and how the diagnostics panel helps verify a setup.
 */

export interface PenSample {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  twist: number;
  pointerType: string;
  buttons: number;
  timeStamp: number;
}

/** Eraser-end of a stylus: PointerEvent.buttons bit 32 (0x20). */
export function isEraserButton(e: PointerEvent): boolean {
  return (e.buttons & 32) !== 0 || e.button === 5;
}

/** Barrel button: bit 2 (right-click equivalent) or bit 4 (middle). */
export function isBarrelButton(e: PointerEvent): boolean {
  return (e.buttons & 2) !== 0 || (e.buttons & 4) !== 0;
}

/**
 * Expand a pointer event into all coalesced samples (high-frequency tablets
 * report 200+ Hz but the browser only dispatches one event per frame).
 */
export function samplesFromEvent(e: PointerEvent): PointerEvent[] {
  if (typeof e.getCoalescedEvents === 'function') {
    const c = e.getCoalescedEvents();
    if (c.length > 0) return c;
  }
  return [e];
}

export function toSample(e: PointerEvent): PenSample {
  return {
    x: e.clientX,
    y: e.clientY,
    pressure: e.pressure,
    tiltX: e.tiltX,
    tiltY: e.tiltY,
    twist: e.twist,
    pointerType: e.pointerType,
    buttons: e.buttons,
    timeStamp: e.timeStamp,
  };
}

/**
 * Pressure as reported by the browser for a mouse is a constant 0.5 while a
 * button is pressed. We treat anything that is not a 'pen' as "no pressure".
 */
export function hasRealPressure(e: PointerEvent): boolean {
  return e.pointerType === 'pen';
}

/** Live statistics for the diagnostics panel. */
export class PenStats {
  pointerType = '—';
  lastPressure = 0;
  minPressure = 1;
  maxPressure = 0;
  tiltX = 0;
  tiltY = 0;
  twist = 0;
  buttons = 0;
  eventsPerSecond = 0;
  coalescedPerEvent = 0;
  private window: number[] = [];

  push(e: PointerEvent, coalesced: number) {
    this.pointerType = e.pointerType;
    this.lastPressure = e.pressure;
    this.buttons = e.buttons;
    this.tiltX = e.tiltX;
    this.tiltY = e.tiltY;
    this.twist = e.twist;
    this.coalescedPerEvent = coalesced;
    if (e.pointerType === 'pen' && e.buttons !== 0) {
      this.minPressure = Math.min(this.minPressure, e.pressure);
      this.maxPressure = Math.max(this.maxPressure, e.pressure);
    }
    const t = performance.now();
    this.window.push(t);
    while (this.window.length && t - this.window[0] > 1000) this.window.shift();
    this.eventsPerSecond = this.window.length;
  }

  reset() {
    this.minPressure = 1;
    this.maxPressure = 0;
  }

  /** Verdict: did we observe pressure that actually varies? */
  get pressureVaries(): boolean {
    return this.maxPressure - this.minPressure > 0.05;
  }
}
