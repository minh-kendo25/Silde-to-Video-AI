import { useTranslation } from '../i18n';
import type { ReactNode } from 'react';
import { STUDIO_TOOLS, type StudioTool } from './WorkspaceRail';
import { getAudioZipDownloadUrl } from '../services/api';
import { AudioTimingPanel } from './AudioTimingPanel';
import { SlideTimingPanel } from './SlideTimingPanel';
import { SlideVideoPanel } from './SlideVideoPanel';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from 'lucide-react';
import {
  type AudioEdit,
  LANGUAGE_OPTIONS,
  MOTION_PRESET_OPTIONS,
  PAUSE_OPTIONS,
  STYLE_OPTIONS,
  VOICE_OPTIONS,
  formatTimecode,
  getVideoClipDuration,
  padSlideNumber,
  type LanguageHint,
  type MotionPreset,
  type PauseStyle,
  type ProjectData,
  type SlideItem,
  type SpeakingStyle,
  type VoiceConfig,
  type VoiceName,
  type VideoClipEdit,
} from '../types/project';
import { getSlideAudioUrl } from '../services/api';
import { TextEditorPanel, type TextEditorPanelProps } from './TextEditorPanel';

interface InspectorPanelProps {
  activeTool: StudioTool;
  mediaActions: ReactNode;
  onGenerateAllAudio: (mode: 'pending' | 'all') => void;
  batchActive: boolean;
  onOpenApiSettings: () => void;
  onSetAudioEdit: (index: number, edit: AudioEdit | null) => Promise<void>;
  onSetDuration: (index: number, duration: number | null) => Promise<void>;
  onUploadVideo: (index: number, file: File) => Promise<void>;
  onRemoveVideo: (index: number) => Promise<void>;
  onMuteVideo: (index: number, muted: boolean) => Promise<void>;
  onPreviewVideo: (index: number, offset?: number) => void;
  onEditVideo: (index: number, edit: VideoClipEdit) => Promise<void>;
  onImportPowerPointVideo: (index: number) => Promise<void>;
  currentTime: number;
  textEditor: TextEditorPanelProps;
  project: ProjectData;
  slide: SlideItem | null;
  isGeneratingAudio: boolean;
  isExportingSlide: boolean;
  isChoreographing: boolean;
  onChangeNotes: (slideIndex: number, notes: string) => void;
  onUpdateGlobalVoice: (voice: VoiceConfig) => void;
  onUpdateSlideVoice: (
    slideIndex: number,
    useCustomVoice: boolean,
    voiceOverride?: VoiceConfig
  ) => void;
  onGenerateAudio: (slideIndex: number) => void;
  onExportSingleSlide: (slideIndex: number) => void;
  onUpdateMotionPreset: (preset: MotionPreset) => void;
  onChoreographSlide: (slideIndex: number) => void;
  onChoreographAll: () => void;
}

export function InspectorPanel({
  activeTool, mediaActions, onGenerateAllAudio, batchActive, onOpenApiSettings,
  onUploadVideo, onRemoveVideo, onMuteVideo, onPreviewVideo, onEditVideo, onImportPowerPointVideo, currentTime, onSetDuration, onSetAudioEdit,
  textEditor,
  project,
  slide,
  isGeneratingAudio,
  isExportingSlide,
  isChoreographing,
  onChangeNotes,
  onUpdateGlobalVoice,
  onUpdateSlideVoice,
  onGenerateAudio,
  onExportSingleSlide,
  onUpdateMotionPreset,
  onChoreographSlide,
  onChoreographAll,
}: InspectorPanelProps) {
  const t = useTranslation();
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioCurrent, setAudioCurrent] = useState(0);
  const [audioTotal, setAudioTotal] = useState(0);

  const audioUrl = slide ? getSlideAudioUrl(project.id, slide) : null;
  const audioDownloadUrl = slide ? getSlideAudioUrl(project.id, slide, true) : null;

  // Reset inline slide audio player when switching slides or regenerating audio
  useEffect(() => {
    setAudioPlaying(false);
    setAudioCurrent(0);
    setAudioTotal(slide?.audioDuration || 0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [slide?.id, slide?.audioGeneratedAt, slide?.audioDuration, activeTool]);

  if (!slide) {
    return (
      <aside className="w-[356px] shrink-0 border-l border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex items-center justify-center p-6 text-xs text-slate-400">{t("Chọn một slide để chỉnh sửa Speaker Notes và tạo giọng đọc AI.")}</aside>
    );
  }

  const activeVoice: VoiceConfig =
    slide.useCustomVoice && slide.voiceOverride ? slide.voiceOverride : project.globalVoice;

  const selectedVoiceMeta =
    VOICE_OPTIONS.find((v) => v.id === activeVoice.voiceName) || VOICE_OPTIONS[0];

  const isNotesModifiedFromOriginal = slide.notes !== slide.originalNotes;
  const wordCount = slide.notes.trim() ? slide.notes.trim().split(/\s+/).length : 0;
  const tool = STUDIO_TOOLS.find(option => option.id === activeTool);
  const slideNumber = project.slides.findIndex(item => item.id === slide.id) + 1;

  function handleVoiceFieldChange(patch: Partial<VoiceConfig>) {
    const nextVoice: VoiceConfig = { ...activeVoice, ...patch };
    if (slide!.useCustomVoice) {
      onUpdateSlideVoice(slide!.index, true, nextVoice);
    } else {
      onUpdateGlobalVoice(nextVoice);
    }
  }

  function toggleSlideAudioPlay() {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (audioPlaying) {
      el.pause();
      setAudioPlaying(false);
    } else {
      void el
        .play()
        .then(() => setAudioPlaying(true))
        .catch(() => setAudioPlaying(false));
    }
  }

  return (
    <aside aria-label={t("Thuộc tính công cụ")} className="studio-inspector w-[340px] shrink-0 border-l border-slate-200 dark:border-white/10 bg-white dark:bg-[#17191d] flex flex-col min-h-0 overflow-y-auto">
      <header className="sticky top-0 z-10 px-5 py-4 border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#17191d]">
        <p className="studio-eyebrow">SLIDE {String(slideNumber).padStart(2, '0')}</p>
        <h2 className="text-sm font-semibold mt-1.5">{t(tool?.title ?? '')}</h2>
        <p className="text-[11px] text-slate-500 leading-relaxed mt-1.5">{t(tool?.detail ?? '')}</p>
      </header>
      {activeTool === 'slide' && <>{!slide.videoClip?.replacesSlide && <SlideTimingPanel key={`${project.id}:${slide.id}`} slide={slide} settings={project.videoSettings} onChange={onSetDuration} />}<div className="p-5 space-y-3 text-xs"><div className="flex justify-between text-slate-500"><span>{t("Kích thước")}</span><span>{t("{0} × {1}", project.slideWidth, project.slideHeight)}</span></div><div className="flex justify-between text-slate-500"><span>Video</span><span>{slide.videoClip ? formatTimecode(getVideoClipDuration(slide.videoClip)) : t("Chưa thêm")}</span></div><p className="text-slate-500 leading-relaxed">{t("Chọn Media để thêm hoặc cắt video. Chọn Voice để chỉnh lời đọc và cắt track âm thanh độc lập.")}</p><button className="studio-secondary w-full justify-center" onClick={() => onExportSingleSlide(slide.index)} disabled={isExportingSlide}>{t("Xuất MP4 riêng slide")}</button></div></>}
      {activeTool === 'media' && <>{mediaActions}<SlideVideoPanel key={slide.id} project={project} slide={slide} currentTime={currentTime} onUpload={onUploadVideo} onRemove={onRemoveVideo} onMute={onMuteVideo} onPreview={onPreviewVideo} onEdit={onEditVideo} onImportPowerPoint={onImportPowerPointVideo} /></>}
      {activeTool === 'text' && <TextEditorPanel {...textEditor} />}
      {activeTool === 'voice' && <>
        <div className="p-4 border-b border-slate-200 dark:border-white/10"><button onClick={onOpenApiSettings} className="studio-secondary w-full justify-between"><span>{t("Kết nối Gemini API key")}</span><span>↗</span></button></div>
      {/* Section 1: Speaker Notes Editor */}
      <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
              Speaker Notes · Slide {String(slide.index).padStart(2, '0')}
            </h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {isNotesModifiedFromOriginal && (
              <button
                type="button"
                onClick={() => onChangeNotes(slide.index, slide.originalNotes)}
                title={t("Khôi phục nguyên văn Speaker Notes gốc từ file PPTX")}
                className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t("Gốc")}</span>
              </button>
            )}
            {slide.notes.length > 0 && (
              <button
                type="button"
                onClick={() => onChangeNotes(slide.index, '')}
                title={t("Xóa toàn bộ ghi chú của slide này")}
                className="p-1 rounded text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <textarea
          value={slide.notes}
          onChange={(e) => onChangeNotes(slide.index, e.target.value)}
          rows={6}
          placeholder={t("Nhập hoặc chỉnh sửa lời thuyết trình (Speaker Notes) cho slide này...")}
          className="w-full rounded-lg border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-3 py-2.5 text-[13px] leading-relaxed text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500 resize-y"
        />

        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular">
          <span>{t("{0} từ · {1} ký tự", wordCount, slide.notes.length)}</span>
          <span>{slide.originalNotes.trim() ? t("Có ghi chú gốc") : t("Nhập thủ công")}</span>
        </div>

        {slide.audioStatus === 'stale' && (
          <div className="flex items-start gap-2 p-2.5 rounded-md border border-amber-300/70 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/30 text-[11px] text-amber-800 dark:text-amber-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{t("Speaker Notes đã thay đổi sau khi tạo audio. Hãy nhấn Tạo lại Audio để đồng bộ lời thoại mới.")}</span>
          </div>
        )}
      </section>

      {/* Section 3: Audio Generation & Player */}
      <section className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Audio Slide · slide_{padSlideNumber(slide.index)}.wav
          </h3>
          {slide.audioDuration ? (
            <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400">
              {formatTimecode(slide.audioDuration)}
            </span>
          ) : null}
        </div>

        {/* Primary Generate / Regenerate Audio button */}
        <button
          type="button"
          disabled={isGeneratingAudio || !slide.notes.trim()}
          onClick={() => onGenerateAudio(slide.index)}
          className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          {isGeneratingAudio ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t("Đang tạo giọng đọc AI...")}</span>
            </>
          ) : slide.audioFile ? (
            <>
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{t("Tạo lại Audio cho Slide {0}", slide.index)}</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5" />
              <span>{t("Tạo Audio cho Slide {0}", slide.index)}</span>
            </>
          )}
        </button>

        {slide.audioStatus === 'error' && slide.audioError && (
          <div className="flex items-start gap-2 p-2.5 rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-[11px] text-red-700 dark:text-red-300">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{t(slide.audioError)}</span>
          </div>
        )}

        {/* Audio Player when WAV exists */}
        {audioUrl ? (
          <div className="rounded-lg border border-slate-200 dark:border-[#243044] bg-slate-50 dark:bg-[#0B0F17] p-3 space-y-2.5">
            <audio
              ref={audioRef}
              src={audioUrl}
              onTimeUpdate={(e) => setAudioCurrent(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) {
                  setAudioTotal(e.currentTarget.duration);
                }
              }}
              onEnded={() => {
                setAudioPlaying(false);
                setAudioCurrent(0);
              }}
            />

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={toggleSlideAudioPlay}
                className="w-8 h-8 rounded-md bg-blue-600 hover:bg-blue-500 text-white flex items-center justify-center shrink-0 transition-colors"
                aria-label={audioPlaying ? t("Tạm dừng audio") : t("Nghe thử audio")}
              >
                {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              </button>

              <div className="flex-1 min-w-0 space-y-1">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, audioTotal || slide.audioDuration || 1)}
                  step={0.05}
                  value={Math.min(audioCurrent, audioTotal || slide.audioDuration || 1)}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    setAudioCurrent(val);
                    if (audioRef.current) audioRef.current.currentTime = val;
                  }}
                  className="w-full h-1.5 accent-blue-600 cursor-pointer"
                />
                <div className="flex justify-between font-mono-tabular text-[10px] text-slate-500 dark:text-slate-400">
                  <span>{formatTimecode(audioCurrent)}</span>
                  <span>{formatTimecode(audioTotal || slide.audioDuration || 0)}</span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 pt-1 border-t border-slate-200 dark:border-[#1E293B]">
              {audioDownloadUrl && (
                <a
                  href={audioDownloadUrl}
                  download={slide.audioFile}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] transition-colors"
                >
                  <Download className="w-3 h-3" />
                  <span>{t("Tải WAV")}</span>
                </a>
              )}
              <button
                type="button"
                disabled={isExportingSlide}
                onClick={() => onExportSingleSlide(slide.index)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded text-[11px] font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-45 transition-colors"
              >
                {isExportingSlide ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Film className="w-3 h-3" />
                )}
                <span>{t("Xuất MP4 slide")}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-[#243044] p-3 text-center space-y-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {slide.notes.trim()
                ? t("Nhấn nút phía trên để tạo file WAV giọng đọc AI cho slide này.")
                : t("Slide này chưa có ghi chú. Khi xuất video, slide sẽ hiển thị theo thời lượng mặc định không tiếng.")}
            </p>
            <button
              type="button"
              disabled={isExportingSlide}
              onClick={() => onExportSingleSlide(slide.index)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-[#2B384F]"
            >
              {isExportingSlide ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Film className="w-3 h-3" />
              )}
              <span>{t("Xuất MP4 riêng slide này")}</span>
            </button>
          </div>
        )}
      </section>

      <details className="border-t border-slate-200 dark:border-white/10"><summary className="px-4 py-3 text-xs font-semibold cursor-pointer">{t("Thiết lập giọng đọc · {0}", activeVoice.voiceName)}</summary>
      {/* Section 2: AI Voice Settings (Global vs Per-Slide Override) */}
      <section className="p-4 border-b border-slate-200 dark:border-[#243044] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">{t("Cấu hình Giọng đọc AI")}</h3>
        </div>

        {/* Scope toggle: Global vs Custom per slide */}
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#243044] text-[11px]">
          <button
            type="button"
            onClick={() => onUpdateSlideVoice(slide.index, false)}
            className={`py-1.5 px-2 rounded font-medium transition-colors whitespace-nowrap ${
              !slide.useCustomVoice
                ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >{t("Mặc định toàn bài")}</button>
          <button
            type="button"
            onClick={() =>
              onUpdateSlideVoice(slide.index, true, slide.voiceOverride || { ...project.globalVoice })
            }
            className={`py-1.5 px-2 rounded font-medium transition-colors whitespace-nowrap ${
              slide.useCustomVoice
                ? 'bg-white dark:bg-[#1E293B] text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
            }`}
          >{t("Tùy chỉnh riêng slide")}</button>
        </div>

        {/* Voice selector */}
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">{t("Giọng đọc (Gemini TTS)")}</label>
          <select
            value={activeVoice.voiceName}
            onChange={(e) => handleVoiceFieldChange({ voiceName: e.target.value as VoiceName })}
            className="w-full rounded-md border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {VOICE_OPTIONS.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label} — {t(v.genderLabel)}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {t(selectedVoiceMeta.description)}
          </p>
        </div>

        {/* Language & Style */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">{t("Ngôn ngữ")}</label>
            <select
              value={activeVoice.language}
              onChange={(e) => handleVoiceFieldChange({ language: e.target.value as LanguageHint })}
              className="w-full rounded-md border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {LANGUAGE_OPTIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {t(l.label)}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">{t("Cách ngắt nghỉ")}</label>
            <select
              value={activeVoice.pauseStyle}
              onChange={(e) => handleVoiceFieldChange({ pauseStyle: e.target.value as PauseStyle })}
              className="w-full rounded-md border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-2 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {PAUSE_OPTIONS.map((p) => (
                <option key={p.id} value={p.id}>
                  {t(p.label)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">{t("Phong cách đọc")}</label>
          <select
            value={activeVoice.style}
            onChange={(e) => handleVoiceFieldChange({ style: e.target.value as SpeakingStyle })}
            className="w-full rounded-md border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {STYLE_OPTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {t(s.label)}
              </option>
            ))}
          </select>
        </div>

        {/* Speed slider */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-slate-600 dark:text-slate-400">{t("Tốc độ đọc")}</span>
            <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-100">
              {activeVoice.speed.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={1.5}
            step={0.05}
            value={activeVoice.speed}
            onChange={(e) => handleVoiceFieldChange({ speed: parseFloat(e.target.value) })}
            className="w-full h-1.5 accent-blue-600 cursor-pointer"
          />
          <div className="flex justify-between text-[10px] font-mono-tabular text-slate-400">
            <span>{t("0.75x Chậm")}</span>
            <span>{t("1.00x Chuẩn")}</span>
            <span>1.50x Nhanh</span>
          </div>
        </div>

        {/* Optional custom reading instruction */}
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-400">{t("Ghi chú phong cách bổ sung (tùy chọn)")}</label>
          <input
            type="text"
            value={activeVoice.customStyleNote || ''}
            onChange={(e) => handleVoiceFieldChange({ customStyleNote: e.target.value })}
            placeholder={t("VD: Nhấn mạnh các con số, giọng trang trọng...")}
            className="w-full rounded-md border border-slate-200 dark:border-[#2A374E] bg-slate-50 dark:bg-[#0B0F17] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </section>

      </details>
      <details className="border-t border-slate-200 dark:border-white/10"><summary className="px-4 py-3 text-xs font-semibold cursor-pointer">{t("Vị trí và cắt track voice")}</summary><AudioTimingPanel key={`audio:${project.id}:${slide.id}`} project={project} slide={slide} onChange={onSetAudioEdit} /></details>
      <section className="p-4 space-y-3 border-t border-slate-200 dark:border-white/10"><h3 className="text-xs font-semibold">{t("Cả bài thuyết trình")}</h3><button className="studio-secondary w-full justify-center" disabled={batchActive || !project.slides.some(s => s.notes.trim() && s.audioStatus !== 'ready')} onClick={() => onGenerateAllAudio('pending')}>{t("Tạo voice còn thiếu / cần cập nhật")}</button><details className="text-xs"><summary className="cursor-pointer text-slate-500 py-1">{t("Tùy chọn hàng loạt")}</summary><button className="studio-secondary w-full justify-center mt-2" disabled={batchActive} onClick={() => onGenerateAllAudio('all')}>{t("Tạo lại voice toàn bộ slide")}</button></details><a className="studio-secondary justify-center w-full" href={getAudioZipDownloadUrl(project.id)} download>{t("Tải tất cả audio (.ZIP)")}</a></section>
      </>}
      {activeTool === 'motion' && <>
      {/* Section 4: Auto-Animation & AI Motion Choreography */}
      <section className="p-4 border-t border-slate-200 dark:border-[#243044] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-blue-500" />
            <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100">{t("Chuyển động & Animation")}</h2>
          </div>
          <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1A2232] text-slate-600 dark:text-slate-300">
            {slide.sceneElementCount ? t("{0} thực thể", slide.sceneElementCount) : 'Ken Burns'}
            {slide.motionChoreographedBy === 'ai' ? ' · AI' : ''}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {MOTION_PRESET_OPTIONS.map((opt) => {
            const active = (project.videoSettings.motionPreset || 'smooth') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={isChoreographing}
                onClick={() => onUpdateMotionPreset(opt.id)}
                title={t(opt.description)}
                className={`px-2.5 py-1.5 rounded-md border text-[11px] font-medium text-left transition-colors ${
                  active
                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-[#2B384F] bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-[#3A4D6D]'
                }`}
              >
                {t(opt.label)}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isChoreographing}
            onClick={() => onChoreographSlide(slide.index)}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border border-blue-200 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 hover:bg-blue-100/80 dark:hover:bg-blue-500/20 disabled:opacity-45 transition-colors"
          >
            {isChoreographing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>{t("AI biên đạo slide")}</span>
          </button>
          <button
            type="button"
            disabled={isChoreographing}
            onClick={onChoreographAll}
            className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium border border-slate-200 dark:border-[#2B384F] bg-white dark:bg-[#161E2E] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1E293B] disabled:opacity-45 transition-colors"
          >
            {isChoreographing ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Wand2 className="w-3 h-3 text-blue-500" />
            )}
            <span>{t("AI toàn bộ")}</span>
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">{t("Mỗi thực thể (tiêu đề, văn bản, hình ảnh, bảng) tự động có hiệu ứng xuất hiện & chuyển động mượt khớp lời thoại ở cả bản Xem trước Video và file MP4 xuất ra.")}</p>
      </section>
      </>}
    </aside>
  );
}
