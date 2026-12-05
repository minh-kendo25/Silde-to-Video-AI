import { useTranslation } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import type { EditableTextBox, TextBoxEdit, MotionPreset } from '../types/project';
import { autoChoreographElements, computeElementMotionFrame } from '../utils/slideMotion';
import { getSlideAssetUrl } from '../services/api';
import { measureBrowserText } from '../utils/liveTextCanvas';
import { resizeTextBox, textBoxSvg, type ResizeHandle } from '../utils/textEditing';

interface Props {
  projectId: string;
  width: number;
  height: number;
  backgroundFile: string;
  boxes: EditableTextBox[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (id: string, patch: TextBoxEdit) => void;
  interactive?: boolean;
  localTime?: number;
  duration?: number;
  preset?: MotionPreset;
}
export function LiveTextStage({ projectId, width, height, backgroundFile, boxes, selectedId, onSelect, onChange, interactive = true, localTime = 0, duration = 4, preset = 'smooth' }: Props) {
  const t = useTranslation();
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ id: string; handle: ResizeHandle; x: number; y: number; rect: EditableTextBox['bbox'] } | null>(null);
  const [handleSize, setHandleSize] = useState(24);
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const observer = new ResizeObserver(() => { const rect = svg.getBoundingClientRect(); const scale = Math.min(rect.width / width, rect.height / height); if (scale > 0) setHandleSize(9 / scale); });
    observer.observe(svg); return () => observer.disconnect();
  }, [width, height]);
  function point(event: React.PointerEvent) {
    const svg = svgRef.current!, p = svg.createSVGPoint(); p.x = event.clientX; p.y = event.clientY;
    return p.matrixTransform(svg.getScreenCTM()!.inverse());
  }
  function start(event: React.PointerEvent, box: EditableTextBox, handle: ResizeHandle) {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); onSelect(box.id);
    const p = point(event); drag.current = { id: box.id, handle, x: p.x, y: p.y, rect: { ...box.bbox } };
    svgRef.current!.setPointerCapture(event.pointerId);
  }
  const selected = boxes.find(b => b.id === selectedId);
  const animated = autoChoreographElements(boxes.map(b => ({ id: b.id, kind: b.style.fontSize > 40 ? 'title' as const : 'text' as const, label: b.text, bbox: b.bbox, svgMarkup: '', animation: { entrance: 'fadeIn' as const, delay: 0, duration: 0.4, idleMotion: 'none' as const } })), duration, preset, width);
  const positions: [ResizeHandle, number, number][] = selected ? [
    ['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5],
  ] : [];
  return <svg ref={svgRef} aria-label={interactive ? t("Chỉnh chữ trực tiếp trên slide") : t("Xem trước chữ đã chỉnh")} viewBox={`0 0 ${width} ${height}`} className={`absolute inset-0 w-full h-full touch-none select-none ${interactive ? 'z-20' : 'pointer-events-none'}`} onPointerMove={event => {
    const current = drag.current; if (!current) return;
    const p = point(event);
    if (Math.abs(p.x - current.x) + Math.abs(p.y - current.y) < 0.5) return;
    onChange(current.id, resizeTextBox(current.rect, current.handle, p.x - current.x, p.y - current.y, { width, height }));
  }} onPointerUp={event => { drag.current = null; if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId); }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }} onPointerDown={event => { if (event.target === event.currentTarget) onSelect(null); }}>
    <image href={getSlideAssetUrl(projectId, backgroundFile)} width={width} height={height} pointerEvents="none" />
    {boxes.map((box, index) => {
      const frame = interactive ? null : computeElementMotionFrame(animated[index], localTime, duration, preset, { width, height });
      const transform = frame ? `translate(${frame.tx} ${frame.ty}) translate(${frame.originX} ${frame.originY}) scale(${frame.scale}) translate(${-frame.originX} ${-frame.originY})` : undefined;
      return <g key={box.id} opacity={frame?.opacity ?? 1} transform={transform} pointerEvents="none">{box.rasterFile ? <image href={getSlideAssetUrl(projectId, box.rasterFile)} width={width} height={height} /> : <g dangerouslySetInnerHTML={{ __html: textBoxSvg(box, measureBrowserText) }} />}</g>;
    })}
    {interactive && [...boxes].sort((a, b) => b.bbox.w * b.bbox.h - a.bbox.w * a.bbox.h).map(box => <rect key={box.id} role="button" tabIndex={0} aria-label={t("Chỉnh chữ: {0}", box.text.slice(0, 60) || box.name)} x={box.bbox.x} y={box.bbox.y} width={box.bbox.w} height={box.bbox.h} fill="transparent" stroke={box.id === selectedId ? '#2563EB' : 'rgba(37,99,235,0.2)'} strokeWidth={box.id === selectedId ? 2 : 1} vectorEffect="non-scaling-stroke" className="cursor-text hover:stroke-blue-500 focus:outline-none" onPointerDown={event => { if (event.button === 0) { event.stopPropagation(); onSelect(box.id); } }} onClick={event => { event.stopPropagation(); onSelect(box.id); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(box.id); } const step = event.shiftKey ? 10 : 1; const directions: Record<string, number[]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }; if (directions[event.key]) { event.preventDefault(); const [dx, dy] = directions[event.key]; onChange(box.id, resizeTextBox(box.bbox, 'move', dx, dy, { width, height })); } }} />)}
    {interactive && selected && <rect role="button" tabIndex={0} aria-label={t("Di chuyển ô chữ từ mép")} data-testid="text-move-border" x={selected.bbox.x} y={selected.bbox.y} width={selected.bbox.w} height={selected.bbox.h} fill="none" stroke="transparent" strokeWidth="10" vectorEffect="non-scaling-stroke" pointerEvents="stroke" className="cursor-move focus:outline-none" onPointerDown={event => start(event, selected, 'move')} />}
    {interactive && selected && positions.map(([handle, px, py]) => <rect key={handle} role="button" aria-label={t("Kéo kích thước {0}", handle)} data-testid={`resize-${handle}`} x={selected.bbox.x + px * selected.bbox.w - handleSize / 2} y={selected.bbox.y + py * selected.bbox.h - handleSize / 2} width={handleSize} height={handleSize} rx={handleSize / 7} fill="white" stroke="#2563EB" strokeWidth="1.5" vectorEffect="non-scaling-stroke" style={{ cursor: `${handle}-resize` }} onPointerDown={event => start(event, selected, handle)} />)}
  </svg>;
}
