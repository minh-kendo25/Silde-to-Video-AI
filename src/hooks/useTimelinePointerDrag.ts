import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { timelineDragDelta, timelineEdgeVelocity } from '../utils/timelinePointerMath';
export interface TimelinePointerMotion { delta: number; clientX: number; moved: boolean; }
interface Gesture {
  onMove: (motion: TimelinePointerMotion) => void;
  onEnd: (motion: TimelinePointerMotion) => void;
  onCancel?: () => void;
  cursor?: string;
}
/** Pointer capture, frame-coalesced updates and edge scrolling shared by timeline tools. */
export function useTimelinePointerDrag(viewport: RefObject<HTMLDivElement | null>) {
  const [active, setActive] = useState(false);
  const activeRef = useRef(false);
  const disposeRef = useRef<(() => void) | null>(null);
  const suppressUntil = useRef(0);
  useEffect(() => () => disposeRef.current?.(), []);
  const start = useCallback((event: ReactPointerEvent<HTMLElement>, gesture: Gesture) => {
    if (event.button !== 0 || !event.isPrimary || activeRef.current) return;
    event.preventDefault(); event.stopPropagation();
    const element = event.currentTarget;
    const id = event.pointerId;
    const startX = event.clientX;
    const startScroll = viewport.current?.scrollLeft || 0;
    let pointerX = startX, frame = 0, lastTick = performance.now(), lastDelta = NaN, moved = false;
    const oldCursor = document.body.style.cursor;
    document.body.style.cursor = gesture.cursor || 'ew-resize';
    activeRef.current = true; setActive(true);
    element.setPointerCapture(id);
    const motion = (): TimelinePointerMotion => ({ delta: timelineDragDelta(startX, pointerX, startScroll, viewport.current?.scrollLeft || 0), clientX: pointerX, moved });
    const notify = () => { const value = motion(); if (value.delta !== lastDelta) { lastDelta = value.delta; gesture.onMove(value); } return value; };
    const clean = () => {
      if (!activeRef.current) return;
      activeRef.current = false; cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('blur', cancel);
      window.removeEventListener('keydown', key);
      element.removeEventListener('lostpointercapture', cancel);
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
      document.body.style.cursor = oldCursor;
      disposeRef.current = null;
    };
    const stop = () => { clean(); setActive(false); if (moved) suppressUntil.current = performance.now() + 250; };
    const cancel = () => { if (!activeRef.current) return; stop(); gesture.onCancel?.(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); cancel(); } };
    const move = (e: PointerEvent) => { if (e.pointerId !== id) return; e.preventDefault(); pointerX = e.clientX; moved ||= Math.abs(pointerX - startX) > 2; };
    const end = (e: PointerEvent) => { if (e.pointerId !== id) return; pointerX = e.clientX; const final = notify(); stop(); gesture.onEnd(final); };
    const tick = (now: number) => {
      if (!activeRef.current) return;
      const elapsed = Math.min(.05, (now - lastTick) / 1000); lastTick = now;
      const scroller = viewport.current;
      if (scroller && moved) { const bounds = scroller.getBoundingClientRect(); scroller.scrollLeft += timelineEdgeVelocity(pointerX, bounds.left, bounds.right) * elapsed; }
      notify(); frame = requestAnimationFrame(tick);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('blur', cancel);
    window.addEventListener('keydown', key);
    element.addEventListener('lostpointercapture', cancel);
    disposeRef.current = clean;
    frame = requestAnimationFrame(tick);
  }, [viewport]);
  const suppressClick = useCallback(() => { const suppress = performance.now() < suppressUntil.current; suppressUntil.current = 0; return suppress; }, []);
  return { start, active, activeRef, suppressClick };
}
