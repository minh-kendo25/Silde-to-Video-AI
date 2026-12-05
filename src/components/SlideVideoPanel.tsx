import { useTranslation } from '../i18n';
import { useMemo, useRef, useState } from 'react';
import { Film, Loader2, Upload, Trash2, Play, Scissors } from 'lucide-react';
import {
  buildProjectTimeline, formatTimecode, getVideoClipDuration, getVideoClipFrame, getVideoClipParts,
  MAX_VIDEO_PARTS, MIN_VIDEO_PART_DURATION, type ProjectData, type SlideItem, type VideoClipEdit,
} from '../types/project';
import { getSlideVideoUrl } from '../services/api';

interface Props {
  project: ProjectData;
  slide: SlideItem;
  currentTime: number;
  onUpload: (index: number, file: File) => Promise<void>;
  onRemove: (index: number) => Promise<void>;
  onMute: (index: number, muted: boolean) => Promise<void>;
  onPreview: (index: number, offset?: number) => void;
  onEdit: (index: number, edit: VideoClipEdit) => Promise<void>;
  onImportPowerPoint: (index: number) => Promise<void>;
}
export function SlideVideoPanel({ project, slide, currentTime, onUpload, onRemove, onMute, onPreview, onEdit, onImportPowerPoint }: Props) {
  const t = useTranslation();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingMuted, setPendingMuted] = useState<boolean | null>(null);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (err) { setError(err instanceof Error ? err.message : t("Không thể cập nhật video.")); }
    finally { setBusy(false); }
  }
  const clip = slide.videoClip;
  const clipStart = useMemo(() => buildProjectTimeline(project.slides, project.videoSettings).segments.find(s => s.slide.index === slide.index)?.clipStart ?? 0, [project.slides, project.videoSettings, slide.index]);
  const parts = clip ? getVideoClipParts(clip) : [];
  const frame = clip && currentTime >= clipStart ? getVideoClipFrame(clip, currentTime - clipStart) : null;
  const splitAt = frame ? Number(frame.time.toFixed(3)) : 0;
  const canSplit = frame && !frame.ended && parts.length < MAX_VIDEO_PARTS &&
    splitAt - frame.part.start >= MIN_VIDEO_PART_DURATION && frame.part.end - splitAt >= MIN_VIDEO_PART_DURATION;
  const edit = (patch: Omit<VideoClipEdit, 'fileName'>) => {
    if (clip) void perform(() => onEdit(slide.index, { fileName: clip.fileName, ...patch }));
  };
  return <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100"><Film className="w-4 h-4 text-violet-500" /> Video · Slide {slide.index}</div>
    {!clip && <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{slide.hasPowerPointAnimation ? t("Slide có animation trong PowerPoint. Dùng nút bên dưới để PowerPoint kết xuất từ bản gốc trên Windows.") : t("Thêm video demo hoặc dùng MP4 đã xuất từ PowerPoint làm phần hình của slide.")}</p>}
    <input ref={input} type="file" accept=".mp4,.webm,.mov,.m4v,video/mp4,video/webm,video/quicktime" aria-label={t("Chọn video cho slide")} className="hidden" onChange={e => {
      const file = e.target.files?.[0]; e.target.value = '';
      if (!file) return;
      if (file.size > 150 * 1024 * 1024) { setError(t("Video tối đa 150 MB.")); return; }
      void perform(() => onUpload(slide.index, file));
    }} />
    {clip && <>
      <video key={clip.fileName} src={getSlideVideoUrl(project.id, slide)!} controls preload="metadata" muted={clip.muted} className="w-full aspect-video rounded-lg bg-black" aria-label={t("Video nguồn")} />
      <div className="text-xs text-slate-700 dark:text-slate-200 truncate" title={clip.originalName}>{clip.originalName}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400">{t("Đã giữ {0} / {1} · {2}×{3}", formatTimecode(getVideoClipDuration(clip)), formatTimecode(clip.duration), clip.width, clip.height)}</div>
      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={Boolean(clip.replacesSlide)} disabled={busy} onChange={e => edit({ replacesSlide: e.target.checked })} />{" " + t("Dùng video thay hình slide")}</label>
      <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300"><input type="checkbox" checked={pendingMuted ?? clip.muted} disabled={busy || !clip.hasAudio} onChange={e => { const muted = e.currentTarget.checked; setPendingMuted(muted); void perform(async () => { try { await onMute(slide.index, muted); } finally { setPendingMuted(null); } }); }} />{" " + t("Tắt âm thanh video")}{!clip.hasAudio ? t("(clip không có âm thanh)") : ''}</label>
    </>}
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={busy} onClick={() => input.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-violet-600 text-white text-xs font-medium hover:bg-violet-700 disabled:opacity-50">{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}{busy ? t('Đang xử lý…') : clip ? t('Thay video') : t('Thêm video')}</button>
      {!clip && project.originalFileName.toLowerCase().endsWith('.pptx') && <button type="button" className="studio-secondary text-xs" disabled={busy} onClick={() => void perform(() => onImportPowerPoint(slide.index))}>{t("Dùng animation PowerPoint")}</button>}
      {clip && <><button disabled={busy} onClick={() => onPreview(slide.index)} className="inline-flex items-center gap-1 px-2 py-1.5 text-xs text-violet-600 dark:text-violet-300"><Play className="w-3.5 h-3.5" />{" " + t("Xem trên timeline")}</button><button disabled={busy} aria-label={t("Gỡ video khỏi slide")} title={t("Gỡ video khỏi slide")} onClick={() => void perform(() => onRemove(slide.index))} className="p-1.5 rounded-md text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"><Trash2 className="w-3.5 h-3.5" /></button></>}
    </div>
    {clip && <div className="space-y-2 border-t border-slate-200 pt-3 dark:border-[#243044]">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="studio-secondary text-xs" disabled={busy || !canSplit} onClick={() => {
          if (!frame || !canSplit) return;
          edit({ parts: parts.flatMap((part, index) => index === frame.index
            ? [{ start: part.start, end: splitAt }, { start: splitAt, end: part.end }]
            : [part]) });
        }}><Scissors className="w-3.5 h-3.5" />{" " + t("Tách tại vạch thời gian")}</button>
        {clip.parts && <button type="button" className="studio-secondary text-xs" disabled={busy} onClick={() => edit({ parts: null })}>{t("Khôi phục toàn bộ")}</button>}
      </div>
      <p className="text-[11px] text-slate-500 dark:text-slate-400">{t("Đặt vạch trong đoạn tím để tách, hoặc nhập điểm đầu và cuối theo giây của video nguồn.")}</p>
      {parts.map((part, index) => {
        const offset = parts.slice(0, index).reduce((total, item) => total + item.end - item.start, 0);
        return <form key={`${clip.fileName}:${index}:${part.start}:${part.end}`} className="space-y-1 rounded border border-slate-200 p-2 dark:border-[#243044]" onSubmit={event => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const range = { start: Number(form.get('start')), end: Number(form.get('end')) };
          edit({ parts: parts.map((item, i) => i === index ? range : item) });
        }}>
          <div className="flex items-center justify-between text-xs">
            <button type="button" className="inline-flex items-center gap-1 text-violet-600 dark:text-violet-300" onClick={() => onPreview(slide.index, offset)}><Play className="w-3 h-3" />{" " + t("Đoạn") + " "}{index + 1}</button>
            <button type="button" disabled={busy || parts.length === 1} aria-label={t("Bỏ đoạn {0}", index + 1)} title={t("Bỏ đoạn này")} className="text-red-500 disabled:opacity-30" onClick={() => edit({ parts: parts.filter((_, i) => i !== index) })}><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <div className="grid grid-cols-2 gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <label>{t("Đầu (s)")}<input className="w-full rounded border border-slate-300 px-1.5 py-1 dark:border-[#2B384F]" type="number" name="start" min={parts[index - 1]?.end ?? 0} max={clip.duration} step="any" required defaultValue={Number(part.start.toFixed(3))} /></label>
            <label>{t("Cuối (s)")}<input className="w-full rounded border border-slate-300 px-1.5 py-1 dark:border-[#2B384F]" type="number" name="end" min={0} max={parts[index + 1]?.start ?? clip.duration} step="any" required defaultValue={Number(part.end.toFixed(3))} /></label>
          </div>
          <button type="submit" className="studio-secondary text-xs" disabled={busy}>{t("Lưu điểm cắt")}</button>
        </form>;
      })}
    </div>}
    {error && <p role="alert" className="text-xs text-red-500">{error}</p>}
    <p className="text-[10px] text-slate-400">{t("MP4, WebM, MOV · Tối đa 150 MB / 30 phút")}</p>
  </section>;
}
