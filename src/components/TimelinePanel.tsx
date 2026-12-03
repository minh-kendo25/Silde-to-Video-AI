import { useTimelinePointerDrag } from '../hooks/useTimelinePointerDrag';
import { timelineTimeAtPointer } from '../utils/timelinePointerMath';
import { AudioTrack, layoutAudioClips } from './AudioTrack';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Pause, Play, SlidersHorizontal, Volume2, ZoomIn, ZoomOut, Scan } from 'lucide-react';
import {
  formatTimecode,
  freezeAudioPlacements,
  type AudioEdit,
  getSlidePresentationDuration,
  MIN_SLIDE_DURATION,
  MAX_SLIDE_DURATION,
  type ProjectData,
  type TransitionType,
  type VideoSettings,
} from '../types/project';
import { getSlideImageUrl } from '../services/api';
import { buildTimelineSegments } from './PreviewStage';

interface TimelinePanelProps {
  project: ProjectData;
  selectedIndex: number;
  currentTime: number;
  isPlaying: boolean;
  onSelectSlide: (index: number) => void;
  onSeekTime: (time: number) => void;
  onTogglePlay: () => void;
  onUpdateVideoSettings: (patch: Partial<VideoSettings>) => void;
  onSetAudioEdit: (index: number, edit: AudioEdit | null) => Promise<void>;
  onSetDuration: (index: number, duration: number | null) => Promise<void>;
}



export function TimelinePanel({
  project,
  selectedIndex,
  currentTime,
  isPlaying,
  onSelectSlide,
  onSeekTime,
  onTogglePlay,
  onUpdateVideoSettings,
  onSetDuration,
  onSetAudioEdit,
}: TimelinePanelProps) {
  const [pxPerSecond, setPxPerSecond] = useState(12);
  const [panelHeight, setPanelHeight] = useState(238);
  const [showSettings, setShowSettings] = useState(false);
  const heightDrag = useRef<{ y: number; height: number } | null>(null);
  const [resizing, setResizing] = useState<{ index: number; duration: number } | null>(null);
  const [savingIndex, setSavingIndex] = useState<number | null>(null);
  const [resizeError, setResizeError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const pointer = useTimelinePointerDrag(scrollRef);

  const { segments, totalDuration } = useMemo(() => {
    if (!resizing) return buildTimelineSegments(project);
    const copy = { ...project, slides: project.slides.map(slide => ({ ...slide })) };
    freezeAudioPlacements(copy);
    copy.slides = copy.slides.map(slide => slide.index === resizing.index ? { ...slide, durationOverride: resizing.duration } : slide);
    return buildTimelineSegments(copy);
  }, [project, resizing]);
  const audioHeight = useMemo(() => layoutAudioClips(segments).height, [segments]);

  const clampDuration = (value: number) => Math.min(MAX_SLIDE_DURATION, Math.max(MIN_SLIDE_DURATION, Math.round(value * 1000) / 1000));
  async function commitDuration(index: number, duration: number) {
    setSavingIndex(index); setResizeError('');
    try { await onSetDuration(index, duration); }
    catch (err) { setResizeError(err instanceof Error ? err.message : 'Không lưu được thời lượng.'); }
    finally { setSavingIndex(null); setResizing(null); }
  }

  const timelineWidth = Math.max(720, Math.ceil(totalDuration * pxPerSecond) + 60);

  const rulerTicks = useMemo(() => {
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find(s => s * pxPerSecond >= 82) || 600;
    const ticks: number[] = [];
    for (let t = 0; t <= Math.ceil(totalDuration); t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [totalDuration, pxPerSecond]);

  function seekAtPointer(clientX: number) {
    const viewport = scrollRef.current;
    if (!viewport) return;
    const time = timelineTimeAtPointer(clientX, viewport.getBoundingClientRect().left, viewport.scrollLeft, pxPerSecond, totalDuration);
    const hit = segments.find(s => time >= s.startTime && time < s.endTime) || segments.at(-1);
    if (hit) onSelectSlide(hit.slide.index);
    onSeekTime(time);
  }
  function beginScrub(e: React.PointerEvent<HTMLElement>, grabHead = false) {
    if (e.button !== 0 || !e.isPrimary || pointer.activeRef.current) return;
    const viewport = scrollRef.current;
    if (!viewport) return;
    if (isPlaying) onTogglePlay();
    const offset = grabHead ? e.clientX - (viewport.getBoundingClientRect().left + currentTime * pxPerSecond - viewport.scrollLeft) : 0;
    seekAtPointer(e.clientX - offset);
    pointer.start(e, { cursor: 'grabbing', onMove: m => seekAtPointer(m.clientX - offset), onEnd: m => seekAtPointer(m.clientX - offset) });
  }
  function beginResize(e: React.PointerEvent<HTMLElement>, segment: typeof segments[number]) {
    if (savingIndex !== null || e.button !== 0 || !e.isPrimary) return;
    if (isPlaying) onTogglePlay();
    onSelectSlide(segment.slide.index); setResizeError('');
    const original = getSlidePresentationDuration(segment.slide, project.videoSettings);
    let duration = original;
    pointer.start(e, {
      onMove: m => { duration = clampDuration(original + m.delta / pxPerSecond); setResizing({ index: segment.slide.index, duration }); },
      onEnd: () => { if (Math.abs(duration - original) < .001) setResizing(null); else void commitDuration(segment.slide.index, duration); },
      onCancel: () => setResizing(null),
    });
  }
  function handleTimelineClick(e: React.MouseEvent<HTMLDivElement>) {
    if (isPlaying) onTogglePlay();
    seekAtPointer(e.clientX);
  }
  const playheadLeft = Math.min(totalDuration, Math.max(0, currentTime)) * pxPerSecond;
  const settings = project.videoSettings;
  // Playback follows the viewport edge. Manual gestures scroll themselves without recentering.
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || !isPlaying || pointer.activeRef.current) return;
    if (playheadLeft > viewport.scrollLeft + viewport.clientWidth - 40) viewport.scrollLeft = playheadLeft - viewport.clientWidth + 40;
    else if (playheadLeft < viewport.scrollLeft) viewport.scrollLeft = Math.max(0, playheadLeft - 40);
  }, [playheadLeft, isPlaying]);
  useEffect(() => {
    const viewport = scrollRef.current;
    if (!viewport || isPlaying || pointer.activeRef.current) return;
    const selected = segments.find(s => s.slide.index === selectedIndex);
    if (!selected) return;
    const x = selected.startTime * pxPerSecond;
    if (x < viewport.scrollLeft || x > viewport.scrollLeft + viewport.clientWidth) viewport.scrollLeft = Math.max(0, x - viewport.clientWidth * .25);
  }, [selectedIndex]);

  return (
    <section aria-label="Timeline biên tập" style={{ height: panelHeight }} className="shrink-0 border-t border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex flex-col select-none">
      <div role="separator" aria-label="Chiều cao timeline" aria-orientation="horizontal" aria-valuenow={panelHeight} tabIndex={0} className="studio-timeline-resize" onKeyDown={e => { if (e.key === 'ArrowUp') setPanelHeight(v => Math.min(460, v + 20)); if (e.key === 'ArrowDown') setPanelHeight(v => Math.max(180, v - 20)); }} onPointerDown={e => { heightDrag.current = { y: e.clientY, height: panelHeight }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (heightDrag.current) setPanelHeight(Math.min(460, Math.max(180, heightDrag.current.height + heightDrag.current.y - e.clientY))); }} onPointerUp={() => { heightDrag.current = null; }} onPointerCancel={() => { heightDrag.current = null; }}><span /></div>
      {/* Timeline Control Strip */}
      <div className="h-10 px-4 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-4 shrink-0 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onTogglePlay}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold bg-slate-100 dark:bg-[#1A2232] text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-[#232E42] transition-colors"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>Timeline</span>
          </button>

          <div className="font-mono-tabular text-xs text-slate-700 dark:text-slate-300 flex items-center gap-1">
            <span className="text-blue-600 dark:text-blue-400 font-semibold">
              {formatTimecode(currentTime)}
            </span>
            <span className="text-slate-400">/</span>
            <span>{formatTimecode(totalDuration)}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button className="studio-icon" aria-label="Thu nhỏ timeline" onClick={() => setPxPerSecond(v => Math.max(.5, v / 1.4))}><ZoomOut size={15} /></button>
          <input type="range" aria-label="Độ phóng đại timeline" min={.5} max={80} step={.5} value={pxPerSecond} onChange={e => setPxPerSecond(Number(e.target.value))} className="w-24 accent-cyan-400" />
          <button className="studio-icon" aria-label="Phóng to timeline" onClick={() => setPxPerSecond(v => Math.min(80, v * 1.4))}><ZoomIn size={15} /></button>
          <button className="studio-secondary" title="Vừa toàn bộ timeline" onClick={() => setPxPerSecond(Math.max(.5, Math.min(80, ((scrollRef.current?.clientWidth || 800) - 60) / Math.max(1, totalDuration))))}><Scan size={14} /><span>Vừa khung</span></button>
          <button className={`studio-icon ${showSettings ? 'text-cyan-500' : ''}`} aria-label="Tùy chọn timeline" aria-expanded={showSettings} onClick={() => setShowSettings(v => !v)}><SlidersHorizontal size={16} /></button>
        </div>
      </div>
      {showSettings && <div className="flex items-center gap-4 px-4 py-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0 overflow-x-auto border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <label htmlFor="tl-transition" className="text-slate-500 dark:text-slate-400">
              Chuyển cảnh:
            </label>
            <select
              id="tl-transition"
              value={settings.transition}
              onChange={(e) =>
                onUpdateVideoSettings({ transition: e.target.value as TransitionType })
              }
              className="rounded border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="none">None (Cắt thẳng)</option>
              <option value="fade">Fade</option>
              <option value="slide">Slide</option>
              <option value="dissolve">Dissolve</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="tl-pre" className="text-slate-500 dark:text-slate-400">
              Chờ trước:
            </label>
            <input
              id="tl-pre"
              type="number"
              min={0}
              max={5}
              step={0.1}
              value={settings.preDelay}
              onChange={(e) =>
                onUpdateVideoSettings({
                  preDelay: Math.min(5, Math.max(0, parseFloat(e.target.value) || 0)),
                })
              }
              className="w-12 rounded border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-1.5 py-0.5 text-[11px] font-mono-tabular text-right text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <span className="text-slate-400">s</span>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="tl-post" className="text-slate-500 dark:text-slate-400">
              Chờ sau:
            </label>
            <input
              id="tl-post"
              type="number"
              min={0}
              max={5}
              step={0.1}
              value={settings.postDelay}
              onChange={(e) =>
                onUpdateVideoSettings({
                  postDelay: Math.min(5, Math.max(0, parseFloat(e.target.value) || 0)),
                })
              }
              className="w-12 rounded border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-1.5 py-0.5 text-[11px] font-mono-tabular text-right text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <span className="text-slate-400">s</span>
          </div>

          <div className="hidden lg:flex items-center gap-1.5">
            <label htmlFor="tl-silent" className="text-slate-500 dark:text-slate-400">
              Slide không audio:
            </label>
            <input
              id="tl-silent"
              type="number"
              min={1}
              max={30}
              step={0.5}
              value={settings.silentSlideDuration}
              onChange={(e) =>
                onUpdateVideoSettings({
                  silentSlideDuration: Math.min(
                    30,
                    Math.max(1, parseFloat(e.target.value) || 4)
                  ),
                })
              }
              className="w-12 rounded border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-1.5 py-0.5 text-[11px] font-mono-tabular text-right text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <span className="text-slate-400">s</span>
          </div>
      </div>}

      {resizeError && <p role="alert" className="px-4 py-1 text-xs text-red-500">{resizeError}</p>}
      {/* Multi-Track Scrollable Timeline */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Track Labels Column */}
        <div className="w-24 shrink-0 border-r border-slate-200 dark:border-[#243044] bg-slate-50/70 dark:bg-[#0E1420] flex flex-col text-[11px] text-slate-500 dark:text-slate-400">
          <div className="h-6 border-b border-slate-200 dark:border-[#1E293B] px-2.5 flex items-center font-mono-tabular text-[10px]">
            Thời gian
          </div>
          <div className="h-[64px] border-b border-slate-200 dark:border-[#1E293B] px-2.5 flex items-center font-medium text-slate-700 dark:text-slate-300">
            Slide
          </div>
          <div className="flex-1 px-2.5 flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
            <Volume2 className="w-3 h-3 text-blue-500" />
            <span>Audio</span>
          </div>
        </div>

        {/* Scrollable Tracks Canvas */}
        <div ref={scrollRef} data-testid="timeline-viewport" className="flex-1 overflow-auto bg-slate-50/30 dark:bg-[#0B0F17]">
          <div
            ref={trackAreaRef}
            onClick={handleTimelineClick}
            onClickCapture={e => { if (pointer.suppressClick()) { e.preventDefault(); e.stopPropagation(); } }}
            className="relative h-full cursor-pointer"
            style={{ width: `${timelineWidth}px`, minHeight: 90 + audioHeight }}
          >
            {/* Timecode Ruler */}
            <div aria-label="Thước thời gian" className="h-6 border-b border-slate-200 dark:border-[#1E293B] relative touch-none cursor-ew-resize" onPointerDown={e => beginScrub(e)}>
              {rulerTicks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-slate-200 dark:border-[#243044] pl-1 flex items-center font-mono-tabular text-[10px] text-slate-400 dark:text-slate-500"
                  style={{ left: `${t * pxPerSecond}px` }}
                >
                  {formatTimecode(t)}
                </div>
              ))}
            </div>

            {/* Track 1: Slide Visual Blocks */}
            <div className="h-[64px] border-b border-slate-200 dark:border-[#1E293B] relative">
              {segments.map((seg, i) => {
                const left = seg.startTime * pxPerSecond;
                const width = Math.max(1, seg.duration * pxPerSecond - 1);
                const isSelected = seg.slide.index === selectedIndex;

                return (
                  <div
                    key={seg.slide.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSlide(seg.slide.index);
                      onSeekTime(seg.startTime);
                    }}
                    title={`Slide ${seg.slide.index} (${formatTimecode(seg.duration)})`}
                    className={`absolute top-1.5 bottom-1.5 rounded-md border overflow-hidden flex items-center gap-1.5 px-1.5 transition-colors ${
                      isSelected
                        ? 'border-blue-500 bg-blue-500/15 dark:bg-blue-500/20 z-10'
                        : 'border-slate-300 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] hover:border-blue-400'
                    }`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                  >
                    <img
                      src={getSlideImageUrl(project.id, seg.slide)}
                      alt={`Slide ${seg.slide.index}`}
                      referrerPolicy="no-referrer"
                      className="h-9 aspect-video object-cover rounded-xs border border-slate-200 dark:border-[#243044] shrink-0 bg-black"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">
                        #{String(seg.slide.index).padStart(2, '0')}
                      </div>
                      <div className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {seg.duration.toFixed(1)}s
                      </div>
                    </div>

                    {seg.slide.videoClip && <button
                      type="button"
                      title={`Phát video: ${seg.slide.videoClip.originalName}`}
                      aria-label={`Phát video demo slide ${seg.slide.index}`}
                      onClick={e => { e.stopPropagation(); onSelectSlide(seg.slide.index); onSeekTime(seg.clipStart); }}
                      className="absolute inset-y-0 right-0 flex items-center gap-2 px-3 bg-violet-500/20 border-l border-violet-400/60 text-xs text-violet-700 dark:text-violet-200"
                      style={{ width: `${seg.slide.videoClip.duration / seg.duration * 100}%` }}>
                      <Film className="w-4 h-4 shrink-0" /><span className="truncate">Video demo · {formatTimecode(seg.slide.videoClip.duration)}</span>
                    </button>}
                    <button
                      type="button" role="slider" aria-label={`Đổi thời lượng slide ${seg.slide.index}`}
                      aria-valuemin={MIN_SLIDE_DURATION} aria-valuemax={MAX_SLIDE_DURATION} aria-valuenow={getSlidePresentationDuration(seg.slide, settings)}
                      title={`Kéo để đổi thời lượng slide: ${getSlidePresentationDuration(seg.slide, settings).toFixed(1)} giây`}
                      disabled={savingIndex !== null}
                      onClick={e => e.stopPropagation()}
                      onPointerDown={e => beginResize(e, seg)}
                      onKeyDown={e => {
                        const delta = e.key === 'ArrowLeft' ? -0.5 : e.key === 'ArrowRight' ? 0.5 : 0;
                        if (!delta) return;
                        e.preventDefault(); e.stopPropagation();
                        void commitDuration(seg.slide.index, clampDuration(getSlidePresentationDuration(seg.slide, settings) + delta));
                      }}
                      className="absolute inset-y-0 w-3 z-20 cursor-ew-resize touch-none flex items-center justify-center bg-blue-500/70 hover:bg-blue-400 focus:bg-blue-400 focus:outline-2 focus:outline-white disabled:cursor-wait"
                      style={{ left: `calc(${getSlidePresentationDuration(seg.slide, settings) / seg.duration * 100}% - 12px)` }}>
                      <span className="h-5 w-1 border-x border-white/90" />
                    </button>
                    {/* Transition boundary marker */}
                    {i > 0 && settings.transition !== 'none' && (
                      <div
                        className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-blue-500 border border-white dark:border-[#0B0F17]"
                        title={`Chuyển cảnh: ${settings.transition}`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Track 2: Independent narration clips */}
            <AudioTrack segments={segments} pixelsPerSecond={pxPerSecond} viewport={scrollRef} playing={isPlaying} onPause={onTogglePlay} onChange={onSetAudioEdit} onSeek={onSeekTime} />

            {/* A wide ruler handle captures the pointer; the line never blocks clip edges. */}
            <div className="absolute top-0 bottom-0 w-px bg-blue-500 pointer-events-none z-30" style={{ left: `${playheadLeft}px` }}>
              <button type="button" role="slider" aria-label="Vạch thời gian" aria-valuemin={0} aria-valuemax={totalDuration} aria-valuenow={currentTime} aria-valuetext={formatTimecode(currentTime)}
                title={`Kéo để xem: ${formatTimecode(currentTime)}`}
                onPointerDown={e => beginScrub(e, true)} onClick={e => e.stopPropagation()}
                onKeyDown={e => {
                  const step = e.shiftKey ? 1 : 1 / 30;
                  const time = e.key === 'Home' ? 0 : e.key === 'End' ? totalDuration : e.key === 'ArrowLeft' ? Math.max(0, currentTime - step) : e.key === 'ArrowRight' ? Math.min(totalDuration, currentTime + step) : null;
                  if (time === null) return;
                  e.preventDefault(); e.stopPropagation(); if (isPlaying) onTogglePlay(); onSeekTime(time);
                }}
                className="absolute -left-3 top-0 w-6 h-6 pointer-events-auto touch-none cursor-grab active:cursor-grabbing flex justify-center items-start focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
                <span className="w-3 h-3 rounded-b bg-blue-500 border border-blue-300 shadow-sm" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
