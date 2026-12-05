import { useTranslation } from '../i18n';
import { useTimelinePointerDrag } from '../hooks/useTimelinePointerDrag';
import { timelineTimeAtPointer } from '../utils/timelinePointerMath';
import { AudioTrack, layoutAudioClips } from './AudioTrack';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Film, Pause, Play, Scissors, SlidersHorizontal, Volume2, ZoomIn, ZoomOut, Scan } from 'lucide-react';
import { TimelineClipMenu, type TimelineMenuAction } from './TimelineClipMenu';
import { cutNarration, cutVideo, getTimelineClip, type CutAction, type TimelineClipTarget } from '../utils/timelineCuts';
import {
  formatTimecode,
  freezeAudioPlacements,
  type AudioEdit,
  getSlidePresentationDuration,
  getVideoClipParts,
  MAX_AUDIO_PARTS,
  MAX_VIDEO_PARTS,
  MIN_SLIDE_DURATION,
  MAX_SLIDE_DURATION,
  type ProjectData,
  type TransitionType,
  type VideoSettings,
  type VideoClipEdit,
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
  onSetAudioEdit: (index: number, edit: AudioEdit | AudioEdit[] | null) => Promise<void>;
  onSetDuration: (index: number, duration: number | null) => Promise<void>;
  onSelectVideo: (index: number, offset: number) => void;
  onEditVideo: (index: number, edit: VideoClipEdit) => Promise<void>;
  onRemoveVideo: (index: number) => Promise<void>;
  onDeleteSlide: (index: number) => void;
  deletingDisabled: boolean;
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
  onSelectVideo,
  onEditVideo,
  onRemoveVideo,
  onDeleteSlide,
  deletingDisabled,
}: TimelinePanelProps) {
  const t = useTranslation();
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
  const [selectedClip, setSelectedClip] = useState<TimelineClipTarget | null>(null);
  const [menu, setMenu] = useState<{ target: TimelineClipTarget; position: { x: number; y: number }; time: number } | null>(null);
  const [cutting, setCutting] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);

  const { segments, totalDuration } = useMemo(() => {
    if (!resizing) return buildTimelineSegments(project);
    const copy = { ...project, slides: project.slides.map(slide => ({ ...slide })) };
    freezeAudioPlacements(copy);
    copy.slides = copy.slides.map(slide => slide.index === resizing.index ? { ...slide, durationOverride: resizing.duration } : slide);
    return buildTimelineSegments(copy);
  }, [project, resizing]);
  const audioHeight = useMemo(() => layoutAudioClips(segments).height, [segments]);

  async function commitCut(save: () => Promise<void>) {
    setCutting(true);
    setResizeError('');
    if (isPlaying) onTogglePlay();
    try { await save(); }
    catch (error) { setResizeError(error instanceof Error ? error.message : t('Không lưu được điểm cắt.')); }
    finally { setCutting(false); }
  }

  function openMenu(event: React.MouseEvent<HTMLElement>, target: TimelineClipTarget) {
    event.preventDefault();
    event.stopPropagation();
    const clip = getTimelineClip(segments, target);
    if (!clip || cutting || savingIndex !== null) return;
    if (isPlaying) onTogglePlay();
    setSelectedClip(target);
    const viewport = scrollRef.current;
    // A playhead already on this clip wins. Otherwise right-click seeks to the pointer.
    const keepPlayhead = currentTime > clip.start + 0.001 && currentTime < clip.end - 0.001;
    const time = keepPlayhead || !viewport || !event.clientX ? currentTime : Math.max(clip.start, Math.min(clip.end,
      timelineTimeAtPointer(event.clientX, viewport.getBoundingClientRect().left, viewport.scrollLeft, pxPerSecond, totalDuration)));
    if (time !== currentTime) onSeekTime(time);
    const bounds = event.currentTarget.getBoundingClientRect();
    setMenu({ target, time, position: { x: event.clientX || bounds.left, y: event.clientY || bounds.bottom } });
  }

  function mediaActions(target: TimelineClipTarget, time: number): TimelineMenuAction[] {
    const clip = getTimelineClip(segments, target);
    if (!clip || target.kind === 'slide') return [];
    const { segment, start } = clip;
    const { slide } = segment;
    const voice = target.kind === 'audio';
    const audio = segment.audioClips.map(({ timelineStart, trimStart, trimEnd }) => ({ timelineStart, trimStart, trimEnd }));
    const video = slide.videoClip;
    const parts = video ? getVideoClipParts(video) : [];
    const actions: { action: CutAction; label: string }[] = [
      { action: 'split', label: t('Tách tại vạch thời gian') },
      { action: 'trimStart', label: t('Cắt phần trước vạch') },
      { action: 'trimEnd', label: t('Cắt phần sau vạch') },
      { action: 'remove', label: t('Xóa đoạn này') },
    ];
    return actions.map(({ action, label }) => {
      const nextAudio = voice ? cutNarration(audio, target.part, time, action) : null;
      const nextVideo = !voice && video ? cutVideo(parts, target.part, time - start, action) : null;
      return { label, danger: action === 'remove',
        disabled: voice ? !nextAudio || nextAudio.length > MAX_AUDIO_PARTS : !nextVideo || nextVideo.length > MAX_VIDEO_PARTS,
        run: () => {
          if (nextAudio) void commitCut(() => onSetAudioEdit(target.index, nextAudio));
          if (nextVideo && video) void commitCut(() => nextVideo.length ? onEditVideo(target.index, { fileName: video.fileName, parts: nextVideo }) : onRemoveVideo(target.index));
        },
      };
    }).concat({
      label: voice ? t('Khôi phục voice gốc') : t('Khôi phục toàn bộ'),
      danger: false,
      disabled: voice ? slide.audioParts === undefined && !slide.audioEdit : video?.parts === undefined,
      run: () => {
        if (voice) void commitCut(() => onSetAudioEdit(target.index, null));
        else if (video) void commitCut(() => onEditVideo(target.index, { fileName: video.fileName, parts: null }));
      },
    });
  }

  function menuActions(target: TimelineClipTarget, time: number): TimelineMenuAction[] {
    if (target.kind !== 'slide') return mediaActions(target, time);
    const clip = getTimelineClip(segments, target);
    const duration = clip ? Math.round((time - clip.start) * 1000) / 1000 : 0;
    return [
      { label: t('Rút ngắn slide đến vạch'), disabled: !clip || duration < MIN_SLIDE_DURATION || duration > MAX_SLIDE_DURATION || time >= clip.end - 0.001, run: () => void commitCut(() => onSetDuration(target.index, duration)) },
      { label: t('Xóa slide và lời đọc'), danger: true, disabled: deletingDisabled, run: () => onDeleteSlide(target.index) },
    ];
  }

  const split = selectedClip ? mediaActions(selectedClip, currentTime)[0] : undefined;

  const clampDuration = (value: number) => Math.min(MAX_SLIDE_DURATION, Math.max(MIN_SLIDE_DURATION, Math.round(value * 1000) / 1000));
  async function commitDuration(index: number, duration: number) {
    setSavingIndex(index); setResizeError('');
    try { await onSetDuration(index, duration); }
    catch (err) { setResizeError(err instanceof Error ? err.message : t("Không lưu được thời lượng.")); }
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
    <section aria-label={t("Timeline biên tập")} style={{ height: panelHeight }} className="shrink-0 border-t border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex flex-col select-none">
      <div role="separator" aria-label={t("Chiều cao timeline")} aria-orientation="horizontal" aria-valuenow={panelHeight} tabIndex={0} className="studio-timeline-resize" onKeyDown={e => { if (e.key === 'ArrowUp') setPanelHeight(v => Math.min(460, v + 20)); if (e.key === 'ArrowDown') setPanelHeight(v => Math.max(180, v - 20)); }} onPointerDown={e => { heightDrag.current = { y: e.clientY, height: panelHeight }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={e => { if (heightDrag.current) setPanelHeight(Math.min(460, Math.max(180, heightDrag.current.height + heightDrag.current.y - e.clientY))); }} onPointerUp={() => { heightDrag.current = null; }} onPointerCancel={() => { heightDrag.current = null; }}><span /></div>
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
          <button type="button" className="studio-secondary disabled:opacity-45" title={t('Chọn clip rồi kéo vạch xanh vào trong clip để tách.')} disabled={!split || split.disabled || cutting || savingIndex !== null} onClick={() => split?.run()}><Scissors size={15} />{t('Tách clip')}</button>
          <span className="hidden text-xs text-slate-500 dark:text-slate-400 xl:inline">{t('Nhấp phải vào clip để cắt hoặc xóa')}</span>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button className="studio-icon" aria-label={t("Thu nhỏ timeline")} onClick={() => setPxPerSecond(v => Math.max(.5, v / 1.4))}><ZoomOut size={15} /></button>
          <input type="range" aria-label={t("Độ phóng đại timeline")} min={.5} max={80} step={.5} value={pxPerSecond} onChange={e => setPxPerSecond(Number(e.target.value))} className="w-24 accent-cyan-400" />
          <button className="studio-icon" aria-label={t("Phóng to timeline")} onClick={() => setPxPerSecond(v => Math.min(80, v * 1.4))}><ZoomIn size={15} /></button>
          <button className="studio-secondary" title={t("Vừa toàn bộ timeline")} onClick={() => setPxPerSecond(Math.max(.5, Math.min(80, ((scrollRef.current?.clientWidth || 800) - 60) / Math.max(1, totalDuration))))}><Scan size={14} /><span>{t("Vừa khung")}</span></button>
          <button className={`studio-icon ${showSettings ? 'text-cyan-500' : ''}`} aria-label={t("Tùy chọn timeline")} aria-expanded={showSettings} onClick={() => setShowSettings(v => !v)}><SlidersHorizontal size={16} /></button>
        </div>
      </div>
      {showSettings && <div className="flex items-center gap-4 px-4 py-2 text-[11px] text-slate-600 dark:text-slate-300 shrink-0 overflow-x-auto border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <label htmlFor="tl-transition" className="text-slate-500 dark:text-slate-400">{t("Chuyển cảnh:")}</label>
            <select
              id="tl-transition"
              value={settings.transition}
              onChange={(e) =>
                onUpdateVideoSettings({ transition: e.target.value as TransitionType })
              }
              className="rounded border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-2 py-0.5 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value="none">{t("None (Cắt thẳng)")}</option>
              <option value="fade">Fade</option>
              <option value="slide">Slide</option>
              <option value="dissolve">Dissolve</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5">
            <label htmlFor="tl-pre" className="text-slate-500 dark:text-slate-400">{t("Chờ trước:")}</label>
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
            <label htmlFor="tl-post" className="text-slate-500 dark:text-slate-400">{t("Chờ sau:")}</label>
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
            <label htmlFor="tl-silent" className="text-slate-500 dark:text-slate-400">{t("Slide không audio:")}</label>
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
          <div className="h-6 border-b border-slate-200 dark:border-[#1E293B] px-2.5 flex items-center font-mono-tabular text-[10px]">{t("Thời gian")}</div>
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
            <div aria-label={t("Thước thời gian")} className="h-6 border-b border-slate-200 dark:border-[#1E293B] relative touch-none cursor-ew-resize" onPointerDown={e => beginScrub(e)}>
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
                let clipPosition = seg.clipStart - seg.startTime;

                return (
                  <div
                    key={seg.slide.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedClip({ kind: 'slide', index: seg.slide.index, part: 0 });
                      onSelectSlide(seg.slide.index);
                      onSeekTime(seg.startTime);
                    }}
                    onContextMenu={event => openMenu(event, { kind: 'slide', index: seg.slide.index, part: 0 })}
                    title={`Slide ${i + 1}: ${seg.slide.title || ''} (${formatTimecode(seg.duration)})`}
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
                        #{String(i + 1).padStart(2, '0')}
                      </div>
                      <div className="font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {seg.duration.toFixed(1)}s
                      </div>
                    </div>

                    {seg.slide.videoClip && getVideoClipParts(seg.slide.videoClip).map((part, partIndex) => {
                      const offset = clipPosition - (seg.clipStart - seg.startTime);
                      const left = clipPosition;
                      const duration = part.end - part.start;
                      clipPosition += duration;
                      return <button
                        key={`${part.start}:${part.end}`}
                        type="button"
                        aria-haspopup="menu"
                        title={t("Chỉnh đoạn {0} ({1})", partIndex + 1, formatTimecode(duration))}
                        aria-label={t("Chỉnh đoạn {0} của video slide {1}", partIndex + 1, seg.slide.index)}
                        onClick={e => { e.stopPropagation(); setSelectedClip({ kind: 'video', index: seg.slide.index, part: partIndex }); onSelectVideo(seg.slide.index, offset); }}
                        onContextMenu={event => openMenu(event, { kind: 'video', index: seg.slide.index, part: partIndex })}
                        className={`absolute inset-y-0 flex items-center gap-2 overflow-hidden px-2 bg-violet-500/20 border-l border-violet-400/60 text-xs text-violet-700 dark:text-violet-200 ${selectedClip?.kind === 'video' && selectedClip.index === seg.slide.index && selectedClip.part === partIndex ? 'ring-2 ring-inset ring-violet-500' : ''}`}
                        style={{ left: `${left / seg.duration * 100}%`, width: `${duration / seg.duration * 100}%` }}>
                        <Film className="w-4 h-4 shrink-0" /><span className="truncate">{t("Đoạn {0} · {1}", partIndex + 1, formatTimecode(duration))}</span>
                      </button>;
                    })}
                    {!seg.slide.videoClip?.replacesSlide && <button
                      type="button" role="slider" aria-label={t("Đổi thời lượng slide {0}", seg.slide.index)}
                      aria-valuemin={MIN_SLIDE_DURATION} aria-valuemax={MAX_SLIDE_DURATION} aria-valuenow={getSlidePresentationDuration(seg.slide, settings)}
                      title={t("Kéo để đổi thời lượng slide: {0} giây", getSlidePresentationDuration(seg.slide, settings).toFixed(1))}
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
                    </button>}
                    {/* Transition boundary marker */}
                    {i > 0 && settings.transition !== 'none' && (
                      <div
                        className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2.5 h-2.5 rotate-45 bg-blue-500 border border-white dark:border-[#0B0F17]"
                        title={t("Chuyển cảnh: {0}", settings.transition)}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Track 2: Independent narration clips */}
            <AudioTrack segments={segments} pixelsPerSecond={pxPerSecond} viewport={scrollRef} playing={isPlaying} editLocked={cutting} onPause={onTogglePlay} onChange={onSetAudioEdit} onSeek={onSeekTime}
              selectedId={selectedClip?.kind === 'audio' ? segments.find(segment => segment.slide.index === selectedClip.index)?.audioClips.find(clip => clip.part === selectedClip.part)?.id : undefined}
              onSelect={clip => setSelectedClip({ kind: 'audio', index: clip.slide.index, part: clip.part })}
              onContextMenu={(event, clip) => openMenu(event, { kind: 'audio', index: clip.slide.index, part: clip.part })} />

            {/* A wide ruler handle captures the pointer; the line never blocks clip edges. */}
            <div className="absolute top-0 bottom-0 w-px bg-blue-500 pointer-events-none z-30" style={{ left: `${playheadLeft}px` }}>
              <button type="button" role="slider" aria-label={t("Vạch thời gian")} aria-valuemin={0} aria-valuemax={totalDuration} aria-valuenow={currentTime} aria-valuetext={formatTimecode(currentTime)}
                title={t("Kéo để xem: {0}", formatTimecode(currentTime))}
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
      {menu && <TimelineClipMenu position={menu.position} title={`${formatTimecode(menu.time)} · ${menu.target.kind === 'audio' ? t('Lời đọc') : menu.target.kind === 'video' ? 'Video' : 'Slide'}`} actions={menuActions(menu.target, menu.time)} onClose={closeMenu} />}
    </section>
  );
}
