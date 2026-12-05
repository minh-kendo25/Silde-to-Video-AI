import { useTranslation } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import { getVideoClipFrame, type SlideVideoClip } from '../types/project';

// Uses the same master clock as slide narration, including seek and pause.
export function TimelineVideo({ src, clip, time, playing, muted }: { src: string; clip: SlideVideoClip; time: number; playing: boolean; muted: boolean }) {
  const t = useTranslation();
  const ref = useRef<HTMLVideoElement>(null);
  const previousPart = useRef(-1);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { previousPart.current = -1; setError(false); setReady(false); }, [src]);
  useEffect(() => {
    const el = ref.current;
    const frame = getVideoClipFrame(clip, time);
    if (!el || !ready || !frame) return;
    el.muted = muted;
    const target = Math.min(frame.time, Math.max(frame.part.start, frame.part.end - 1 / 30), el.duration);
    const partChanged = frame.index !== previousPart.current;
    previousPart.current = frame.index;
    if (partChanged || el.currentTime < frame.part.start || el.currentTime >= frame.part.end || Math.abs(el.currentTime - target) > (playing ? 0.12 : 0.02)) el.currentTime = target;
    const shouldPlay = playing && !frame.ended;
    if (shouldPlay && el.paused && !el.ended) void el.play().catch(() => setError(true));
    else if (!shouldPlay && !el.paused) el.pause();
  }, [src, clip, time, playing, muted, ready]);
  return <>
    <video ref={ref} src={src} preload="auto" playsInline muted={muted} onLoadedMetadata={() => setReady(true)} onError={() => setError(true)} className="absolute inset-0 w-full h-full object-contain bg-black" aria-label={t("Video demo trên timeline")} />
    {error && <div role="alert" className="absolute inset-0 flex items-center justify-center bg-black/80 text-white text-sm p-4">{t("Không phát được clip. Hãy thử bấm Phát hoặc tải lại video.")}</div>}
  </>;
}
