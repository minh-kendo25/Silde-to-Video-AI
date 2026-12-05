import { useTranslation } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ProjectData, ProjectSummary } from '../types/project';
import { uploadPresentationFile } from '../services/api';

interface ImportDropzoneProps {
  isModal?: boolean;
  projects: ProjectSummary[];
  onClose?: () => void;
  onImported: (project: ProjectData) => void;
  onSelectProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
}

export function ImportDropzone({
  isModal = false,
  projects,
  onClose,
  onImported,
  onSelectProject,
  onDeleteProject,
}: ImportDropzoneProps) {
  const t = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [animate, setAnimate] = useState(false);

  useEffect(() => {
    if (isModal) chooseRef.current?.focus();
  }, [isModal]);

  async function handleFile(file: File) {
    setError(null);
    if (!/\.(pptx|pdf)$/i.test(file.name)) {
      setError(t("Vui lòng chọn tệp .pptx hoặc .pdf."));
      return;
    }

    setIsUploading(true);
    setProgress(3);
    setStageLabel(t("Đang tải tệp…"));

    try {
      const project = await uploadPresentationFile(file, animate, (pct, msg) => {
        setProgress(pct);
        setStageLabel(msg);
      });
      setProgress(100);
      setStageLabel(t("Hoàn tất trích xuất slide!"));
      onImported(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Không thể đọc tệp."));
    } finally {
      setIsUploading(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setIsDragging(false);
    if (isUploading) return;
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  }

  const content = (
    <div className="w-full max-w-2xl mx-auto">
      <div className="border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] rounded-xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-[#243044] flex items-center justify-between gap-4">
          <div>
            <h1 id="import-title" className="text-xl font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {isModal ? t("Nhập tài liệu mới") : t("Tạo video từ PowerPoint hoặc PDF")}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">{t("Thêm tài liệu để viết lời đọc, xem thử và tải video MP4.")}</p>
          </div>
          {isModal && onClose && (
            <button
              type="button"
              aria-label={t("Đóng cửa sổ nhập tài liệu")}
              onClick={onClose}
              disabled={isUploading}
              className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isUploading) setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
              isDragging
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
                : 'border-slate-300 dark:border-[#2B384F] hover:border-blue-400 dark:hover:border-blue-500/60 bg-slate-50/60 dark:bg-[#0E1420]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".pptx,.pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/pdf"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = '';
              }}
            />

            {isUploading ? (
              <div className="max-w-sm mx-auto space-y-3" role="status" aria-live="polite">
                <Loader2 className="w-8 h-8 text-blue-500 animate-spin mx-auto" />
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {t(stageLabel)}
                </div>
                <div role="progressbar" aria-label={t("Đang nhập tài liệu")} aria-valuenow={progress} className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-300"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
                  {progress}%
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="w-12 h-12 rounded-lg bg-blue-600/10 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                  <Upload className="w-6 h-6" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t("Kéo thả tệp .pptx hoặc .pdf")}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{t("Tối đa 200 MB. Nhập Speaker Notes nếu có trong PowerPoint.")}</p>
                </div>
                <div className="pt-1">
                  <button ref={chooseRef} type="button" className="studio-primary" onClick={() => inputRef.current?.click()}>{t("Chọn tệp PowerPoint hoặc PDF")}</button>
                </div>
              </div>
            )}
          </div>
          <details className="mt-4 text-sm text-slate-600 dark:text-slate-300">
            <summary className="cursor-pointer">{t("Tùy chọn nhập PowerPoint")}</summary>
            <label className="mt-2 flex items-start gap-2">
              <input type="checkbox" className="mt-1" checked={animate} disabled={isUploading} onChange={event => setAnimate(event.target.checked)} />
              <span>{t("Tách đối tượng để tạo hiệu ứng mới. Mặc định app giữ hình slide.")}</span>
            </label>
          </details>

          {error && (
            <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Recent local workspace projects */}
          {projects.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#243044]">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">{t("Dự án đã lưu gần đây ({0})", projects.length)}</div>
              <div className="divide-y divide-slate-100 dark:divide-[#1E293B] border border-slate-200 dark:border-[#243044] rounded-lg overflow-hidden">
                {projects.slice(0, 6).map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-white dark:bg-[#0E1420] hover:bg-slate-50 dark:hover:bg-[#161F30] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectProject(p.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate" title={p.name}>
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 font-mono-tabular">
                        <span>{p.slideCount} slide</span>
                        <span>·</span>
                        <span>{t("{0} ghi chú", p.notesCount)}</span>
                        <span>·</span>
                        <span>{p.readyAudioCount} audio</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      title={t("Xóa dự án này")}
                      aria-label={t("Xóa dự án {0}", p.name)}
                      className="p-1.5 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="import-title" onKeyDown={event => { if (event.key === 'Escape' && !isUploading) onClose?.(); }} className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
        {content}
      </div>
    );
  }

  return (
    <div className="flex-1 flex items-center justify-center p-6 overflow-y-auto bg-slate-50 dark:bg-[#0B0F17]">
      {content}
    </div>
  );
}
