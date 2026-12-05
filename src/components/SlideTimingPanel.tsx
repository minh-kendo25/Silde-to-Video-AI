import { useTranslation } from '../i18n';
import { useEffect, useState } from 'react';
import { Clock3, Loader2, RotateCcw } from 'lucide-react';
import { MIN_SLIDE_DURATION, MAX_SLIDE_DURATION, getSlideAutomaticDuration, getSlidePresentationDuration, formatTimecode, type SlideItem, type VideoSettings } from '../types/project';

export function SlideTimingPanel({ slide, settings, onChange }: { slide: SlideItem; settings: VideoSettings; onChange: (index: number, duration: number | null) => Promise<void> }) {
  const t = useTranslation();
  const duration = getSlidePresentationDuration(slide, settings);
  const [draft, setDraft] = useState(String(Number(duration.toFixed(2))));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setDraft(String(Number(duration.toFixed(2)))); setError(''); }, [slide.id, duration]);
  async function save(value: number | null) {
    if (value !== null && (!Number.isFinite(value) || value < MIN_SLIDE_DURATION || value > MAX_SLIDE_DURATION)) { setError(t("Nhập từ {0} đến {1} giây.", MIN_SLIDE_DURATION, MAX_SLIDE_DURATION)); return; }
    setBusy(true); setError('');
    try { await onChange(slide.index, value); }
    catch (err) { setError(err instanceof Error ? err.message : t("Không lưu được thời lượng.")); }
    finally { setBusy(false); }
  }


  return <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
    <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100"><Clock3 className="w-4 h-4 text-blue-500" />{" " + t("Thời lượng slide")}</h2>
    <label htmlFor="slide-duration" className="block text-[11px] text-slate-500 dark:text-slate-400">{t("Thời gian hiển thị trước video demo (giây)")}</label>
    <div className="flex gap-2">
      <input id="slide-duration" type="number" min={MIN_SLIDE_DURATION} max={MAX_SLIDE_DURATION} step="0.1" disabled={busy} value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void save(draft.trim() ? Number(draft) : NaN); } }} className="w-full min-w-0 rounded-md border border-slate-300 dark:border-[#344663] bg-white dark:bg-[#0B0F17] px-3 py-1.5 text-sm text-slate-900 dark:text-slate-100" />
      <button type="button" disabled={busy} onClick={() => void save(draft.trim() ? Number(draft) : NaN)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs disabled:opacity-50">{busy && <Loader2 className="w-3 h-3 animate-spin" />}{t("Lưu")}</button>
    </div>
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <span className="text-slate-500 dark:text-slate-400">{slide.durationOverride === undefined ? t("Tự động") : t("Tùy chỉnh")} · {formatTimecode(duration)}</span>
      {slide.durationOverride !== undefined && <button disabled={busy} onClick={() => void save(null)} className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400"><RotateCcw className="w-3 h-3" />{" " + t("Tự động (")}{formatTimecode(getSlideAutomaticDuration(slide, settings))})</button>}
    </div>
    <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("Kéo tay nắm xanh ở cuối phần slide trên timeline để tăng hoặc giảm nhanh. Voice có track riêng, đổi độ dài slide không cắt voice.")}</p>

    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
  </section>;
}
