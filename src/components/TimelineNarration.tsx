import { useTranslation } from '../i18n';
import { useEffect, useRef, useState } from 'react';
export function TimelineNarration({ src, start, end, sourceStart, time, playing, muted, label }: { src: string; start: number; end: number; sourceStart: number; time: number; playing: boolean; muted: boolean; label: string }) {
  const t = useTranslation();
  const ref = useRef<HTMLAudioElement>(null);
  const [ready, setReady] = useState(false);
  const pending = useRef(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { setReady(false); setFailed(false); }, [src]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = muted;
    const active = playing && time >= start && time < end;
    if (!active) { el.pause(); return; }
    if (!ready) return;
    const target = sourceStart + Math.max(0, time - start);
    if (Math.abs(el.currentTime - target) > (el.paused && !pending.current ? 0.005 : 0.25)) el.currentTime = Math.min(target, Math.max(0, el.duration - 0.01));
    if (el.paused && !pending.current) {
      pending.current = true;
      void el.play().catch(() => setFailed(true)).finally(() => { pending.current = false; });
    }
  }, [src, start, end, sourceStart, time, playing, muted, ready]);
  useEffect(() => { const el = ref.current; return () => { el?.pause(); }; }, []);
  return <><audio ref={ref} src={src} preload="metadata" aria-label={label} onLoadedMetadata={() => setReady(true)} onError={() => setFailed(true)} />{failed && playing && time >= start && time < end && <span role="alert" className="absolute bottom-14 left-4 z-30 text-xs text-red-500">{t("Không phát được {0}. Hãy kiểm tra lại file audio.", label)}</span>}</>;
}
