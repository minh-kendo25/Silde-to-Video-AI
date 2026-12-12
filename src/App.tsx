import { useTranslation } from './i18n';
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
  VideoClipEdit,
  VoiceConfig,
  EditableTextBox,
  TextBoxEdit,
} from './types/project';
import {
  uploadSlideVideoApi,
  removeSlideVideoApi,
  muteSlideVideoApi,
  editSlideVideoApi,
  importPowerPointVideoApi,
  choreographAllSlidesApi,
  choreographSlideApi,
  deleteProjectApi,
  deleteSlideApi,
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
import { freezeAudioPlacements } from './types/project';
import { TopToolbar } from './components/TopToolbar';
import { ProjectGuide } from './components/ProjectGuide';
import { GettingStarted, type GuideTopic } from './components/GettingStarted';
import { QuickNarration } from './components/QuickNarration';
import { ImportDropzone } from './components/ImportDropzone';
import { SlideListPanel } from './components/SlideListPanel';
import { PreviewStage, buildTimelineSegments } from './components/PreviewStage';
import { InspectorPanel } from './components/InspectorPanel';
import { TimelinePanel } from './components/TimelinePanel';
import { ExportModal } from './components/ExportModal';
import { useLiveTextEditor } from './hooks/useLiveTextEditor';

const LAST_PROJECT_KEY = 's2v-last-project-id';
const THEME_KEY = 's2v-theme';
const WORKSPACE_MODE_KEY = 's2v-workspace-mode';
const GUIDE_SEEN_KEY = 's2v-guide-seen';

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
  const t = useTranslation();
  const [activeTool, setActiveTool] = useState<StudioTool>('voice');
  const [advanced, setAdvanced] = useState(() => {
    try { return localStorage.getItem(WORKSPACE_MODE_KEY) === 'advanced'; }
    catch { return false; }
  });
  const [previewedProjectId, setPreviewedProjectId] = useState<string | null>(null);
  const [showAiSettings, setShowAiSettings] = useState(false);
  const [guide, setGuide] = useState<GuideTopic | null>(() => {
    try { return localStorage.getItem(GUIDE_SEEN_KEY) ? null : 'notes'; }
    catch { return 'notes'; }
  });
  const [resumeGuide, setResumeGuide] = useState(false);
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
  const [removingSlide, setRemovingSlide] = useState(false);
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
  const pendingSaves = useRef(new Map<string, { timer: number; flush: () => Promise<void> }>());

  const scheduleSave = useCallback((key: string, delay: number, write: () => Promise<unknown>) => {
    const saves = pendingSaves.current;
    const previous = saves.get(key);
    if (previous) window.clearTimeout(previous.timer);
    let inFlight: Promise<void> | undefined;
    const flush = () => {
      window.clearTimeout(timer);
      inFlight ??= write().then(() => {
        if (saves.get(key)?.flush === flush) saves.delete(key);
      }).catch(error => {
        inFlight = undefined;
        throw error;
      });
      return inFlight;
    };
    const timer = window.setTimeout(() => {
      void flush().catch(error => console.error('Failed to save changes:', error));
    }, delay);
    saves.set(key, { timer, flush });
  }, []);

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
        t("Đã nhập \"{0}\" ({1} slide, {2} slide có Speaker Notes).", imported.name, imported.slides.length, notesCount)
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
        showToast('error', err instanceof Error ? err.message : t("Không thể tải dự án."));
      }
    },
    [showToast]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      const name = projects.find(item => item.id === projectId)?.name || t("dự án này");
      if (!window.confirm(t("Xóa “{0}” khỏi máy? Thao tác này không thể hoàn tác.", name))) return;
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
        showToast('info', t("Đã xóa dự án khỏi bộ nhớ cục bộ."));
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : t("Không thể xóa dự án."));
      }
    },
    [project?.id, projects, refreshProjectList, handleSelectProject, showToast]
  );

  const handleSelectSlide = useCallback(
    (index: number) => {
      setSelectedIndex(index);
      if (!advanced) stopTextPlayback();
      if (project && (!isPlaying || !advanced)) {
        const { segments } = buildTimelineSegments(project);
        const seg = segments.find((s) => s.slide.index === index);
        if (seg) {
          setCurrentTime(seg.startTime);
        }
      }
    },
    [project, isPlaying, advanced, stopTextPlayback]
  );

  const handleDeleteSlide = async (index: number) => {
    if (!project || project.slides.length <= 1 || removingSlide || batchProgress.active || generatingIndices.size) return;
    const position = project.slides.findIndex(slide => slide.index === index);
    if (position < 0) return;
    const label = project.slides[position].title || `Slide ${position + 1}`;
    if (!window.confirm(t("Xóa “{0}” cùng lời đọc và video gắn với slide khỏi dự án?", label))) return;
    setRemovingSlide(true);
    stopTextPlayback();
    try {
      const deletedTextKey = `${project.id}:${index}`;
      await textEditor.flushAll(deletedTextKey);
      const { project: updated } = await deleteSlideApi(project.id, index);
      textEditor.discard(deletedTextKey);
      const pending = pendingSaves.current.get(deletedTextKey);
      if (pending) window.clearTimeout(pending.timer);
      pendingSaves.current.delete(deletedTextKey);
      const nextSlide = updated.slides.find(slide => slide.index === selectedIndex)
        ?? updated.slides[Math.min(position, updated.slides.length - 1)];
      const target = buildTimelineSegments(updated).segments.find(segment => segment.slide.index === nextSlide.index);
      setProject(updated);
      setSelectedIndex(nextSlide.index);
      setCurrentTime(target?.startTime ?? 0);
      setActiveExportJob(null);
      void refreshProjectList();
      showToast('success', t("Đã xóa slide và lời đọc khỏi timeline."));
    } catch (error) {
      showToast('error', error instanceof Error ? error.message : t("Không thể xóa slide."));
    } finally {
      setRemovingSlide(false);
    }
  };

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

      scheduleSave(`${projectId}:${slideIndex}`, 450, () => updateSlideApi(projectId, slideIndex, { notes }));
    },
    [project, scheduleSave]
  );

  const scheduleProjectPatch = useCallback(
    (projectId: string, patch: { globalVoice?: VoiceConfig; videoSettings?: VideoSettings }) => {
      const field = patch.globalVoice ? 'voice' : 'video';
      scheduleSave(`${projectId}:${field}`, 300, () => updateProjectApi(projectId, patch));
    },
    [scheduleSave]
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
          showToast('error', t("Slide {0} chưa có Speaker Notes để tạo giọng đọc.", slideIndex));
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
            t("Đã tạo {0} ({1}s).", res.slide.audioFile, (res.slide.audioDuration || 0).toFixed(1))
          );
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : t("Lỗi tạo audio.");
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
        showToast('info', t("Tất cả slide có Speaker Notes đều đã có audio cập nhật mới nhất."));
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
          t("Đã tạm dừng tạo audio ({0}/{1} thành công). Bạn có thể bấm \"Chỉ tạo slide chưa có\" để tiếp tục.", done, targets.length)
        );
      } else if (failed > 0) {
        showToast(
          'error',
          t("Hoàn tất tạo hàng loạt: {0} thành công, {1} lỗi. Nhấn \"Tiếp tục tạo slide lỗi\" để thử lại phần chưa xong.", done, failed)
        );
      } else {
        showToast('success', t("Đã tạo thành công audio cho tất cả {0} slide!", done));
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
        showToast('success', t("Đã cập nhật hình ảnh sắc nét cho {0} slide từ PDF.", res.updatedCount));
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : t("Không thể nhập PDF ảnh slide."));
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
        showToast('success', t("Đã cập nhật ảnh cho Slide {0}.", slideIndex));
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : t("Không thể đổi ảnh slide."));
      }
    },
    [project, showToast]
  );

  const applyVideoChange = async (action: () => Promise<{ project: ProjectData }>) => {
    setIsPlaying(false);
    await textEditor.flushAll();
    const result = await action();
    setProject(result.project);
    setActiveExportJob(null);
    setCurrentTime(time => Math.min(time, buildTimelineSegments(result.project).totalDuration));
    await refreshProjectList();
  };
  const setSlideDuration = async (index: number, duration: number | null) => {
    if (!project) return;
    setIsPlaying(false);
    await textEditor.flushAll();
    const result = await updateSlideApi(project.id, index, { durationOverride: duration });
    setActiveExportJob(null);
    setProject(prev => !prev || prev.id !== project.id ? prev : { ...prev, updatedAt: result.project.updatedAt, lastExportFile: undefined, lastExportAt: undefined, lastExportResolution: undefined,
      slides: prev.slides.map(slide => ({ ...slide, audioEdit: result.project.slides.find(s => s.index === slide.index)?.audioEdit, ...(slide.index === index ? { durationOverride: result.slide.durationOverride } : {}) })),
    });
    setSelectedIndex(index);
    setCurrentTime(time => Math.min(time, buildTimelineSegments(result.project).totalDuration));
  };
  const setAudioEdit = async (index: number, edit: AudioEdit | AudioEdit[] | null) => {
    if (!project) return;
    setIsPlaying(false);
    const slide = project.slides.find(item => item.index === index);
    const result = await updateSlideApi(project.id, index, Array.isArray(edit)
      ? { audioParts: edit, audioGeneratedAt: slide?.audioGeneratedAt ?? null }
      : { audioEdit: edit });
    setActiveExportJob(null);
    setCurrentTime(time => Math.min(time, buildTimelineSegments(result.project).totalDuration));
    setProject(prev => !prev || prev.id !== project.id ? prev : { ...prev, updatedAt: result.project.updatedAt, lastExportFile: undefined, lastExportAt: undefined, lastExportResolution: undefined,
      slides: prev.slides.map(slide => {
        const next = result.project.slides.find(item => item.index === slide.index);
        return next ? { ...slide, audioEdit: next.audioEdit, audioParts: next.audioParts } : slide;
      }),
    });
  };
  const previewSlideVideo = (index: number, offset = 0) => {
    if (!project) return;
    const seg = buildTimelineSegments(project).segments.find(s => s.slide.index === index);
    if (!seg) return;
    setSelectedIndex(index); setTextEditing(false); setPreviewMode('video'); setActiveTool('media');
    setCurrentTime(seg.clipStart + offset);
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
        showToast('error', err instanceof Error ? err.message : t("Không thể xuất video slide."));
      } finally {
        setIsExportingSlide(false);
      }
    },
    [project, showToast]
  );

  const currentProjectId = project?.id;
  const handleExportFinished = useCallback(() => {
    if (!currentProjectId) return;
    void fetchProject(currentProjectId)
      .then(updated => setProject(previous => previous?.id === updated.id ? updated : previous))
      .catch(() => {});
  }, [currentProjectId]);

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
            ? t("Đã tắt hoạt ảnh chuyển động thực thể.")
            : t("Đã áp dụng tự động hiệu ứng chuyển động cho toàn bộ slide!")
        );
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : t("Không thể đổi chế độ chuyển động."));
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
          showToast('success', t("AI đã biên đạo chuyển động khớp lời thoại cho Slide {0}!", slideIndex));
        } else {
          showToast('info', res.warning || t("Đã cập nhật biên đạo tự động cho Slide {0}.", slideIndex));
        }
      } catch (err) {
        showToast('error', err instanceof Error ? err.message : t("Không thể biên đạo animation."));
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
        showToast('success', t("AI đã biên đạo chuyển động cho toàn bộ {0} slide!", res.project.slides.length));
      } else {
        showToast('info', t("Đã áp dụng biên đạo chuyển động tự động cho toàn bộ slide."));
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : t("Không thể biên đạo toàn bộ slide."));
    } finally {
      setIsChoreographing(false);
    }
  }, [project, showToast]);

  const errorSlidesCount = project
    ? project.slides.filter((s) => s.audioStatus === 'error').length
    : 0;
  const readyVoices = project?.slides.filter(slide => slide.audioFile && slide.audioStatus === 'ready').length ?? 0;
  const pendingVoices = project?.slides.filter(slide => slide.notes.trim() && slide.audioStatus !== 'ready').length ?? 0;

  const changeWorkspace = (nextAdvanced: boolean) => {
    setAdvanced(nextAdvanced);
    if (!nextAdvanced) setTextEditing(false);
    try { localStorage.setItem(WORKSPACE_MODE_KEY, nextAdvanced ? 'advanced' : 'basic'); }
    catch { /* The workspace still switches when browser storage is unavailable. */ }
  };

  const openExport = () => {
    setIsPlaying(false);
    if (activeExportJob?.projectId !== project?.id || activeExportJob?.type !== 'full') setActiveExportJob(null);
    setShowExportModal(true);
  };

  function closeGuide() {
    try { localStorage.setItem(GUIDE_SEEN_KEY, '1'); } catch { /* Session only. */ }
    setGuide(null);
  }

  async function beforeInstall() {
    if (batchProgress.active || generatingIndices.size || isChoreographing || isExportingSlide ||
        removingSlide || showImportModal || showExportModal || showAiSettings || guide) {
      throw new Error(t("Hoàn tất công việc và đóng các cửa sổ đang mở trước khi cài."));
    }
    setIsPlaying(false);
    await textEditor.flushAll();
    try {
      await Promise.all(Array.from(pendingSaves.current.values(), save => save.flush()));
    } catch {
      throw new Error(t("Chưa lưu được thay đổi. Kiểm tra lại dự án trước khi cập nhật."));
    }
  }

  return (
    <div className="studio h-screen w-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Top Studio Toolbar */}
      <TopToolbar
        beforeInstall={beforeInstall}
        onGuide={() => { setIsPlaying(false); setGuide('notes'); }}
        onOpenAiSettings={() => setShowAiSettings(true)}
        project={project}
        projects={projects}
        advanced={advanced}
        onToggleWorkspace={() => changeWorkspace(!advanced)}
        isDark={isDark}
        onToggleTheme={() => setIsDark((d) => !d)}
        onOpenImport={() => setShowImportModal(true)}
        onSelectProject={(id) => void handleSelectProject(id)}
        onOpenExport={openExport}
      />

      {project && !advanced && <ProjectGuide
        slideCount={project.slides.length}
        readyVoices={readyVoices}
        hasPreviewed={previewedProjectId === project.id}
        exported={Boolean(project.lastExportFile)}
        previewing={previewMode === 'video'}
        onImport={() => setShowImportModal(true)}
        onNarrate={() => { stopTextPlayback(); document.getElementById('quick-narration-notes')?.focus(); }}
        onPreview={() => { setTextEditing(false); setPreviewMode('video'); setIsPlaying(true); setPreviewedProjectId(project.id); }}
        onExport={openExport}
      />}

      {/* Batch Audio Generation Progress Banner */}
      {(batchProgress.active || (errorSlidesCount > 0 && !batchProgress.active)) && project && (
        <div className="px-4 py-2 border-b border-slate-200 dark:border-[#243044] bg-blue-50/70 dark:bg-[#111A2B] flex items-center justify-between gap-4 text-xs shrink-0">
          {batchProgress.active ? (
            <>
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">{t("Đang tạo audio hàng loạt: Slide")}{batchProgress.currentSlideIndex ?? '-'} (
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
                <span>{t("Tạm dừng")}</span>
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{t("Có {0} slide bị lỗi khi tạo audio. Bạn có thể tiếp tục chạy lại các slide còn thiếu mà không tạo lại slide đã xong.", errorSlidesCount)}</span>
              </div>
              <button
                type="button"
                onClick={() => aiSettings?.count ? void handleGenerateAllAudio('pending') : setShowAiSettings(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium shrink-0"
              >
                <RefreshCw className="w-3 h-3" />
                <span>{t("Tiếp tục các slide còn thiếu")}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Main Workspace Area */}
      {isBooting ? (
        <div className="flex-1 flex items-center justify-center gap-2.5 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
          <span>{t("Đang khôi phục không gian làm việc...")}</span>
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
            {advanced && <WorkspaceRail active={activeTool} onChange={tool => { setActiveTool(tool); if (tool === 'text') { setTextEditing(true); stopTextPlayback(); } else { setTextEditing(false); } }} />}
            <SlideListPanel
              project={project}
              selectedIndex={selectedIndex}
              generatingIndices={generatingIndices}
              onSelectSlide={handleSelectSlide}
              deletingDisabled={removingSlide || batchProgress.active || generatingIndices.size > 0}
              onDeleteSlide={index => void handleDeleteSlide(index)}
              onRetryAudio={idx => aiSettings?.count ? void generateAudioForSlide(idx) : setShowAiSettings(true)}
            />

            <PreviewStage
              advanced={advanced}
              textEditing={textEditing}
              textBoxes={textEditor.boxes}
              selectedTextId={textEditor.selectedId}
              textBackgroundFile={textEditor.backgroundFile}
              onChangeText={textEditor.onChange}
              onToggleTextEditing={() => { changeWorkspace(true); setActiveTool('text'); toggleTextEditing(); }}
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

            {advanced ? <InspectorPanel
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
              onEditVideo={(index: number, edit: VideoClipEdit) => applyVideoChange(() => editSlideVideoApi(project.id, index, edit))}
              onImportPowerPointVideo={index => applyVideoChange(() => importPowerPointVideoApi(project.id, index))}
              currentTime={currentTime}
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
            /> : selectedSlide && <QuickNarration
              projectId={project.id}
              slide={selectedSlide}
              slideNumber={project.slides.findIndex(slide => slide.id === selectedSlide.id) + 1}
              aiConnected={Boolean(aiSettings?.count)}
              generating={generatingIndices.has(selectedSlide.index)}
              batchActive={batchProgress.active}
              pendingCount={pendingVoices}
              onChangeNotes={notes => handleChangeNotes(selectedSlide.index, notes)}
              onConnect={() => setShowAiSettings(true)}
              onGenerateSlide={() => void generateAudioForSlide(selectedSlide.index)}
              onGenerateRemaining={() => void handleGenerateAllAudio('pending')}
            />}
          </div>

          {/* Bottom Synchronized Timeline */}
          {advanced && <TimelinePanel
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
            onSelectVideo={previewSlideVideo}
            onEditVideo={(index, edit) => applyVideoChange(() => editSlideVideoApi(project.id, index, edit))}
            onRemoveVideo={index => applyVideoChange(() => removeSlideVideoApi(project.id, index))}
            onDeleteSlide={index => void handleDeleteSlide(index)}
            deletingDisabled={removingSlide || batchProgress.active || generatingIndices.size > 0 || project.slides.length <= 1}
            onUpdateVideoSettings={handleUpdateVideoSettings}
          />}
        </div>
      )}

      {showAiSettings && <AiSettingsModal onClose={() => {
        setShowAiSettings(false);
        if (resumeGuide) setGuide(aiSettings?.count ? 'generate' : 'connect');
        setResumeGuide(false);
      }} onChanged={setAiSettings} onGuide={() => setGuide('key')} />}

      {guide && !isBooting && <GettingStarted initialTopic={guide} onClose={closeGuide}
        onConnect={() => {
          closeGuide();
          if (!showAiSettings) {
            setResumeGuide(true);
            setShowAiSettings(true);
          }
        }} />}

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
          advanced={advanced}
          initialJob={activeExportJob}
          onRememberJob={setActiveExportJob}
          onBeforeExport={textEditor.flushAll}
          onClose={() => {
            setShowExportModal(false);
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
