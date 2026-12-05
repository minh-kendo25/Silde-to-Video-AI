import { useTranslation } from '../i18n';
import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CircleDashed,
  FileWarning,
  Loader2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  formatTimecode,
  getSlideEffectiveDuration,
  getVideoClipDuration,
  type ProjectData,
  type SlideItem,
} from '../types/project';
import { getSlideImageUrl } from '../services/api';

type SlideFilter = 'all' | 'has_notes' | 'missing_audio' | 'stale';

interface SlideListPanelProps {
  project: ProjectData;
  selectedIndex: number;
  generatingIndices: Set<number>;
  onSelectSlide: (index: number) => void;
  onDeleteSlide: (index: number) => void;
  deletingDisabled: boolean;
  onRetryAudio: (index: number) => void;
}

export function SlideListPanel({
  project,
  selectedIndex,
  generatingIndices,
  onSelectSlide,
  onDeleteSlide,
  deletingDisabled,
  onRetryAudio,
}: SlideListPanelProps) {
  const t = useTranslation();
  const [filter, setFilter] = useState<SlideFilter>('all');

  const stats = useMemo(() => {
    const total = project.slides.length;
    const withNotes = project.slides.filter((s) => s.notes.trim().length > 0).length;
    const readyAudio = project.slides.filter((s) => s.audioStatus === 'ready').length;
    const staleCount = project.slides.filter((s) => s.audioStatus === 'stale').length;
    return { total, withNotes, readyAudio, staleCount };
  }, [project.slides]);

  const filteredSlides = useMemo(() => {
    return project.slides.filter((slide) => {
      if (filter === 'has_notes') return slide.notes.trim().length > 0;
      if (filter === 'missing_audio')
        return slide.audioStatus === 'idle' || slide.audioStatus === 'error';
      if (filter === 'stale') return slide.audioStatus === 'stale';
      return true;
    });
  }, [project.slides, filter]);

  function renderAudioStatus(slide: SlideItem, isGenerating: boolean) {
    if (isGenerating || slide.audioStatus === 'generating') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400">
          <Loader2 className="w-3 h-3 animate-spin" />
          <span>{t("Đang tạo...")}</span>
        </span>
      );
    }
    if (slide.audioStatus === 'ready') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="w-3 h-3" />
          <span>{t("Đã có giọng")}</span>
        </span>
      );
    }
    if (slide.audioStatus === 'stale') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
          <FileWarning className="w-3 h-3" />
          <span>{t("Cần tạo lại giọng")}</span>
        </span>
      );
    }
    if (slide.audioStatus === 'error') {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
          <AlertTriangle className="w-3 h-3" />
          <span>{t("Lỗi tạo giọng")}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
        <CircleDashed className="w-3 h-3" />
        <span>{slide.notes.trim() ? t("Chưa có giọng") : t("Chưa có lời đọc")}</span>
      </span>
    );
  }

  return (
    <aside aria-label={t("Danh sách slide")} className="w-[244px] shrink-0 border-r border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex flex-col min-h-0">
      {/* Header summary */}
      <div className="px-3.5 py-3 border-b border-slate-200 dark:border-[#243044] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Slide
          </h2>
          <div className="text-[10px] whitespace-nowrap text-slate-500 dark:text-slate-400 font-mono-tabular">
            <span>{stats.total} slide</span>
            <span className="mx-1">·</span>
            <span>{t("{0} ghi chú", stats.withNotes)}</span>
          </div>
        </div>

        {/* Clean segmented filter tabs */}
        <div className="flex flex-wrap gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] text-[11px]">
          {(
            [
              { id: 'all', label: t("Tất cả") },
              { id: 'has_notes', label: t("Có lời") },
              { id: 'missing_audio', label: t("Thiếu giọng") },
              { id: 'stale', label: t("Lời đã sửa") },
            ] as { id: SlideFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              title={tab.label}
              aria-pressed={filter === tab.id}
              onClick={() => setFilter(tab.id)}
              className={`flex-1 whitespace-nowrap px-1.5 py-1 rounded text-center font-medium transition-colors ${
                filter === tab.id
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable slide thumbnails */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {filteredSlides.length === 0 ? (
          <div className="py-10 px-4 text-center text-xs text-slate-400 dark:text-slate-500">{t("Không có slide nào khớp bộ lọc hiện tại.")}</div>
        ) : (
          filteredSlides.map((slide) => {
            const position = project.slides.findIndex(item => item.id === slide.id) + 1;
            const label = slide.title || `Slide ${position}`;
            const isSelected = slide.index === selectedIndex;
            const isGenerating = generatingIndices.has(slide.index);
            const effectiveDuration = getSlideEffectiveDuration(slide, project.videoSettings);

            return (
              <div
                key={slide.id}
                onClick={() => onSelectSlide(slide.index)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onSelectSlide(slide.index);
                  }
                }}
                className={`group rounded-lg border p-2 transition-colors cursor-pointer ${
                  isSelected
                    ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
                    : 'border-slate-200 dark:border-[#212C3F] bg-slate-50/40 dark:bg-[#0E1420] hover:border-slate-300 dark:hover:border-[#32425D]'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {/* Slide index number */}
                  <span
                    className={`font-mono-tabular text-[11px] font-semibold w-5 pt-0.5 shrink-0 ${
                      isSelected
                        ? 'text-blue-600 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {String(position).padStart(2, '0')}
                  </span>

                  <div className="flex-1 min-w-0 space-y-1.5">
                    {/* Slide thumbnail maintaining original aspect ratio */}
                    <div
                      className="w-full rounded overflow-hidden border border-slate-200 dark:border-[#243044] bg-slate-900 relative"
                      style={{
                        aspectRatio: `${project.slideWidth} / ${project.slideHeight}`,
                      }}
                    >
                      <img
                        src={getSlideImageUrl(project.id, slide)}
                        alt={`Slide ${position}: ${label}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        className="w-full h-full object-contain bg-black"
                      />
                    </div>

                    {/* Title & status row */}
                    <div className="flex items-center gap-1">
                      <div className="min-w-0 flex-1 truncate text-[11px] font-medium text-slate-800 dark:text-slate-200" title={label}>
                        {label}
                      </div>
                      <button type="button" aria-label={t("Xóa slide {0}", position)} title={project.slides.length === 1 ? t("Dự án cần giữ ít nhất một slide.") : t("Xóa slide và lời đọc")} disabled={deletingDisabled || project.slides.length === 1} onClick={event => { event.stopPropagation(); onDeleteSlide(slide.index); }} className="shrink-0 rounded p-1 text-slate-500 hover:bg-rose-500/10 hover:text-rose-600 disabled:opacity-40 dark:text-slate-300 dark:hover:text-rose-400">
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      {renderAudioStatus(slide, isGenerating)}
                      <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                        {slide.audioDuration
                          ? formatTimecode(slide.audioDuration)
                          : formatTimecode(effectiveDuration)}
                      </span>
                    </div>

                    {slide.videoClip && <div className="text-[10px] text-violet-600 dark:text-violet-300">Video · {formatTimecode(getVideoClipDuration(slide.videoClip))}</div>}
                    {slide.audioStatus === 'error' && !isGenerating && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRetryAudio(slide.index);
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-red-600 dark:text-red-400 hover:underline"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{t("Thử tạo lại audio")}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom compact summary */}
      <div className="px-3.5 py-2 border-t border-slate-200 dark:border-[#243044] text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between font-mono-tabular">
        <span>{t("Đã có giọng: {0}/{1} slide", stats.readyAudio, stats.total)}</span>
        {stats.staleCount > 0 && (
          <span className="text-amber-600 dark:text-amber-400">{t("{0} cần cập nhật", stats.staleCount)}</span>
        )}
      </div>
    </aside>
  );
}
