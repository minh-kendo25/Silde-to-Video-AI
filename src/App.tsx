import { AiSettingsModal } from './components/AiSettingsModal';
import { WorkspaceRail, type StudioTool } from './components/WorkspaceRail';
import { ProjectMediaControls } from './components/ProjectMediaControls';
import { fetchAiSettings, type AiKeySettings } from './services/api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Square,
  X,
} from 'lucide-react';
import type {
  ExportJobStatus,
  AudioEdit,
  MotionPreset,
  ProjectData,
  ProjectSummary,
  VideoSettings,
  VoiceConfig,
  EditableTextBox,
  TextBoxEdit,
} from './types/project';
import {
  uploadSlideVideoApi,
  removeSlideVideoApi,
  muteSlideVideoApi,
  choreographAllSlidesApi,
  choreographSlideApi,
  deleteProjectApi,
  fetchProject,
  fetchProjects,
  generateSlideAudioApi,
  importPdfSlidesApi,
  replaceSlideImageApi,
  startSingleSlideExportApi,
  updateProjectApi,
  updateSlideApi,
  fetchTextBoxesApi,
  updateTextBoxApi,
} from './services/api';
import { freezeAudioPlacements, getSlidePresentationDuration } from './types/project';
import { TopToolbar } from './components/TopToolbar';
import { ImportDropzone } from './components/ImportDropzone';
import { SlideListPanel } from './components/SlideListPanel';
import { PreviewStage, buildTimelineSegments } from './components/PreviewStage';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { ExportModal } from './components/ExportModal';
import { useLiveTextEditor } from './hooks/useLiveTextEditor';

const LAST_PROJECT_KEY = 's2v-last-project-id';
const THEME_KEY = 's2v-theme';

interface BatchAudioProgress {
  active: boolean;
  cancelled: boolean;
  total: number;
  completed: number;
  failed: number;
  currentSlideIndex: number | null;
}

interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'error';
  text: string;
}

export default function App() {
  const [activeTool, setActiveTool] = useState<StudioTool>('voice');
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [aiSettings, setAiSettings] = useState<AiKeySettings | null>(null);
  useEffect(() => { void fetchAiSettings().then(setAiSettings).catch(() => {}); }, []);
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem(THEME_KEY) !== 'light';
    } catch {
      return true;
    }
  });

  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [project, setProject] = useState<ProjectData | null>(null);
  const [isBooting, setIsBooting] = useState(true);

  const [selectedIndex, setSelectedIndex] = useState<number>(1);
  const [previewMode, setPreviewMode] = useState<'slide' | 'video'>('slide');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [textEditing, setTextEditing] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [activeExportJob, setActiveExportJob] = useState<ExportJobStatus | null>(null);
  const [isExportingSlide, setIsExportingSlide] = useState(false);
  const [isChoreographing, setIsChoreographing] = useState(false);

  const [generatingIndices, setGeneratingIndices] = useState<Set<number>>(new Set());
  const [batchProgress, setBatchProgress] = useState<BatchAudioProgress>({
    active: false,
    cancelled: false,
    total: 0,
    completed: 0,
    failed: 0,
    currentSlideIndex: null,
  });
  const batchCancelRef = useRef(false);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const notesTimerRef = useRef<Map<number, number>>(new Map());
  const projectPatchTimerRef = useRef<number | null>(null);

  const showToast = useCallback((type: ToastMessage['type'], text: string) => {
    const id = Date.now();
    setToast({ id, type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Sync Dark / Light theme on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'light');
    } catch {
      // ignore storage quota errors
    }
  }, [isDark]);

  const refreshProjectList = useCallback(async () => {
    try {
      const list = await fetchProjects();
      setProjects(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  // Auto-restore last workspace project on reload
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const list = await fetchProjects();
        if (!active) return;
        setProjects(list);

        let lastId: string | null = null;
        try {
          lastId = localStorage.getItem(LAST_PROJECT_KEY);
        } catch {
          lastId = null;
        }

        const targetId =
          (lastId && list.some((p) => p.id === lastId) ? lastId : list[0]?.id) || null;
        if (targetId) {
          const loaded = await fetchProject(targetId);
          if (!active) return;
          setProject(loaded);
          setSelectedIndex(loaded.slides[0]?.index || 1);
        }
      } catch (err) {
        console.error('Failed to restore workspace:', err);
      } finally {
        if (active) setIsBooting(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const selectedSlide = useMemo(() => {
    if (!project) return null;
    return project.slides.find((s) => s.index === selectedIndex) || project.slides[0] || null;
  }, [project, selectedIndex]);

  const stopTextPlayback = useCallback(() => { setIsPlaying(false); setPreviewMode('slide'); }, []);
  const textEditor = useLiveTextEditor(project, selectedSlide, textEditing, setProject, stopTextPlayback);
  const toggleTextEditing = useCallback(() => { setTextEditing(value => !value); stopTextPlayback(); }, [stopTextPlayback]);

  const handleImportedProject = useCallback(
    (imported: ProjectData) => {
      setProject(imported);
      setSelectedIndex(imported.slides[0]?.index || 1);
      setPreviewMode('slide');
      setIsPlaying(false);
      setCurrentTime(0);
      setShowImportModal(false);
      try {
        localStorage.setItem(LAST_PROJECT_KEY, imported.id);
      } catch {
        // ignore
      }
      void refreshProjectList();
      const notesCount = imported.slides.filter((s) => s.notes.trim().length > 0).length;
      showToast(
        'success',
        `Đã nhập "${imported.name}" (${imported.slides.length} slide, ${notesCount} slide có Speaker Notes).`
      );
    },
    [refreshProjectList, showToast]
  );

  const handleSelectProject = useCallback(
    async (projectId: string) => {
      try {
        const loaded = await fetchProject(projectId);
        setProject(loaded);
        setSelectedIndex(loaded.slides[0]?.index || 1);
        setPreviewMode('slide');
        setIsPlaying(false);
        setCurrentTime(0);
        setShowImportModal(false);
        try {
          localStorage.setItem(LAST_PROJECT_KEY, loaded.id);
        } catch {
          // ignore
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể tải dự án.');
      }
    },
    [showToast]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      try {
        await deleteProjectApi(projectId);
        const list = await refreshProjectList();
        if (project?.id === projectId) {
          if (list[0]) {
            await handleSelectProject(list[0].id);
          } else {
            setProject(null);
            try {
              localStorage.removeItem(LAST_PROJECT_KEY);
            } catch {
              // ignore
            }
          }
        }
        showToast('info', 'Đã xóa dự án khỏi bộ nhớ cục bộ.');
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể xóa dự án.');
      }
    },
    [project?.id, refreshProjectList, handleSelectProject, showToast]
  );

  const handleSelectSlide = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      if (project && !isPlaying) {
        const { segments } = buildTimelineSegments(project);
        const seg = segments.find((s) => s.slide.index === index);
        if (seg) {
          setCurrentTime(seg.startTime);
        }
      }
    },
    [project, isPlaying]
  );

  // Edit Speaker Notes with instant UI update + debounced server persistence
  const handleChangeNotes = useCallback(
    (slideIndex: number, notes: string) => {
      if (!project) return;
      const projectId = project.id;

      setProject((prev) => {
        if (!prev || prev.id !== projectId) return prev;
        return {
          ...prev,
          slides: prev.slides.map((s) => {
            if (s.index !== slideIndex) return s;
            let nextStatus = s.audioStatus;
            if (s.audioFile) {
              nextStatus =
                notes.trim() !== (s.audioSourceNotes ?? '').trim() ? 'stale' : 'ready';
            } else if (s.audioStatus === 'error') {
              nextStatus = 'idle';
            }
            return {
              ...s,
              notes,
              audioStatus: nextStatus,
              audioError: nextStatus === 'idle' ? undefined : s.audioError,
            };
          }),
        };
      });

      const prevTimer = notesTimerRef.current.get(slideIndex);
      if (prevTimer) window.clearTimeout(prevTimer);

      const timer = window.setTimeout(() => {
        void updateSlideApi(projectId, slideIndex, { notes }).catch((err) => {
          console.error('Failed to auto-save slide notes:', err);
        });
      }, 450);
      notesTimerRef.current.set(slideIndex, timer);
    },
    [project]
  );

  const scheduleProjectPatch = useCallback(
    (projectId: string, patch: { globalVoice?: VoiceConfig; videoSettings?: VideoSettings }) => {
      if (projectPatchTimerRef.current) {
        window.clearTimeout(projectPatchTimerRef.current);
      }
      projectPatchTimerRef.current = window.setTimeout(() => {
        void updateProjectApi(projectId, patch).catch((err) => {
          console.error('Failed to auto-save project settings:', err);
        });
      }, 300);
    },
    []
  );

  const handleUpdateGlobalVoice = useCallback(
    (globalVoice: VoiceConfig) => {
      if (!project) return;
      setProject((prev) => (prev ? { ...prev, globalVoice } : prev));
      scheduleProjectPatch(project.id, { globalVoice });
    },
    [project, scheduleProjectPatch]
  );

  const handleUpdateSlideVoice = useCallback(
    (slideIndex: number, useCustomVoice: boolean, voiceOverride?: VoiceConfig) => {
      if (!project) return;
      const projectId = project.id;
      setProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          slides: prev.slides.map((s) =>
            s.index === slideIndex
              ? {
                  ...s,
                  useCustomVoice,
                  voiceOverride: voiceOverride ?? s.voiceOverride ?? { ...prev.globalVoice },
                }
              : s
          ),
        };
      });
      void updateSlideApi(projectId, slideIndex, { useCustomVoice, voiceOverride }).catch(
        (err) => console.error('Failed to save slide voice override:', err)
      );
    },
    [project]
  );

  const handleUpdateVideoSettings = useCallback(
    (patch: Partial<VideoSettings>) => {
      if (!project) return;
      const nextSettings: VideoSettings = { ...project.videoSettings, ...patch };
      setProject(prev => {
        if (!prev) return prev;
        const copy = { ...prev, slides: prev.slides.map(slide => ({ ...slide })) };
        freezeAudioPlacements(copy);
        return { ...copy, videoSettings: nextSettings };
      });
      scheduleProjectPatch(project.id, { videoSettings: nextSettings });
    },
    [project, scheduleProjectPatch]
  );

  // Generate AI Audio for a single slide
  const generateAudioForSlide = useCallback(
    async (slideIndex: number, silentToast = false): Promise<boolean> => {
      if (!project) return false;
      const slide = project.slides.find((s) => s.index === slideIndex);
      if (!slide) return false;
      if (!slide.notes.trim()) {
        if (!silentToast) {
          showToast('error', `Slide ${slideIndex} chưa có Speaker Notes để tạo giọng đọc.`);
        }
        return false;
      }

      const effectiveVoice =
        slide.useCustomVoice && slide.voiceOverride ? slide.voiceOverride : project.globalVoice;

      setGeneratingIndices((prev) => new Set(prev).add(slideIndex));
      try {
        const res = await generateSlideAudioApi(project.id, slideIndex, {
          notes: slide.notes,
          voice: effectiveVoice,
        });
        setProject(res.project);
        void refreshProjectList();
        if (!silentToast) {
          showToast(
            'success',
            `Đã tạo ${res.slide.audioFile} (${(res.slide.audioDuration || 0).toFixed(1)}s).`
          );
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Lỗi tạo audio.';
        setProject((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            slides: prev.slides.map((s) =>
              s.index === slideIndex ? { ...s, audioStatus: 'error', audioError: msg } : s
            ),
          };
        });
        if (!silentToast) showToast('error', msg);
        return false;
      } finally {
        setGeneratingIndices((prev) => {
          const next = new Set(prev);
          next.delete(slideIndex);
          return next;
        });
      }
    },
    [project, refreshProjectList, showToast]
  );

  // Batch generate audio (resumable: pending mode skips completed slides)
  const handleGenerateAllAudio = useCallback(
    async (mode: 'pending' | 'all') => {
      if (!project || batchProgress.active) return;

      const targets = project.slides.filter((s) => {
        if (!s.notes.trim()) return false;
        if (mode === 'all') return true;
        return (
          s.audioStatus === 'idle' || s.audioStatus === 'stale' || s.audioStatus === 'error'
        );
      });

      if (targets.length === 0) {
        showToast('info', 'Tất cả slide có Speaker Notes đều đã có audio cập nhật mới nhất.');
        return;
      }

      batchCancelRef.current = false;
      setBatchProgress({
        active: true,
        cancelled: false,
        total: targets.length,
        completed: 0,
        failed: 0,
        currentSlideIndex: targets[0].index,
      });

      let done = 0;
      let failed = 0;

      for (let i = 0; i < targets.length; i++) {
        const slide = targets[i];
        if (batchCancelRef.current) break;
        setBatchProgress((prev) => ({ ...prev, currentSlideIndex: slide.index }));
        const ok = await generateAudioForSlide(slide.index, true);
        if (ok) done++;
        else failed++;
        setBatchProgress((prev) => ({
          ...prev,
          completed: done,
          failed,
        }));
        // Gentle pacing between consecutive slides to avoid Gemini TTS RPM (429) bursts
        if (i < targets.length - 1 && !batchCancelRef.current) {
          await new Promise((r) => setTimeout(r, 2500));
        }
      }

      const wasCancelled = batchCancelRef.current;
      setBatchProgress((prev) => ({
        ...prev,
        active: false,
        cancelled: wasCancelled,
        currentSlideIndex: null,
      }));

      if (wasCancelled) {
        showToast(
          'info',
          `Đã tạm dừng tạo audio (${done}/${targets.length} thành công). Bạn có thể bấm "Chỉ tạo slide chưa có" để tiếp tục.`
        );
      } else if (failed > 0) {
        showToast(
          'error',
          `Hoàn tất tạo hàng loạt: ${done} thành công, ${failed} lỗi. Nhấn "Tiếp tục tạo slide lỗi" để thử lại phần chưa xong.`
        );
      } else {
        showToast('success', `Đã tạo thành công audio cho tất cả ${done} slide!`);
      }
    },
    [project, batchProgress.active, generateAudioForSlide, showToast]
  );

  const handleImportPdf = useCallback(
    async (file: File) => {
      if (!project) return;
      try {
        const res = await importPdfSlidesApi(project.id, file);
        setProject(res.project);
        showToast('success', `Đã cập nhật hình ảnh sắc nét cho ${res.updatedCount} slide từ PDF.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể nhập PDF ảnh slide.');
      }
    },
    [project, showToast]
  );

  const handleReplaceSlideImage = useCallback(
    async (slideIndex: number, file: File) => {
      if (!project) return;
      try {
        const res = await replaceSlideImageApi(project.id, slideIndex, file);
        setProject(res.project);
        showToast('success', `Đã cập nhật ảnh cho Slide ${slideIndex}.`);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể đổi ảnh slide.');
      }
    },
    [project, showToast]
  );

  const applyVideoChange = async (action: () => Promise<{ project: ProjectData }>) => {
    setIsPlaying(false);
    await textEditor.flushAll();
    const result = await action();
    setProject(result.project);
    await refreshProjectList();
  };
  const setSlideDuration = async (index: number, duration: number | null) => {
    if (!project) return;
    setIsPlaying(false);
    await textEditor.flushAll();
    const result = await updateSlideApi(project.id, index, { durationOverride: duration });
    setProject(prev => !prev || prev.id !== project.id ? prev : { ...prev, updatedAt: result.project.updatedAt, lastExportFile: undefined, lastExportAt: undefined, lastExportResolution: undefined,
      slides: prev.slides.map(slide => ({ ...slide, audioEdit: result.project.slides.find(s => s.index === slide.index)?.audioEdit, ...(slide.index === index ? { durationOverride: result.slide.durationOverride } : {}) })),
    });
    setSelectedIndex(index);
    setCurrentTime(time => Math.min(time, buildTimelineSegments(result.project).totalDuration));
  };
  const setAudioEdit = async (index: number, edit: AudioEdit | null) => {
    if (!project) return;
    setIsPlaying(false);
    const result = await updateSlideApi(project.id, index, { audioEdit: edit });
    setProject(prev => !prev || prev.id !== project.id ? prev : { ...prev, updatedAt: result.project.updatedAt, lastExportFile: undefined, lastExportAt: undefined, lastExportResolution: undefined,
      slides: prev.slides.map(slide => ({ ...slide, audioEdit: result.project.slides.find(s => s.index === slide.index)?.audioEdit })),
    });
  };
  const previewSlideVideo = (index: number) => {
    if (!project) return;
    const seg = buildTimelineSegments(project).segments.find(s => s.slide.index === index);
    if (!seg) return;
    setSelectedIndex(index); setTextEditing(false); setPreviewMode('video');
    setCurrentTime(seg.startTime + getSlidePresentationDuration(seg.slide, project.videoSettings));
    setIsPlaying(false);
  };

  const handleExportSingleSlide = useCallback(
    async (slideIndex: number) => {
      if (!project) return;
      setIsExportingSlide(true);
      try {
        await textEditor.flushAll();
        const job = await startSingleSlideExportApi(project.id, slideIndex, project.videoSettings);
        setActiveExportJob(job);
        setShowExportModal(true);
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể xuất video slide.');
      } finally {
        setIsExportingSlide(false);
      }
    },
    [project, showToast]
  );

  const handleExportFinished = useCallback(() => {
    if (!project) return;
    void fetchProject(project.id)
      .then((updated) => setProject(updated))
      .catch(() => {});
  }, [project]);

  const handleUpdateMotionPreset = useCallback(
    async (preset: MotionPreset) => {
      if (!project) return;
      setIsChoreographing(true);
      try {
        const res = await choreographAllSlidesApi(project.id, { mode: 'preset', preset });
        setProject(res.project);
        showToast(
          'success',
          preset === 'none'
            ? 'Đã tắt hoạt ảnh chuyển động thực thể.'
            : 'Đã áp dụng tự động hiệu ứng chuyển động cho toàn bộ slide!'
        );
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể đổi chế độ chuyển động.');
      } finally {
        setIsChoreographing(false);
      }
    },
    [project, showToast]
  );

  const handleChoreographSlide = useCallback(
    async (slideIndex: number) => {
      if (!project) return;
      setIsChoreographing(true);
      try {
        const res = await choreographSlideApi(project.id, slideIndex);
        setProject(res.project);
        if (res.usedAi) {
          showToast('success', `AI đã biên đạo chuyển động khớp lời thoại cho Slide ${slideIndex}!`);
        } else {
          showToast('info', res.warning || `Đã cập nhật biên đạo tự động cho Slide ${slideIndex}.`);
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : 'Không thể biên đạo animation.');
      } finally {
        setIsChoreographing(false);
      }
    },
    [project, showToast]
  );

  const handleChoreographAll = useCallback(async () => {
    if (!project) return;
    setIsChoreographing(true);
    try {
      const res = await choreographAllSlidesApi(project.id, { mode: 'ai' });
      setProject(res.project);
      if (res.usedAi) {
        showToast('success', `AI đã biên đạo chuyển động cho toàn bộ ${res.project.slides.length} slide!`);
      } else {
        showToast('info', 'Đã áp dụng biên đạo chuyển động tự động cho toàn bộ slide.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Không thể biên đạo toàn bộ slide.');
    } finally {
      setIsChoreographing(false);
    }
  }, [project, showToast]);

  const errorSlidesCount = project
    ? project.slides.filter((s) => s.audioStatus === 'error').length
    : 0;

  return (
    <div className="studio h-screen w-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Studio Toolbar */}
      <TopToolbar
        aiSettings={aiSettings}
        onOpenAiSettings={() => setShowAiSettings(true)}
        project={project}
        projects={projects}
        previewMode={previewMode}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onOpenImport={() => setShowImportModal(true)}
        onSelectProject={(id) => void handleSelectProject(id)}
        onTogglePreviewMode={() => {
          setPreviewMode((m) => {
            const next = m === 'video' ? 'slide' : 'video';
            if (next === 'slide') setIsPlaying(false);
            return next;
          });
        }}
        onOpenExport={() => {
          setActiveExportJob(null);
          setShowExportModal(true);
        }}
      />

      {/* Batch Audio Generation Progress Banner */}
      {(batchProgress.active || (errorSlidesCount > 0 && !batchProgress.active)) && project && (
        <div className="px-4 py-2 border-b border-slate-200 dark:border-[#243044] bg-blue-50/70 dark:bg-[#111A2B] flex items-center justify-between gap-4 text-xs shrink-0">
          {batchProgress.active ? (
            <>
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                  Đang tạo audio hàng loạt: Slide {batchProgress.currentSlideIndex ?? '-'} (
                  {batchProgress.completed + batchProgress.failed}/{batchProgress.total})
                </span>
                <div className="flex-1 max-w-xs h-1.5 rounded-full bg-slate-200 dark:bg-[#1E293B] overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-300"
                    style={{
                      width: `${
                        batchProgress.total > 0
                          ? Math.round(
                              ((batchProgress.completed + batchProgress.failed) /
                                batchProgress.total) *
                                100
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  batchCancelRef.current = true;
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-[#334155] bg-white dark:bg-[#1A2232] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#232E42] font-medium shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Tạm dừng</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  Có {errorSlidesCount} slide bị lỗi khi tạo audio. Bạn có thể tiếp tục chạy lại các slide còn thiếu mà không tạo lại slide đã xong.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleGenerateAllAudio('pending')}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Tiếp tục các slide còn thiếu</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Main Workspace Area */}
      {isBooting ? (
        <div className="flex-1 flex items-center justify-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          <span>Đang khôi phục không gian làm việc...</span>
        </div>
      ) : !project ? (
        <ImportDropzone
          projects={projects}
          onImported={handleImportedProject}
          onSelectProject={(id) => void handleSelectProject(id)}
          onDeleteProject={(id) => void handleDeleteProject(id)}
        />
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Canvas workspace and focused tool inspector */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
            <WorkspaceRail active={activeTool} onSettings={() => setShowAiSettings(true)} onChange={tool => { setActiveTool(tool); if (tool === 'text') { setTextEditing(true); stopTextPlayback(); } else { setTextEditing(false); } }} />
            <SlideListPanel
              project={project}
              selectedIndex={selectedIndex}
              generatingIndices={generatingIndices}
              onSelectSlide={handleSelectSlide}
              onRetryAudio={(idx) => void generateAudioForSlide(idx)}
            />

            <PreviewStage
              textEditing={textEditing}
              textBoxes={textEditor.boxes}
              selectedTextId={textEditor.selectedId}
              textBackgroundFile={textEditor.backgroundFile}
              onChangeText={textEditor.onChange}
              onToggleTextEditing={() => { setActiveTool('text'); toggleTextEditing(); }}
              onSelectText={textEditor.setSelectedId}
              project={project}
              selectedIndex={selectedIndex}
              previewMode={previewMode}
              isPlaying={isPlaying}
              currentTime={currentTime}
              onChangeMode={mode => { setPreviewMode(mode); if (mode === 'video') setTextEditing(false); }}
              onSelectSlide={setSelectedIndex}
              onPlayPause={setIsPlaying}
              onSeekTime={setCurrentTime}
            />

            <InspectorPanel
              activeTool={activeTool}
              batchActive={batchProgress.active}
              onOpenApiSettings={() => setShowAiSettings(true)}
              onGenerateAllAudio={mode => void handleGenerateAllAudio(mode)}
              mediaActions={selectedSlide && <ProjectMediaControls index={selectedSlide.index} onImportPdf={handleImportPdf} onReplaceImage={handleReplaceSlideImage} />}
              onSetAudioEdit={setAudioEdit}
              onSetDuration={setSlideDuration}
              onUploadVideo={(index, file) => applyVideoChange(() => uploadSlideVideoApi(project.id, index, file))}
              onRemoveVideo={index => applyVideoChange(() => removeSlideVideoApi(project.id, index))}
              onMuteVideo={(index, muted) => applyVideoChange(() => muteSlideVideoApi(project.id, index, muted))}
              onPreviewVideo={previewSlideVideo}
              textEditor={{ enabled: textEditing, loading: textEditor.loading, status: textEditor.status, message: textEditor.message, boxes: textEditor.boxes, selectedId: textEditor.selectedId, onToggle: toggleTextEditing, onSelect: textEditor.setSelectedId, onChange: patch => { if (textEditor.selectedId) textEditor.onChange(textEditor.selectedId, patch); }, onReset: textEditor.reset, onRetry: textEditor.retry }}
              project={project}
              slide={selectedSlide}
              isGeneratingAudio={
                selectedSlide ? generatingIndices.has(selectedSlide.index) : false
              }
              isExportingSlide={isExportingSlide}
              isChoreographing={isChoreographing}
              onChangeNotes={handleChangeNotes}
              onUpdateGlobalVoice={handleUpdateGlobalVoice}
              onUpdateSlideVoice={handleUpdateSlideVoice}
              onGenerateAudio={(idx) => void generateAudioForSlide(idx)}
              onExportSingleSlide={(idx) => void handleExportSingleSlide(idx)}
              onUpdateMotionPreset={(preset) => void handleUpdateMotionPreset(preset)}
              onChoreographSlide={(idx) => void handleChoreographSlide(idx)}
              onChoreographAll={() => void handleChoreographAll()}
            />
          </div>

          {/* Bottom Synchronized Timeline */}
          <TimelinePanel
            project={project}
            selectedIndex={selectedIndex}
            currentTime={currentTime}
            isPlaying={isPlaying}
            onSelectSlide={setSelectedIndex}
            onSeekTime={time => { setCurrentTime(time); setPreviewMode('video'); setTextEditing(false); }}
            onTogglePlay={() => {
              if (previewMode !== 'video') {
                setPreviewMode('video');
                setIsPlaying(true);
              } else {
                setIsPlaying((p) => !p);
              }
            }}
            onSetDuration={setSlideDuration}
            onSetAudioEdit={setAudioEdit}
            onUpdateVideoSettings={handleUpdateVideoSettings}
          />
        </div>
      )}

      {showAiSettings && <AiSettingsModal onClose={() => setShowAiSettings(false)} onChanged={setAiSettings} />}

      {/* Import PPTX Modal */}
      {showImportModal && (
        <ImportDropzone
          isModal
          projects={projects}
          onClose={() => setShowImportModal(false)}
          onImported={handleImportedProject}
          onSelectProject={(id) => void handleSelectProject(id)}
          onDeleteProject={(id) => void handleDeleteProject(id)}
        />
      )}

      {/* Export Video MP4 Modal */}
      {showExportModal && project && (
        <ExportModal
          project={project}
          initialJob={activeExportJob}
          onBeforeExport={textEditor.flushAll}
          onClose={() => {
            setShowExportModal(false);
            setActiveExportJob(null);
          }}
          onSaveSettings={(nextSettings) => handleUpdateVideoSettings(nextSettings)}
          onExportFinished={handleExportFinished}
        />
      )}

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 max-w-md rounded-lg border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] shadow-2xl px-4 py-3 flex items-start gap-2.5 text-xs">
          {toast.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
          )}
          {toast.type === 'error' && (
            <AlertCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
          )}
          {toast.type === 'info' && (
            <AlertCircle className="w-4 h-4 text-blue-500 shrink-0 mt-0.5" />
          )}
          <span className="text-slate-800 dark:text-slate-100 leading-relaxed flex-1">
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
