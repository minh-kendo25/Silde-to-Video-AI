import { useRef, useState } from 'react';
import {
  AlertCircle,
  Clock,
  FileText,
  Film,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { ProjectData, ProjectSummary } from '../types/project';
import { uploadPptxFile } from '../services/api';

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
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File) {
    setError(null);
    if (!file.name.toLowerCase().endsWith('.pptx')) {
      setError('Vui lòng chọn tệp PowerPoint có định dạng .pptx');
      return;
    }

    setIsUploading(true);
    setProgress(3);
    setStageLabel('Đang tải tệp PowerPoint lên máy chủ...');

    try {
      const project = await uploadPptxFile(file, (pct, msg) => {
        setProgress(pct);
        setStageLabel(msg);
      });
      setProgress(100);
      setStageLabel('Hoàn tất trích xuất slide!');
      onImported(project);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể phân tích tệp PPTX.');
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
            <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              {isModal ? 'Nhập bài thuyết trình mới' : 'Bắt đầu với Slide to Video AI'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Tải tệp PowerPoint (.pptx) để tự động trích xuất slide, đọc Speaker Notes, tạo giọng đọc AI và xuất video MP4.
            </p>
          </div>
          {isModal && onClose && (
            <button
              type="button"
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
            onClick={() => !isUploading && inputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-10 text-center transition-colors cursor-pointer ${
              isDragging
                ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-500/10'
                : 'border-slate-300 dark:border-[#2B384F] hover:border-blue-400 dark:hover:border-blue-500/60 bg-slate-50/60 dark:bg-[#0E1420]'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFile(file);
                e.target.value = '';
              }}
            />

            {isUploading ? (
              <div className="max-w-sm mx-auto space-y-3">
                <Loader2 className="w-8 h-8 text-blue-500 animate-spin mx-auto" />
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {stageLabel}
                </div>
                <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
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
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kéo thả tệp .pptx vào đây hoặc nhấn để chọn từ máy tính
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Hỗ trợ tệp PowerPoint (.pptx) tối đa 150MB · Tự động giữ tỷ lệ khung hình & trích xuất đúng thứ tự Speaker Notes
                  </p>
                </div>
                <div className="pt-1">
                  <span className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-semibold bg-blue-600 text-white hover:bg-blue-500 transition-colors">
                    Chọn file PowerPoint (.pptx)
                  </span>
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="mt-4 flex items-start gap-2.5 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Workflow quick overview (clean unboxed 3-step strip) */}
          {!isModal && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#243044] grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-blue-500" />
                  <span>01. Trích xuất chính xác</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                  Đọc toàn bộ slide và Speaker Notes đúng thứ tự gốc, cho phép chỉnh sửa trực tiếp.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-blue-500" />
                  <span>02. Giọng đọc AI từng slide</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                  Tạo file slide_001.wav riêng biệt bằng Gemini TTS, hỗ trợ tiếng Việt & đa ngôn ngữ.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-blue-500" />
                  <span>03. Đồng bộ & Xuất MP4</span>
                </div>
                <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                  Tự động khớp thời lượng slide theo audio, thêm chuyển cảnh và xuất MP4 720p/1080p/4K.
                </p>
              </div>
            </div>
          )}

          {/* Recent local workspace projects */}
          {projects.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-[#243044]">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5">
                Dự án đã lưu gần đây ({projects.length})
              </div>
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
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5 font-mono-tabular">
                        <span>{p.slideCount} slide</span>
                        <span>·</span>
                        <span>{p.notesCount} ghi chú</span>
                        <span>·</span>
                        <span>{p.readyAudioCount} audio</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      title="Xóa dự án này"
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
      <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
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
