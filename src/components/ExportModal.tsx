import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Loader2,
  X,
} from 'lucide-react';
import {
  formatTimecode,
  getTimelineTotalDuration,
  type ExportJobStatus,
  type ProjectData,
  type TransitionType,
  type VideoResolution,
  type VideoSettings,
} from '../types/project';
import {
  getExportVideoUrl,
  startFullExportApi,
  subscribeExportJobStream,
} from '../services/api';

interface ExportModalProps {
  project: ProjectData;
  initialJob?: ExportJobStatus | null;
  onClose: () => void;
  onSaveSettings: (settings: VideoSettings) => void;
  onExportFinished: () => void;
}

export function ExportModal({
  project,
  initialJob = null,
  onClose,
  onSaveSettings,
  onExportFinished,
}: ExportModalProps) {
  const [settings, setSettings] = useState<VideoSettings>(project.videoSettings);
  const [job, setJob] = useState<ExportJobStatus | null>(initialJob);
  const [startError, setStartError] = useState<string | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (initialJob && (initialJob.status === 'queued' || initialJob.status === 'running')) {
      unsubRef.current?.();
      unsubRef.current = subscribeExportJobStream(
        project.id,
        initialJob.id,
        (updated) => {
          setJob(updated);
          if (updated.status === 'completed') {
            onExportFinished();
          }
        },
        (err) => setStartError(err)
      );
    }
    return () => {
      unsubRef.current?.();
    };
  }, [initialJob, project.id, onExportFinished]);

  const totalDuration = getTimelineTotalDuration(project.slides, settings);
  const readyAudioCount = project.slides.filter((s) => Boolean(s.audioFile)).length;
  const staleAudioCount = project.slides.filter((s) => s.audioStatus === 'stale').length;
  const isExporting = job?.status === 'queued' || job?.status === 'running';

  function updateField<K extends keyof VideoSettings>(key: K, value: VideoSettings[K]) {
    const next = { ...settings, [key]: value };
    setSettings(next);
    onSaveSettings(next);
  }

  async function handleStartExport() {
    setStartError(null);
    try {
      const created = await startFullExportApi(project.id, settings);
      setJob(created);
      unsubRef.current?.();
      unsubRef.current = subscribeExportJobStream(
        project.id,
        created.id,
        (updated) => {
          setJob(updated);
          if (updated.status === 'completed') {
            onExportFinished();
          }
        },
        (err) => setStartError(err)
      );
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Không thể bắt đầu xuất video.');
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-xl rounded-xl border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Film className="w-4 h-4 text-blue-500" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {job?.type === 'slide'
                ? `Xuất Video MP4 — Slide ${job.slideIndex}`
                : 'Xuất Video Thuyết Trình (MP4)'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Summary line */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-slate-200 dark:border-[#243044] text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
            <span>
              {project.slides.length} slide · {readyAudioCount} có audio
            </span>
            <span>Thời lượng dự kiến: {formatTimecode(totalDuration)}</span>
          </div>

          {staleAudioCount > 0 && !isExporting && job?.status !== 'completed' && (
            <div className="flex items-start gap-2 p-3 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Có {staleAudioCount} slide đã chỉnh sửa Speaker Notes nhưng chưa tạo lại audio. Bạn vẫn có thể xuất ngay với audio hiện có hoặc cập nhật audio trước.
              </span>
            </div>
          )}

          {/* Export Settings Form */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Resolution */}
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Độ phân giải Video (H.264 MP4 + AAC)
              </label>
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
                    onClick={() => updateField('resolution', res.id)}
                    className={`p-2.5 rounded-lg border text-left transition-colors ${
                      settings.resolution === res.id
                        ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#3A4D6D]'
                    }`}
                  >
                    <div className="text-xs font-semibold">{res.title}</div>
                    <div className="font-mono-tabular text-[11px] opacity-75 mt-0.5">
                      {res.sub}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Transition */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Hiệu ứng chuyển cảnh
              </label>
              <select
                disabled={isExporting}
                value={settings.transition}
                onChange={(e) => updateField('transition', e.target.value as TransitionType)}
                className="w-full rounded-md border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              >
                <option value="none">None (Không hiệu ứng)</option>
                <option value="fade">Fade (Mờ dần)</option>
                <option value="slide">Slide (Trượt ngang)</option>
                <option value="dissolve">Dissolve (Hòa tan)</option>
              </select>
            </div>

            {/* Transition Duration */}
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  Thời gian chuyển cảnh
                </span>
                <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                  {settings.transitionDuration.toFixed(1)}s
                </span>
              </div>
              <input
                type="range"
                disabled={isExporting || settings.transition === 'none'}
                min={0.2}
                max={1.5}
                step={0.1}
                value={settings.transitionDuration}
                onChange={(e) =>
                  updateField('transitionDuration', parseFloat(e.target.value))
                }
                className="w-full h-1.5 accent-blue-600 cursor-pointer mt-2"
              />
            </div>

            {/* Pre-delay */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Thời gian chờ trước mỗi slide (giây)
              </label>
              <input
                type="number"
                disabled={isExporting}
                min={0}
                max={5}
                step={0.1}
                value={settings.preDelay}
                onChange={(e) =>
                  updateField(
                    'preDelay',
                    Math.min(5, Math.max(0, parseFloat(e.target.value) || 0))
                  )
                }
                className="w-full rounded-md border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-3 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Post-delay */}
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Thời gian chờ sau mỗi slide (giây)
              </label>
              <input
                type="number"
                disabled={isExporting}
                min={0}
                max={5}
                step={0.1}
                value={settings.postDelay}
                onChange={(e) =>
                  updateField(
                    'postDelay',
                    Math.min(5, Math.max(0, parseFloat(e.target.value) || 0))
                  )
                }
                className="w-full rounded-md border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-3 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            {/* Silent slide default duration */}
            <div className="sm:col-span-2 space-y-1.5">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Thời lượng mặc định cho slide không có audio (giây)
              </label>
              <input
                type="number"
                disabled={isExporting}
                min={1}
                max={30}
                step={0.5}
                value={settings.silentSlideDuration}
                onChange={(e) =>
                  updateField(
                    'silentSlideDuration',
                    Math.min(30, Math.max(1, parseFloat(e.target.value) || 4))
                  )
                }
                className="w-full rounded-md border border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] px-3 py-1.5 text-xs font-mono-tabular text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>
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
                  <span>{job.message}</span>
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
                    <span>Tải xuống {job.outputFile}</span>
                  </a>
                </div>
              )}
            </div>
          )}

          {/* Previous export download shortcut if exists and no current job */}
          {!job && project.lastExportFile && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#0B0F17] text-xs">
              <div className="min-w-0">
                <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                  Bản xuất gần nhất: {project.lastExportFile}
                </div>
                <div className="text-[11px] text-slate-500 font-mono-tabular">
                  Độ phân giải: {project.lastExportResolution || '1080p'}
                </div>
              </div>
              <a
                href={getExportVideoUrl(project.id, project.lastExportFile, true)}
                download={project.lastExportFile}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải lại</span>
              </a>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#243044] bg-slate-50/70 dark:bg-[#0E1420] flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42]"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={isExporting}
            onClick={handleStartExport}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            {isExporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Đang xuất MP4...</span>
              </>
            ) : (
              <>
                <Film className="w-3.5 h-3.5" />
                <span>Bắt đầu xuất Video MP4</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
