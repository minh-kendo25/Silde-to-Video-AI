import { useMemo, useRef, useState, type RefObject } from 'react';
import { MIN_AUDIO_DURATION, MAX_AUDIO_START, formatTimecode, type AudioEdit, type TimelineSegment } from '../types/project';
import { useTimelinePointerDrag } from '../hooks/useTimelinePointerDrag';

export function layoutAudioClips(segments: TimelineSegment[]) {
  const ends: number[] = [];
  const lanes = new Map<number, number>();
  for (const segment of [...segments].filter(s => s.slide.audioFile).sort((a, b) => a.audioStart - b.audioStart)) {
    let lane = ends.findIndex(end => end <= segment.audioStart + 0.001);
    if (lane < 0) lane = ends.length;
    ends[lane] = segment.audioEnd; lanes.set(segment.slide.index, lane);
  }
  return { lanes, height: Math.max(64, ends.length * 44 + 16) };
}
type DragKind = 'move' | 'left' | 'right';
const round = (value: number) => Math.round(value * 100) / 100;
function changeAudioEdit(original: AudioEdit, kind: DragKind, delta: number, max: number): AudioEdit {
  const edit = { ...original };
  if (kind === 'move') edit.timelineStart = Math.min(MAX_AUDIO_START, Math.max(0, round(edit.timelineStart + delta)));
  if (kind === 'right') edit.trimEnd = Math.min(max, Math.max(edit.trimStart + Math.min(MIN_AUDIO_DURATION, max), round(edit.trimEnd + delta)));
  if (kind === 'left') {
    const shift = Math.min(edit.trimEnd - edit.trimStart - Math.min(MIN_AUDIO_DURATION, max), Math.max(-edit.trimStart, -edit.timelineStart, delta));
    edit.timelineStart = round(edit.timelineStart + shift); edit.trimStart = round(edit.trimStart + shift);
  }
  return edit;
}
export function AudioTrack({ segments, pixelsPerSecond, playing, onPause, onChange, onSeek, viewport }: {
  segments: TimelineSegment[]; pixelsPerSecond: number; playing: boolean; onPause: () => void;
  onChange: (index: number, edit: AudioEdit) => Promise<void>; onSeek: (time: number) => void;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const [draft, setDraft] = useState<{ index: number; edit: AudioEdit } | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const pointer = useTimelinePointerDrag(viewport);
  const layout = useMemo(() => layoutAudioClips(segments), [segments]);
  async function save(index: number, edit: AudioEdit) {
    saving.current = true; setBusy(true); setError('');
    try { await onChange(index, edit); }
    catch (err) { setError(err instanceof Error ? err.message : 'Không lưu được voice.'); }
    finally { saving.current = false; setBusy(false); setDraft(null); }
  }
  function start(e: React.PointerEvent<HTMLElement>, segment: TimelineSegment, kind: DragKind) {
    if (saving.current || e.button !== 0 || !e.isPrimary) return;
    if (playing) onPause();
    setError('');
    const original = { timelineStart: segment.audioStart, trimStart: segment.audioSourceStart, trimEnd: segment.audioSourceEnd };
    let current = original;
    pointer.start(e, {
      cursor: kind === 'move' ? 'grabbing' : 'ew-resize',
      onMove: motion => { current = changeAudioEdit(original, kind, motion.delta / pixelsPerSecond, segment.slide.audioDuration!); setDraft({ index: segment.slide.index, edit: current }); },
      onEnd: () => { if (JSON.stringify(current) === JSON.stringify(original)) setDraft(null); else void save(segment.slide.index, current); },
      onCancel: () => setDraft(null),
    });
  }
  function keyboard(e: React.KeyboardEvent<HTMLElement>, segment: TimelineSegment, kind: DragKind) {
    const delta = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0;
    if (!delta || saving.current) return;
    e.preventDefault(); e.stopPropagation();
    if (playing) onPause();
    void save(segment.slide.index, changeAudioEdit({ timelineStart: segment.audioStart, trimStart: segment.audioSourceStart, trimEnd: segment.audioSourceEnd }, kind, delta, segment.slide.audioDuration!));
  }
  return <div className="relative" style={{ height: layout.height }} onClickCapture={e => { if (pointer.suppressClick()) { e.preventDefault(); e.stopPropagation(); } }}>
    {error && <p role="alert" className="absolute top-0 left-2 z-40 text-xs text-red-500 bg-white dark:bg-slate-950">{error}</p>}
    {segments.filter(s => s.slide.audioFile).map(segment => {
      const edit = draft?.index === segment.slide.index ? draft.edit : { timelineStart: segment.audioStart, trimStart: segment.audioSourceStart, trimEnd: segment.audioSourceEnd };
      const duration = edit.trimEnd - edit.trimStart;
      return <div key={segment.slide.id} role="button" tabIndex={busy ? -1 : 0} aria-label={`Di chuyển voice slide ${segment.slide.index}`} title={`${segment.slide.audioFile} · ${formatTimecode(duration)} / ${formatTimecode(segment.slide.audioDuration!)} · Kéo thân để di chuyển, kéo mép để cắt`} onPointerDown={e => start(e, segment, 'move')} onKeyDown={e => keyboard(e, segment, 'move')} onClick={e => { e.stopPropagation(); onSeek(edit.timelineStart); }}
        className={`absolute rounded border border-emerald-500/70 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 flex items-center justify-between px-3 gap-2 text-[10px] font-mono-tabular touch-none select-none overflow-visible ${busy ? 'cursor-wait' : 'cursor-grab active:cursor-grabbing'}`}
        style={{ left: edit.timelineStart * pixelsPerSecond, width: Math.max(1, duration * pixelsPerSecond), top: 8 + (layout.lanes.get(segment.slide.index) || 0) * 44, height: 36 }}>
        <span className="truncate pointer-events-none">{segment.slide.audioFile}</span><span className="shrink-0 pointer-events-none">{duration.toFixed(1)}s</span>
        {(['left', 'right'] as const).map(kind => <button key={kind} type="button" role="slider" aria-label={`${kind === 'left' ? 'Cắt đầu' : 'Cắt cuối'} voice slide ${segment.slide.index}`} aria-valuemin={0} aria-valuemax={segment.slide.audioDuration} aria-valuenow={kind === 'left' ? edit.trimStart : edit.trimEnd} disabled={busy} onPointerDown={e => start(e, segment, kind)} onClick={e => e.stopPropagation()} onKeyDown={e => keyboard(e, segment, kind)} className={`absolute inset-y-0 w-2.5 bg-emerald-500/60 hover:bg-emerald-400 cursor-ew-resize touch-none border-emerald-100/70 ${kind === 'left' ? 'left-0 border-r rounded-l' : 'right-0 border-l rounded-r'}`}><span className="absolute h-4 w-px bg-white/90 top-2.5 left-1" /></button>)}
      </div>;
    })}
  </div>;
}
