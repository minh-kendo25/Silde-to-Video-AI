import { useMemo, useRef } from 'react';
import { Pause, Play, SlidersHorizontal, Volume2 } from 'lucide-react';
import {
  formatTimecode,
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
}

const PX_PER_SECOND = 38;

export function TimelinePanel({
  project,
  selectedIndex,
  currentTime,
  isPlaying,
  onSelectSlide,
  onSeekTime,
  onTogglePlay,
  onUpdateVideoSettings,
}: TimelinePanelProps) {
  const trackAreaRef = useRef<HTMLDivElement>(null);

  const { segments, totalDuration } = useMemo(() => buildTimelineSegments(project), [project]);

  const timelineWidth = Math.max(720, Math.ceil(totalDuration * PX_PER_SECOND) + 60);

  const rulerTicks = useMemo(() => {
    const step = totalDuration > 180 ? 15 : totalDuration > 60 ? 10 : 5;
    const ticks: number[] = [];
    for (let t = 0; t <= Math.ceil(totalDuration); t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [totalDuration]);

  function handleTimelineClick(e: React.MouseEvent<HTMLDivElement>) {
    const container = trackAreaRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const targetTime = Math.min(totalDuration, Math.max(0, clickX / PX_PER_SECOND));
    onSeekTime(targetTime);

    const hit = segments.find((s) => targetTime >= s.startTime && targetTime <= s.endTime);
    if (hit) {
      onSelectSlide(hit.slide.index);
    }
  }

  const playheadLeft = Math.min(totalDuration, Math.max(0, currentTime)) * PX_PER_SECOND;
  const settings = project.videoSettings;

  return (
    <section className="h-[196px] shrink-0 border-t border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex flex-col select-none">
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

        {/* Inline Video Timing & Transition Quick Controls */}
        <div className="flex items-center gap-4 text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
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
        </div>
      </div>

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
        <div className="flex-1 overflow-x-auto overflow-y-hidden bg-slate-50/30 dark:bg-[#0B0F17]">
          <div
            ref={trackAreaRef}
            onClick={handleTimelineClick}
            className="relative h-full cursor-pointer"
            style={{ width: `${timelineWidth}px` }}
          >
            {/* Timecode Ruler */}
            <div className="h-6 border-b border-slate-200 dark:border-[#1E293B] relative">
              {rulerTicks.map((t) => (
                <div
                  key={t}
                  className="absolute top-0 bottom-0 border-l border-slate-200 dark:border-[#243044] pl-1 flex items-center font-mono-tabular text-[10px] text-slate-400 dark:text-slate-500"
                  style={{ left: `${t * PX_PER_SECOND}px` }}
                >
                  {formatTimecode(t)}
                </div>
              ))}
            </div>

            {/* Track 1: Slide Visual Blocks */}
            <div className="h-[64px] border-b border-slate-200 dark:border-[#1E293B] relative">
              {segments.map((seg, i) => {
                const left = seg.startTime * PX_PER_SECOND;
                const width = Math.max(44, seg.duration * PX_PER_SECOND - 2);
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

            {/* Track 2: Audio WAV Blocks */}
            <div className="h-[64px] relative">
              {segments.map((seg) => {
                const hasAudio = Boolean(seg.slide.audioFile && seg.slide.audioDuration);
                const left = (hasAudio ? seg.audioStart : seg.startTime) * PX_PER_SECOND;
                const dur = hasAudio ? seg.slide.audioDuration || 0 : seg.duration;
                const width = Math.max(24, dur * PX_PER_SECOND - 2);

                const barColor = !hasAudio
                  ? 'border-dashed border-slate-300 dark:border-[#243044] bg-slate-100/60 dark:bg-[#111722] text-slate-400 dark:text-slate-500'
                  : seg.slide.audioStatus === 'stale'
                    ? 'border-amber-500/70 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : seg.slide.audioStatus === 'error'
                      ? 'border-red-500/70 bg-red-500/15 text-red-700 dark:text-red-300'
                      : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';

                return (
                  <div
                    key={`aud_${seg.slide.id}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectSlide(seg.slide.index);
                      onSeekTime(seg.startTime);
                    }}
                    className={`absolute top-2.5 bottom-2.5 rounded border px-2 flex items-center justify-between gap-1 text-[10px] font-mono-tabular overflow-hidden ${barColor}`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                  >
                    <span className="truncate">
                      {hasAudio ? seg.slide.audioFile : 'Im lặng'}
                    </span>
                    {hasAudio && seg.slide.audioDuration && (
                      <span className="shrink-0 opacity-80">
                        {seg.slide.audioDuration.toFixed(1)}s
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Vertical Playhead */}
            <div
              className="absolute top-0 bottom-0 w-px bg-blue-500 pointer-events-none z-20"
              style={{ left: `${playheadLeft}px` }}
            >
              <div className="w-2.5 h-2.5 -ml-[4.5px] bg-blue-500 rounded-b-xs" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
