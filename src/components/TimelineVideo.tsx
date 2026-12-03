import { useEffect, useRef, useState } from 'react';

// Uses the same master clock as slide narration, including seek and pause.
export function TimelineVideo({ src, time, playing, muted }: { src: string; time: number; playing: boolean; muted: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { setError(false); setReady(false); }, [src]);
  useEffect(() => {
    const el = ref.current;
    if (!el || !ready) return;
    el.muted = muted;
    const target = Math.max(0, Math.min(time, Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.04) : time));
    if (Math.abs(el.currentTime - target) > (playing ? 0.35 : 0.02)) el.currentTime = target;
    const shouldPlay = playing && time < el.duration - 0.04;
    if (shouldPlay && el.paused && !el.ended) void el.play().catch(() => setError(true));
    else if (!shouldPlay && !el.paused) el.pause();
  }, [src, time, playing, muted, ready]);
  return <>
    <video ref={ref} src={src} preload="auto" playsInline muted={muted} onLoadedMetadata={() => setReady(true)} onError={() => setError(true)} className="absolute inset-0 w-full h-full object-contain bg-black" aria-label="Video demo trên timeline" />
    {error && <div role="alert" className="absolute inset-0 flex items-center justify-center bg-black/80 text-white text-sm p-4">Không phát được clip. Hãy thử bấm Phát hoặc tải lại video.</div>}
  </>;
}
