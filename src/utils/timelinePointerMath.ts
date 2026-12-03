export function timelineDragDelta(startX: number, pointerX: number, startScroll: number, currentScroll: number): number {
  return pointerX - startX + currentScroll - startScroll;
}
export function timelineTimeAtPointer(pointerX: number, viewportLeft: number, scrollLeft: number, pixelsPerSecond: number, duration: number): number {
  return Math.max(0, Math.min(duration, (pointerX - viewportLeft + scrollLeft) / pixelsPerSecond));
}
export function timelineEdgeVelocity(pointerX: number, left: number, right: number): number {
  if (right <= left) return 0;
  const edge = Math.min(40, (right - left) / 4);
  if (pointerX < left + edge) return -700 * Math.min(1, (left + edge - pointerX) / edge) ** 2;
  if (pointerX > right - edge) return 700 * Math.min(1, (pointerX - right + edge) / edge) ** 2;
  return 0;
}
