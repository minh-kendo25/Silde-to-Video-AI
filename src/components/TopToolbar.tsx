import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Download,
  FileArchive,
  FileAudio,
  Film,
  FolderOpen,
  Layers,
  Loader2,
  Moon,
  Play,
  Sparkles,
  Sun,
  Upload,
  Volume2,
} from 'lucide-react';
import type { ProjectData, ProjectSummary, SlideItem } from '../types/project';
import { getAudioZipDownloadUrl, getSlideAudioUrl } from '../services/api';

interface TopToolbarProps {
  project: ProjectData | null;
  projects: ProjectSummary[];
  selectedSlide: SlideItem | null;
  previewMode: 'slide' | 'video';
  isDark: boolean;
  isGeneratingSlide: boolean;
  batchState: {
    active: boolean;
    completed: number;
    total: number;
  };
  onToggleTheme: () => void;
  onOpenImport: () => void;
  onSelectProject: (projectId: string) => void;
  onGenerateCurrentAudio: () => void;
  onGenerateAllAudio: (mode: 'pending' | 'all') => void;
  onTogglePreviewMode: () => void;
  onOpenExport: () => void;
}

export function TopToolbar({
  project,
  projects,
  selectedSlide,
  previewMode,
  isDark,
  isGeneratingSlide,
  batchState,
  onToggleTheme,
  onOpenImport,
  onSelectProject,
  onGenerateCurrentAudio,
  onGenerateAllAudio,
  onTogglePreviewMode,
  onOpenExport,
}: TopToolbarProps) {
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const [showBatchMenu, setShowBatchMenu] = useState(false);
  const [showProjectsMenu, setShowProjectsMenu] = useState(false);

  const downloadRef = useRef<HTMLDivElement>(null);
  const batchRef = useRef<HTMLDivElement>(null);
  const projectsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (downloadRef.current && !downloadRef.current.contains(e.target as Node)) {
        setShowDownloadMenu(false);
      }
      if (batchRef.current && !batchRef.current.contains(e.target as Node)) {
        setShowBatchMenu(false);
      }
      if (projectsRef.current && !projectsRef.current.contains(e.target as Node)) {
        setShowProjectsMenu(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const readyAudioCount = project
    ? project.slides.filter((s) => Boolean(s.audioFile)).length
    : 0;
  const pendingAudioCount = project
    ? project.slides.filter(
        (s) =>
          s.notes.trim().length > 0 &&
          (s.audioStatus === 'idle' || s.audioStatus === 'stale' || s.audioStatus === 'error')
      ).length
    : 0;
  const canGenerateCurrent = Boolean(
    project && selectedSlide && selectedSlide.notes.trim().length > 0 && !isGeneratingSlide && !batchState.active
  );
  const currentAudioDownloadUrl =
    project && selectedSlide ? getSlideAudioUrl(project.id, selectedSlide, true) : null;

  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] px-4 flex items-center justify-between gap-4 z-30">
      {/* Left: Brand + Project Switcher */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
            <Film className="w-4 h-4" />
          </div>
          <span className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Slide to Video AI
          </span>
        </div>

        {project && (
          <>
            <span className="text-slate-300 dark:text-slate-700 select-none">/</span>
            <div className="relative min-w-0" ref={projectsRef}>
              <button
                type="button"
                onClick={() => setShowProjectsMenu((v) => !v)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232] transition-colors max-w-[220px]"
                title={project.name}
              >
                <span className="truncate">{project.name}</span>
                <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              </button>

              {showProjectsMenu && (
                <div className="absolute left-0 top-full mt-1.5 w-72 rounded-lg border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#161E2E] shadow-xl py-1.5 z-50">
                  <div className="px-3 py-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-[#243044]">
                    Dự án đã lưu cục bộ ({projects.length})
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1">
                    {projects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setShowProjectsMenu(false);
                          if (p.id !== project.id) onSelectProject(p.id);
                        }}
                        className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition-colors ${
                          p.id === project.id
                            ? 'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 font-semibold'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B]'
                        }`}
                      >
                        <span className="truncate">{p.name}</span>
                        <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {p.readyAudioCount}/{p.slideCount}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="border-t border-slate-100 dark:border-[#243044] pt-1 px-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowProjectsMenu(false);
                        onOpenImport();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Nhập bài thuyết trình mới (.pptx)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Center / Right: Primary Studio Actions */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
        <button
          type="button"
          onClick={onOpenImport}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42] transition-colors whitespace-nowrap shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import PPTX</span>
        </button>

        <button
          type="button"
          onClick={onGenerateCurrentAudio}
          disabled={!canGenerateCurrent}
          title={
            !selectedSlide?.notes.trim()
              ? 'Slide hiện tại chưa có Speaker Notes'
              : 'Tạo audio AI cho slide đang chọn'
          }
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          {isGeneratingSlide ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
          ) : (
            <Volume2 className="w-3.5 h-3.5" />
          )}
          <span>Tạo Audio</span>
        </button>

        {/* Generate All Audio dropdown */}
        <div className="relative shrink-0" ref={batchRef}>
          <button
            type="button"
            disabled={!project || batchState.active}
            onClick={() => setShowBatchMenu((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            {batchState.active ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            )}
            <span>
              {batchState.active
                ? `Đang tạo (${batchState.completed}/${batchState.total})`
                : 'Tạo tất cả Audio'}
            </span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {showBatchMenu && project && (
            <div className="absolute right-0 top-full mt-1.5 w-64 rounded-lg border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#161E2E] shadow-xl py-1.5 z-50">
              <button
                type="button"
                disabled={pendingAudioCount === 0}
                onClick={() => {
                  setShowBatchMenu(false);
                  onGenerateAllAudio('pending');
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-45 disabled:cursor-not-allowed flex items-center justify-between gap-2"
              >
                <span>Chỉ tạo slide chưa có / cần cập nhật</span>
                <span className="font-mono-tabular text-[11px] text-blue-600 dark:text-blue-400">
                  {pendingAudioCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowBatchMenu(false);
                  onGenerateAllAudio('all');
                }}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center justify-between gap-2"
              >
                <span>Tạo lại toàn bộ slide có ghi chú</span>
                <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
                  {project.slides.filter((s) => s.notes.trim().length > 0).length}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Download Audio dropdown */}
        <div className="relative shrink-0" ref={downloadRef}>
          <button
            type="button"
            disabled={!project || readyAudioCount === 0}
            onClick={() => setShowDownloadMenu((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Tải Audio</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {showDownloadMenu && project && (
            <div className="absolute right-0 top-full mt-1.5 w-60 rounded-lg border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#161E2E] shadow-xl py-1.5 z-50">
              {currentAudioDownloadUrl && selectedSlide ? (
                <a
                  href={currentAudioDownloadUrl}
                  download={selectedSlide.audioFile}
                  onClick={() => setShowDownloadMenu(false)}
                  className="w-full px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center gap-2"
                >
                  <FileAudio className="w-3.5 h-3.5 text-slate-400" />
                  <span>Tải riêng {selectedSlide.audioFile}</span>
                </a>
              ) : (
                <div className="px-3 py-2 text-xs text-slate-400 dark:text-slate-500">
                  Slide đang chọn chưa có file WAV
                </div>
              )}
              <a
                href={getAudioZipDownloadUrl(project.id)}
                download
                onClick={() => setShowDownloadMenu(false)}
                className="w-full px-3 py-2 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] flex items-center justify-between gap-2 border-t border-slate-100 dark:border-[#243044]"
              >
                <span className="flex items-center gap-2">
                  <FileArchive className="w-3.5 h-3.5 text-blue-500" />
                  <span>Tải toàn bộ audio (.ZIP)</span>
                </span>
                <span className="font-mono-tabular text-[11px] text-slate-500">
                  {readyAudioCount}
                </span>
              </a>
            </div>
          )}
        </div>

        <button
          type="button"
          disabled={!project}
          onClick={onTogglePreviewMode}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
            previewMode === 'video'
              ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-300'
              : 'border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#232E42]'
          }`}
        >
          {previewMode === 'video' ? (
            <Layers className="w-3.5 h-3.5" />
          ) : (
            <Play className="w-3.5 h-3.5" />
          )}
          <span>{previewMode === 'video' ? 'Đang xem Video' : 'Xem trước Video'}</span>
        </button>

        <button
          type="button"
          disabled={!project}
          onClick={onOpenExport}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
        >
          <Film className="w-3.5 h-3.5" />
          <span>Xuất Video</span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isDark ? 'Chuyển sang Light Mode' : 'Chuyển sang Dark Mode'}
          title={isDark ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
          className="p-2 rounded-md border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#1A2232] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors shrink-0"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  );
}
