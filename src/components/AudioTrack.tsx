import { useTranslation } from '../i18n';
import { useMemo, useRef, useState, type RefObject } from 'react';
import { MIN_AUDIO_DURATION, MAX_AUDIO_START, formatTimecode, type AudioEdit, type TimelineAudioClip, type TimelineSegment } from '../types/project';
import { useTimelinePointerDrag } from '../hooks/useTimelinePointerDrag';

export function layoutAudioClips(segments: TimelineSegment[]) {
  const ends: number[] = [];
  const lanes = new Map<string, number>();
  const clips = segments.flatMap(segment => segment.audioClips).sort((a, b) => a.timelineStart - b.timelineStart);
  for (const clip of clips) {
    let lane = ends.findIndex(end => end <= clip.timelineStart + 0.001);
    if (lane < 0) lane = ends.length;
    ends[lane] = clip.endTime; lanes.set(clip.id, lane);
  }
  return { clips, lanes, height: Math.max(64, ends.length * 44 + 16) };
}
type DragKind = 'move' | 'left' | 'right';
const round = (value: number) => Math.round(value * 1000) / 1000;
function changeAudioEdit(original: AudioEdit, kind: DragKind, delta: number, min: number, max: number, minimum: number): AudioEdit {
  const edit = { ...original };
  if (kind === 'move') edit.timelineStart = Math.min(MAX_AUDIO_START, Math.max(0, round(edit.timelineStart + delta)));
  if (kind === 'right') edit.trimEnd = Math.min(max, Math.max(edit.trimStart + minimum, round(edit.trimEnd + delta)));
  if (kind === 'left') {
    const shift = Math.min(edit.trimEnd - edit.trimStart - minimum, Math.max(min - edit.trimStart, -edit.timelineStart, round(delta)));
    edit.timelineStart += shift; edit.trimStart += shift;
  }
  return edit;
}
export function AudioTrack({ segments, pixelsPerSecond, playing, editLocked, onPause, onChange, onSeek, onContextMenu, onSelect, selectedId, viewport }: {
  segments: TimelineSegment[]; pixelsPerSecond: number; playing: boolean; onPause: () => void;
  editLocked: boolean;
  selectedId?: string;
  onChange: (index: number, edit: AudioEdit | AudioEdit[]) => Promise<void>; onSeek: (time: number) => void;
  onContextMenu: (event: React.MouseEvent<HTMLElement>, clip: TimelineAudioClip) => void;
  onSelect: (clip: TimelineAudioClip) => void;
  viewport: RefObject<HTMLDivElement | null>;
}) {
  const t = useTranslation();
  const [draft, setDraft] = useState<{ id: string; edit: AudioEdit } | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState('');
  const pointer = useTimelinePointerDrag(viewport);
  const layout = useMemo(() => layoutAudioClips(segments), [segments]);
  const getEdit = ({ timelineStart, trimStart, trimEnd }: AudioEdit) => ({ timelineStart, trimStart, trimEnd });
  function resize(clip: TimelineAudioClip, kind: DragKind, delta: number) {
    let min = 0;
    let max = clip.slide.audioDuration!;
    for (const [index, part] of (clip.slide.audioParts ?? []).entries()) {
      if (index === clip.part) continue;
      if (part.trimEnd <= clip.trimStart + 0.00001) min = Math.max(min, part.trimEnd);
      if (part.trimStart >= clip.trimEnd - 0.00001) max = Math.min(max, part.trimStart);
    }
    return changeAudioEdit(getEdit(clip), kind, delta, min, max, Math.min(MIN_AUDIO_DURATION, clip.slide.audioDuration!));
  }
  async function save(clip: TimelineAudioClip, edit: AudioEdit) {
    saving.current = true; setBusy(true); setError('');
    try { await onChange(clip.slide.index, clip.slide.audioParts?.map((part, index) => index === clip.part ? edit : part) ?? edit); }
    catch (err) { setError(err instanceof Error ? err.message : t("Không lưu được voice.")); }
    finally { saving.current = false; setBusy(false); setDraft(null); }
  }
  function start(e: React.PointerEvent<HTMLElement>, clip: TimelineAudioClip, kind: DragKind) {
    if (saving.current || editLocked || e.button !== 0 || !e.isPrimary) return;
    if (playing) onPause();
    onSelect(clip);
    setError('');
    const original = getEdit(clip);
    let current = original;
    pointer.start(e, {
      cursor: kind === 'move' ? 'grabbing' : 'ew-resize',
      onMove: motion => { current = resize(clip, kind, motion.delta / pixelsPerSecond); setDraft({ id: clip.id, edit: current }); },
      onEnd: () => { if (JSON.stringify(current) === JSON.stringify(original)) setDraft(null); else void save(clip, current); },
      onCancel: () => setDraft(null),
    });
  }
  function keyboard(e: React.KeyboardEvent<HTMLElement>, clip: TimelineAudioClip, kind: DragKind) {
    const delta = e.key === 'ArrowLeft' ? -0.1 : e.key === 'ArrowRight' ? 0.1 : 0;
    if (!delta || saving.current || editLocked) return;
    e.preventDefault(); e.stopPropagation();
    if (playing) onPause();
    void save(clip, resize(clip, kind, delta));
  }
  return <div className="relative" style={{ height: layout.height }} onClickCapture={e => { if (pointer.suppressClick()) { e.preventDefault(); e.stopPropagation(); } }}>
    {error && <p role="alert" className="absolute top-0 left-2 z-40 text-xs text-red-500 bg-white dark:bg-slate-950">{error}</p>}
    {layout.clips.map(clip => {
      const edit = draft?.id === clip.id ? draft.edit : clip;
      const duration = edit.trimEnd - edit.trimStart;
      return <div key={clip.id} role="button" tabIndex={busy ? -1 : 0} aria-haspopup="menu" aria-label={t("Di chuyển voice slide {0}", clip.slide.index)} title={t("{0} · {1} / {2} · Kéo thân để di chuyển, kéo mép để cắt", clip.slide.audioFile, formatTimecode(duration), formatTimecode(clip.slide.audioDuration!))} onPointerDown={e => start(e, clip, 'move')} onKeyDown={e => keyboard(e, clip, 'move')} onContextMenu={e => { if (!saving.current) onContextMenu(e, clip); }} onClick={e => { e.stopPropagation(); onSelect(clip); onSeek(edit.timelineStart); }}
        className={`absolute rounded border border-emerald-500/70 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 text-[10px] font-mono-tabular touch-none select-none overflow-hidden ${busy ? 'cursor-wait' : 'cursor-grab active:cursor-grabbing'} ${selectedId === clip.id ? 'ring-2 ring-inset ring-emerald-500' : ''}`}
        style={{ left: edit.timelineStart * pixelsPerSecond, width: Math.max(1, duration * pixelsPerSecond), top: 8 + (layout.lanes.get(clip.id) || 0) * 44, height: 36 }}>
        <div className="pointer-events-none absolute inset-y-0 inset-x-3 flex items-center justify-between gap-2"><span className="truncate">{clip.slide.audioFile}</span><span className="shrink-0">{duration.toFixed(1)}s</span></div>
        {duration * pixelsPerSecond >= 28 && (['left', 'right'] as const).map(kind => <button key={kind} type="button" role="slider" aria-label={`${kind === 'left' ? t("Cắt đầu") : t("Cắt cuối")} voice slide ${clip.slide.index}`} aria-valuemin={0} aria-valuemax={clip.slide.audioDuration} aria-valuenow={kind === 'left' ? edit.trimStart : edit.trimEnd} disabled={busy || editLocked} onPointerDown={e => start(e, clip, kind)} onClick={e => e.stopPropagation()} onKeyDown={e => { e.stopPropagation(); keyboard(e, clip, kind); }} className={`absolute inset-y-0 w-2.5 bg-emerald-500/60 hover:bg-emerald-400 cursor-ew-resize touch-none border-emerald-100/70 ${kind === 'left' ? 'left-0 border-r rounded-l' : 'right-0 border-l rounded-r'}`}><span className="absolute h-4 w-px bg-white/90 top-2.5 left-1" /></button>)}
      </div>;
    })}
  </div>;
}
