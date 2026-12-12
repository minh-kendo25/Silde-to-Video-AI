import { useTranslation } from '../i18n';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  X,
} from 'lucide-react';
import {
  MOTION_PRESET_OPTIONS,
  formatTimecode,
  getTimelineTotalDuration,
  type ExportJobStatus,
  type ProjectData,
  type VideoResolution,
  type VideoSettings,
} from '../types/project';
import {
  getExportVideoUrl,
  startFullExportApi,
  subscribeExportJobStream,
} from '../services/api';

interface ExportModalProps {
  onBeforeExport: () => Promise<void>;
  project: ProjectData;
  advanced: boolean;
  initialJob?: ExportJobStatus | null;
  onRememberJob: (job: ExportJobStatus) => void;
  onClose: () => void;
  onSaveSettings: (settings: VideoSettings) => void;
  onExportFinished: () => void;
}

export function ResolutionPicker({ resolution, advanced, isExporting, onChange }: {
  resolution: VideoResolution;
  advanced: boolean;
  isExporting: boolean;
  onChange: (value: VideoResolution) => void;
}) {
  const t = useTranslation();
  return <div className="sm:col-span-2 space-y-1.5">
    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">{t("Chất lượng hình ảnh")}</label>
    <div className="grid grid-cols-3 gap-2">
      {(
        [
          { id: '720p', title: '720p HD', sub: '1280 × 720' },
          { id: '1080p', title: '1080p Full HD', sub: '1920 × 1080' },
          { id: '4k', title: '4K Ultra HD', sub: '3840 × 2160' },
        ] as { id: VideoResolution; title: string; sub: string }[]
      ).map((res) => (
        <button
          key={res.id}
          type="button"
          disabled={isExporting}
          aria-pressed={resolution === res.id}
          onClick={() => onChange(res.id)}
          className={`p-2.5 rounded-lg border text-left transition-colors ${
            resolution === res.id
              ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
              : 'border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#3A4D6D]'
          }`}
        >
          <div className="text-xs font-semibold">{res.title}</div>
          <div className="font-mono-tabular text-[11px] opacity-75 mt-0.5">
            {advanced ? res.sub : res.id === '1080p' ? t("Khuyên dùng") : res.id === '720p' ? t("File nhỏ hơn") : t("Hình nét hơn")}
          </div>
        </button>
      ))}
    </div>
  </div>;
}

export function ExportModal({
  onBeforeExport,
  project,
  advanced,
  initialJob = null,
  onRememberJob,
  onClose,
  onSaveSettings,
  onExportFinished,
}: ExportModalProps) {
  const t = useTranslation();
  const [settings, setSettings] = useState<VideoSettings>(project.videoSettings);
  const [job, setJob] = useState<ExportJobStatus | null>(initialJob);
  const [startError, setStartError] = useState<string | null>(null);
  const [isStarting, setStarting] = useState(false);
  const jobId = job?.id;
  const jobRunning = job?.status === 'queued' || job?.status === 'running';

  useEffect(() => {
    if (!jobId || !jobRunning) return;
    return subscribeExportJobStream(project.id, jobId, updated => {
      setJob(updated);
      onRememberJob(updated);
      if (updated.status === 'completed') onExportFinished();
    }, setStartError);
  }, [jobId, jobRunning, project.id, onRememberJob, onExportFinished]);

  const totalDuration = getTimelineTotalDuration(project.slides, settings);
  const readyAudioCount = project.slides.filter((s) => Boolean(s.audioFile)).length;
  const staleAudioCount = project.slides.filter((s) => s.audioStatus === 'stale').length;
  const isExporting = isStarting || jobRunning;

  function updateField<K extends keyof VideoSettings>(key: K, value: VideoSettings[K]) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    onSaveSettings(next);
  }

  async function handleStartExport() {
    if (isStarting) return;
    setStarting(true);
    setStartError(null);
    try {
      await onBeforeExport();
      const created = await startFullExportApi(project.id, settings);
      setJob(created);
      onRememberJob(created);
    } catch (err) {
      setStartError(err instanceof Error ? err.message : t("Không thể bắt đầu xuất video."));
    } finally {
      setStarting(false);
    }
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="export-title" onKeyDown={event => { if (event.key === 'Escape') onClose(); }} className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-xl border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <Film className="w-4 h-4 text-blue-500" />
            <h2 id="export-title" className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {job?.type === 'slide'
                ? t("Xuất Video MP4 — Slide {0}", job.slideIndex)
                : t("Xuất Video Thuyết Trình (MP4)")}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("Đóng cửa sổ xuất MP4")}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1 min-h-0">
          {/* Summary line */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-[#243044] text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
            <span>{t("{0} slide · {1} có lời đọc", project.slides.length, readyAudioCount)}</span>
            <span>{t("Thời lượng dự kiến: {0}", formatTimecode(totalDuration))}</span>
          </div>

          {staleAudioCount > 0 && !isExporting && job?.status !== 'completed' && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t("Có {0} slide đã chỉnh sửa Speaker Notes nhưng chưa tạo lại audio. Bạn vẫn có thể xuất ngay với audio hiện có hoặc cập nhật audio trước.", staleAudioCount)}</span>
            </div>
          )}

          {/* Export Settings Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Resolution */}
            <ResolutionPicker resolution={settings.resolution} advanced={advanced} isExporting={isExporting} onChange={value => updateField('resolution', value)} />

            {/* Read-only summary of current studio motion/transition settings */}
            {advanced && <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-[#243044] bg-slate-50/70 dark:bg-[#0B0F17] text-[11px] text-slate-500 dark:text-slate-400">
              <span>{t("Hoạt ảnh:")}{' '}
                <strong className="text-slate-700 dark:text-slate-200">
                  {t(MOTION_PRESET_OPTIONS.find(m => m.id === (settings.motionPreset || 'smooth'))?.label || '')}
                </strong>
                {' · '}{t("Chuyển cảnh:")}{' '}
                <strong className="text-slate-700 dark:text-slate-200 capitalize">
                  {settings.transition}
                </strong>
              </span>
            </div>}
          </div>

          {/* Progress / Result Area */}
          {startError && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{startError}</span>
            </div>
          )}

          {job && (
            <div className="rounded-lg border border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#0B0F17] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-800 dark:text-slate-200 flex items-center gap-2">
                  {isExporting && <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />}
                  {job.status === 'completed' && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  )}
                  {job.status === 'error' && <AlertCircle className="w-4 h-4 text-red-500" />}
                  <span>{t(job.message)}</span>
                </span>
                <span className="font-mono-tabular font-semibold text-slate-700 dark:text-slate-300">
                  {job.progress}%
                </span>
              </div>

              <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    job.status === 'error'
                      ? 'bg-red-500'
                      : job.status === 'completed'
                        ? 'bg-emerald-500'
                        : 'bg-blue-600'
                  }`}
                  style={{ width: `${job.progress}%` }}
                />
              </div>

              {job.status === 'error' && job.error && (
                <p className="text-xs text-red-600 dark:text-red-400">{job.error}</p>
              )}

              {job.status === 'completed' && job.outputFile && (
                <div className="space-y-3 pt-1">
                  <video
                    controls
                    src={getExportVideoUrl(project.id, job.outputFile)}
                    className="w-full max-h-56 rounded-md border border-slate-200 dark:border-[#243044] bg-black"
                  />
                  <a
                    href={getExportVideoUrl(project.id, job.outputFile, true)}
                    download={job.outputFile}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>{t("Tải xuống {0}", job.outputFile)}</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Previous export download shortcut if exists and no current job */}
          {!job && project.lastExportFile && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#0B0F17] text-xs">
              <div className="min-w-0">
                <div className="font-medium text-slate-800 dark:text-slate-200 truncate" title={project.lastExportFile}>{t("Bản xuất gần nhất: {0}", project.lastExportFile)}</div>
                <div className="text-[11px] text-slate-500 font-mono-tabular">{t("Độ phân giải:")}{project.lastExportResolution || '1080p'}
                </div>
              </div>
              <a
                href={getExportVideoUrl(project.id, project.lastExportFile, true)}
                download={project.lastExportFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t("Tải lại")}</span>
              </a>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#243044] bg-slate-50/70 dark:bg-[#0E1420] flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42]"
          >{t("Đóng")}</button>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleStartExport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t("Đang xuất MP4...")}</span>
              </>
            ) : (
              <>
                <Film className="w-3.5 h-3.5" />
                <span>{job?.status === 'completed' ? t("Xuất lại MP4") : t("Xuất MP4")}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
