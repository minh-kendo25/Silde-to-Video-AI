import { useTranslation } from '../i18n';
import { CheckCircle2, KeyRound, Loader2, Mic2 } from 'lucide-react';
import type { SlideItem } from '../types/project';
import { getSlideAudioUrl } from '../services/api';

interface Props {
  projectId: string;
  slide: SlideItem;
  slideNumber: number;
  aiConnected: boolean;
  generating: boolean;
  batchActive: boolean;
  pendingCount: number;
  notesId?: string;
  onChangeNotes: (notes: string) => void;
  onConnect: () => void;
  onGenerateSlide: () => void;
  onGenerateRemaining: () => void;
}

export function QuickNarration({ projectId, slide, slideNumber, aiConnected, generating, batchActive, pendingCount, notesId = 'quick-narration-notes', onChangeNotes, onConnect, onGenerateSlide, onGenerateRemaining }: Props) {
  const t = useTranslation();
  const audioUrl = getSlideAudioUrl(projectId, slide);
  const busy = generating || batchActive;

  return <aside aria-label={t("Lời đọc của slide")} className="studio-inspector flex min-h-0 w-[328px] shrink-0 flex-col gap-4 overflow-y-auto border-l border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#17191d]">
    <div>
      <h2 className="text-base font-semibold">{t("Lời đọc · Slide {0}", slideNumber)}</h2>
      <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">{slide.notes.trim() ? t("Bạn có thể sửa lời trước khi tạo giọng.") : t("Chọn một slide bên trái và nhập nội dung bạn muốn đọc.")}</p>
    </div>

    <div className="space-y-2">
      <label htmlFor={notesId} className="text-sm font-medium">{t("Nội dung thuyết minh")}</label>
      <textarea id={notesId} value={slide.notes} onChange={event => onChangeNotes(event.target.value)} rows={7} placeholder={t("Ví dụ: Chào mọi người, hôm nay mình sẽ giới thiệu…")} className="block w-full resize-y rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm leading-relaxed focus:border-cyan-500 focus:outline-none dark:border-white/15 dark:bg-[#0E1420]" />
      {slide.audioStatus === 'ready' && <p className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={14} />{" " + t("Đã có giọng đọc")}</p>}
      {slide.audioStatus === 'stale' && <p className="text-xs text-amber-700 dark:text-amber-300">{t("Lời đã đổi. Tạo lại giọng nếu muốn video đọc lời mới.")}</p>}
      {slide.audioStatus === 'error' && slide.audioError && <p role="alert" className="text-xs text-rose-700 dark:text-rose-300">{t(slide.audioError)}</p>}
      {audioUrl && <audio className="block h-10 w-full" key={audioUrl} aria-label={t("Nghe giọng đọc slide {0}", slideNumber)} controls preload="none" src={audioUrl} />}
    </div>

    <div className="space-y-2">
      {aiConnected ? <>
        <button type="button" className="studio-primary w-full disabled:cursor-not-allowed disabled:opacity-50" disabled={busy || !slide.notes.trim()} onClick={onGenerateSlide}>
          {generating ? <Loader2 size={15} className="animate-spin" /> : <Mic2 size={15} />}
          {generating ? t("Đang tạo giọng…") : audioUrl ? t("Tạo lại giọng cho slide này") : t("Tạo giọng cho slide này")}
        </button>
        {pendingCount > 0 && <button type="button" className="studio-secondary w-full disabled:cursor-not-allowed disabled:opacity-50" disabled={busy} onClick={onGenerateRemaining}>{t("Tạo giọng cho {0} slide còn thiếu", pendingCount)}</button>}
        <button type="button" className="text-xs text-slate-600 underline underline-offset-4 dark:text-slate-300" onClick={onConnect}>{t("Cài đặt Gemini")}</button>
      </> : <div className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-white/10">
        <p className="text-sm text-slate-600 dark:text-slate-300">{t("Kết nối Gemini để tạo giọng đọc AI. Bạn có thể xuất video không lời đọc ngay.")}</p>
        <button type="button" className="studio-secondary" onClick={onConnect}><KeyRound size={15} />{" " + t("Kết nối Gemini")}</button>
      </div>}
    </div>
  </aside>;
}
