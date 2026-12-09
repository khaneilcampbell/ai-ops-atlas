import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from "react";
import { CENTER, VIEW_H, VIEW_W, type Point } from "../../intelGraph";

const ZOOM_MIN = 0.6;
const ZOOM_MAX = 2.6;

/**
 * The Explorer's drawing surface: an SVG with zoom, pan (drag), fit, reset and full screen. A tap
 * that ended a drag is not a click, so `tap` wraps every click handler inside it.
 */
export function Stage({ label, back, onReset, hint, children }: {
  label: string;
  back?: ReactNode;
  onReset: () => void;
  hint: string;
  children: (tap: (fn: () => void) => () => void) => ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null);

  const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
  const onWheel = (e: ReactWheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) return;
    setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.1 : 0.9)));
  };
  const onDown = (e: ReactPointerEvent) => {
    drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || !wrap.current) return;
    const scale = VIEW_W / wrap.current.clientWidth / zoom;
    const dx = (e.clientX - d.x) * scale;
    const dy = (e.clientY - d.y) * scale;
    if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true;
    if (d.moved) setPan({ x: d.px + dx, y: d.py + dy });
  };
  const onUp = () => {
    drag.current = null;
  };
  const tap = (fn: () => void) => () => {
    if (!drag.current?.moved) fn();
  };
  const fit = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const fullscreen = () => {
    const el = wrap.current?.parentElement;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };
  const transform = `translate(${CENTER.x + pan.x} ${CENTER.y + pan.y}) scale(${zoom}) translate(${-CENTER.x} ${-CENTER.y})`;

  return (
    <section className="card ix-stage" aria-label={label}>
      {back}
      <div className="ix-tools" role="toolbar" aria-label="Canvas">
        <button type="button" className="ix-tool" onClick={() => setZoom((z) => clampZoom(z * 1.2))} aria-label="Zoom in">+</button>
        <button type="button" className="ix-tool" onClick={() => setZoom((z) => clampZoom(z / 1.2))} aria-label="Zoom out">−</button>
        <button type="button" className="ix-tool" onClick={fit} aria-label="Fit to view">Fit</button>
        <button type="button" className="ix-tool" onClick={() => { fit(); onReset(); }} aria-label="Reset">Reset</button>
        <button type="button" className="ix-tool" onClick={fullscreen} aria-label="Full screen">⤢</button>
      </div>
      <div ref={wrap} className="ix-canvas" onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
        <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} role="img" aria-label={label}>
          <g transform={transform}>{children(tap)}</g>
        </svg>
      </div>
      <p className="ix-hint muted">{hint} Drag to move; Ctrl + scroll to zoom.</p>
    </section>
  );
}
