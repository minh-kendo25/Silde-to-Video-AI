import { getVideoClipParts, MIN_AUDIO_DURATION, MIN_VIDEO_PART_DURATION, type AudioEdit, type TimelineSegment, type VideoClipPart } from '../types/project';

export type TimelineClipTarget = { kind: 'audio' | 'video' | 'slide'; index: number; part: number };
export type CutAction = 'split' | 'trimStart' | 'trimEnd' | 'remove';

export function getTimelineClip(segments: TimelineSegment[], target: TimelineClipTarget) {
  const segment = segments.find(item => item.slide.index === target.index);
  if (!segment) return null;
  const { slide } = segment;
  if (target.kind === 'audio') {
    const clip = segment.audioClips.find(item => item.part === target.part);
    return clip ? { segment, start: clip.timelineStart, end: clip.endTime } : null;
  }
  if (target.kind === 'video') {
    if (!slide.videoClip) return null;
    const parts = getVideoClipParts(slide.videoClip);
    const part = parts[target.part];
    if (!part) return null;
    const start = segment.clipStart + parts.slice(0, target.part).reduce((sum, item) => sum + item.end - item.start, 0);
    return { segment, start, end: start + part.end - part.start };
  }
  return segment.clipStart > segment.startTime ? { segment, start: segment.startTime, end: segment.clipStart } : null;
}

export function cutNarration(parts: AudioEdit[], index: number, time: number, action: CutAction): AudioEdit[] | null {
  const part = parts[index];
  if (!part) return null;
  if (action === 'remove') return parts.filter((_, i) => i !== index);
  const start = part.timelineStart;
  const point = part.trimStart + time - start;
  const lengths = cutBounds(part.trimStart, part.trimEnd, point, MIN_AUDIO_DURATION, action);
  return lengths ? parts.flatMap((item, i) => i !== index ? [item] : lengths.map(bounds => ({
    trimStart: bounds.start, trimEnd: bounds.end,
    timelineStart: bounds.start === part.trimStart ? start : time,
  }))) : null;
}

export function cutVideo(parts: VideoClipPart[], index: number, elapsedInPart: number, action: CutAction): VideoClipPart[] | null {
  const part = parts[index];
  if (!part) return null;
  if (action === 'remove') return parts.filter((_, i) => i !== index);
  const bounds = cutBounds(part.start, part.end, part.start + elapsedInPart, MIN_VIDEO_PART_DURATION, action);
  return bounds ? parts.flatMap((item, i) => i === index ? bounds : [item]) : null;
}

function cutBounds(start: number, end: number, point: number, min: number, action: Exclude<CutAction, 'remove'>): VideoClipPart[] | null {
  if (point <= start + 0.001 || point >= end - 0.001) return null;
  const before = point - start >= min - 0.00001;
  const after = end - point >= min - 0.00001;
  if (action === 'split' && before && after) return [{ start, end: point }, { start: point, end }];
  if (action === 'trimStart' && after) return [{ start: point, end }];
  if (action === 'trimEnd' && before) return [{ start, end: point }];
  return null;
}
