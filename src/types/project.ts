export type VoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export type SpeakingStyle =
  | 'professional'
  | 'warm_storyteller'
  | 'energetic_presenter'
  | 'calm_educator'
  | 'news_anchor';

export type PauseStyle = 'natural' | 'tight' | 'deliberate';

export type LanguageHint = 'vi' | 'en' | 'auto' | 'ja' | 'ko' | 'fr' | 'zh';

export interface VoiceConfig {
  voiceName: VoiceName;
  language: LanguageHint;
  speed: number; // 0.75 to 1.5
  style: SpeakingStyle;
  pauseStyle: PauseStyle;
  customStyleNote?: string;
}

export type AudioStatus = 'idle' | 'generating' | 'ready' | 'stale' | 'error';

export type TransitionType = 'none' | 'fade' | 'slide' | 'dissolve';

export type VideoResolution = '720p' | '1080p' | '4k';

export type MotionPreset = 'none' | 'minimal' | 'smooth' | 'dynamic' | 'designer';

export type ElementEntrance =
  | 'none'
  | 'fadeIn'
  | 'fadeUp'
  | 'fadeDown'
  | 'slideLeft'
  | 'slideRight'
  | 'zoomIn'
  | 'pop';

export type ElementIdleMotion = 'none' | 'float' | 'pulse' | 'panSlow';

export type SceneElementKind = 'title' | 'subtitle' | 'text' | 'image' | 'table' | 'shape' | 'group';

export interface ElementAnimation {
  entrance: ElementEntrance;
  delay: number; // seconds from slide start
  duration: number; // seconds (0.3 - 1.2)
  idleMotion: ElementIdleMotion;
}

export interface SlideSceneElement {
  id: string;
  kind: SceneElementKind;
  label: string;
  bbox: { x: number; y: number; w: number; h: number };
  svgMarkup: string;
  imageFile?: string; // Transparent PNG exported natively by PowerPoint
  imageBounds?: { x: number; y: number; w: number; h: number }; // Raster bounds, independent of animation pivot
  nativeBuild?: boolean; // Cumulative native PowerPoint frame: fade only, in build order
  animation: ElementAnimation;
}

export interface SlideScene {
  width: number;
  height: number;
  defsSvg: string;
  backgroundSvg: string;
  backgroundImageFile?: string; // Clean background PNG exported natively by PowerPoint
  renderSource?: 'ooxml' | 'powerpoint-layers';
  renderVersion?: number;
  renderWarning?: string;
  missingFonts?: string[];
  elements: SlideSceneElement[];
  choreographedBy?: 'auto' | 'ai' | 'manual';
}

export interface VideoSettings {
  preDelay: number; // seconds before audio starts on each slide
  postDelay: number; // seconds after audio ends on each slide
  silentSlideDuration: number; // default seconds for slides with no audio
  transition: TransitionType;
  transitionDuration: number; // seconds (0.3 - 1.5)
  resolution: VideoResolution;
  motionPreset?: MotionPreset; // default: 'smooth'
}

export interface SlideVideoClip {
  fileName: string;
  originalName: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  muted: boolean;
  parts?: VideoClipPart[];
  replacesSlide?: boolean;
}

export interface VideoClipPart {
  start: number;
  end: number;
}

export interface VideoClipEdit {
  fileName: string;
  parts?: VideoClipPart[] | null;
  replacesSlide?: boolean;
}

export interface AudioEdit {
  timelineStart: number; // Absolute seconds on the project timeline.
  trimStart: number; // Source seconds, inclusive.
  trimEnd: number; // Source seconds, exclusive.
}

export interface SlideItem {
  hasPowerPointAnimation?: boolean;
  audioEdit?: AudioEdit;
  audioParts?: AudioEdit[]; // Explicit timeline clips. An empty list excludes this narration.
  durationOverride?: number; // Seconds for slide presentation, before any demo clip.
  videoClip?: SlideVideoClip; // Plays after the visual slide presentation; narration is independent.
  id: string;
  index: number; // 1-based
  title: string;
  imageFile: string; // e.g., slide_001.png
  imageUpdatedAt: number;
  sceneFile?: string; // e.g., slide_001.scene.json
  sceneElementCount?: number;
  motionChoreographedBy?: 'auto' | 'ai' | 'manual';
  originalNotes: string;
  notes: string;
  useCustomVoice: boolean;
  voiceOverride?: VoiceConfig;
  audioStatus: AudioStatus;
  audioFile?: string; // e.g., slide_001.wav
  audioDuration?: number; // real seconds measured from WAV
  audioGeneratedAt?: number;
  audioSourceNotes?: string; // notes snapshot when audio was generated
  audioError?: string;
  textEdits?: Record<string, TextBoxEdit>;
  visualOverride?: boolean;
  textEditor?: {
    backgroundFile: string;
    nativeFiles: Record<string, string>;
    nativeBoxes: EditableTextBox[];
    snapshotFiles?: Record<string, string>;
    snapshotSignatures?: Record<string, string>;
  };
}

export interface TextBoxEdit {
  text?: string;
  fontFamily?: string;
  fontSize?: number; // points
  color?: string;
  bold?: boolean;
  italic?: boolean;
  opacity?: number;
  wordWrap?: boolean;
  width?: number; // canvas pixels; preserves horizontal center
  height?: number;
  alignment?: 'left' | 'center' | 'right';
  x?: number;
  y?: number;
}

export interface EditableTextBox {
  id: string;
  name: string;
  text: string;
  bbox: { x: number; y: number; w: number; h: number };
  style: Required<Omit<TextBoxEdit, 'text' | 'width' | 'height' | 'x' | 'y'>>;
  mixedStyle: boolean;
  edited: boolean;
  pointScale?: number;
  insets?: { left: number; right: number; top: number; bottom: number };
  lineHeight?: number;
  verticalAnchor?: 'top' | 'middle' | 'bottom';
  rasterFile?: string;
}

export type RenderEngine = 'powerpoint' | 'libreoffice' | 'ooxml' | 'pdf';

export interface ProjectData {
  id: string;
  name: string;
  originalFileName: string;
  createdAt: number;
  updatedAt: number;
  slideWidth: number;
  slideHeight: number;
  renderEngine: RenderEngine;
  globalVoice: VoiceConfig;
  videoSettings: VideoSettings;
  slides: SlideItem[];
  slideListRevision?: number; // Incremented when a slide is removed; PPTX slide indices remain stable.
  lastExportFile?: string;
  lastExportAt?: number;
  lastExportResolution?: VideoResolution;
  editedSourceFile?: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  originalFileName: string;
  slideCount: number;
  notesCount: number;
  readyAudioCount: number;
  updatedAt: number;
}

export interface ExportJobStatus {
  id: string;
  projectId: string;
  type: 'full' | 'slide';
  slideIndex?: number;
  status: 'queued' | 'running' | 'completed' | 'error';
  progress: number; // 0..100
  message: string;
  outputFile?: string;
  error?: string;
  startedAt: number;
  completedAt?: number;
}

export interface VoiceOption {
  id: VoiceName;
  label: string;
  gender: 'female' | 'male';
  genderLabel: string;
  description: string;
}

export const VOICE_OPTIONS: VoiceOption[] = [
  {
    id: 'Kore',
    label: 'Kore',
    gender: 'female',
    genderLabel: 'Giọng nữ',
    description: 'Rõ ràng, chuyên nghiệp, phù hợp thuyết trình doanh nghiệp và giảng dạy',
  },
  {
    id: 'Zephyr',
    label: 'Zephyr',
    gender: 'female',
    genderLabel: 'Giọng nữ',
    description: 'Ấm áp, tự nhiên, mềm mại, phù hợp kể chuyện và đào tạo trực tuyến',
  },
  {
    id: 'Puck',
    label: 'Puck',
    gender: 'male',
    genderLabel: 'Giọng nam',
    description: 'Tươi sáng, năng động, thu hút cho giới thiệu sản phẩm và pitch deck',
  },
  {
    id: 'Charon',
    label: 'Charon',
    gender: 'male',
    genderLabel: 'Giọng nam',
    description: 'Trầm ổn, điềm đạm, tin cậy cho báo cáo phân tích và tài liệu kỹ thuật',
  },
  {
    id: 'Fenrir',
    label: 'Fenrir',
    gender: 'male',
    genderLabel: 'Giọng nam',
    description: 'Mạnh mẽ, dứt khoát, rõ nhịp cho bài phát biểu và hội thảo',
  },
];

export const STYLE_OPTIONS: { id: SpeakingStyle; label: string; prompt: string }[] = [
  {
    id: 'professional',
    label: 'Thuyết trình chuyên nghiệp',
    prompt: 'Clear, articulate, confident business presentation narration',
  },
  {
    id: 'calm_educator',
    label: 'Giảng dạy rõ ràng, dễ hiểu',
    prompt: 'Calm, patient, structured educator voice explaining concepts clearly',
  },
  {
    id: 'energetic_presenter',
    label: 'Sôi nổi, truyền cảm hứng',
    prompt: 'Engaging, warm, energetic keynote speaker with natural emphasis',
  },
  {
    id: 'warm_storyteller',
    label: 'Ấm áp, gần gũi',
    prompt: 'Warm, friendly, conversational storyteller tone',
  },
  {
    id: 'news_anchor',
    label: 'Bản tin chuẩn mực',
    prompt: 'Crisp, neutral, authoritative broadcast news anchor delivery',
  },
];

export const PAUSE_OPTIONS: { id: PauseStyle; label: string; prompt: string }[] = [
  {
    id: 'natural',
    label: 'Ngắt nghỉ tự nhiên',
    prompt: 'Use natural breathing pauses at commas and full sentences.',
  },
  {
    id: 'tight',
    label: 'Nhịp gọn, liền mạch',
    prompt: 'Keep pauses brief and brisk between phrases for tight pacing.',
  },
  {
    id: 'deliberate',
    label: 'Ngắt nhịp chậm, nhấn ý',
    prompt: 'Use deliberate, unhurried pauses between sentences so listeners can absorb each point.',
  },
];

export const LANGUAGE_OPTIONS: { id: LanguageHint; label: string }[] = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'Tiếng Anh (English)' },
  { id: 'auto', label: 'Tự động theo văn bản' },
  { id: 'ja', label: 'Tiếng Nhật (日本語)' },
  { id: 'ko', label: 'Tiếng Hàn (한국어)' },
  { id: 'zh', label: 'Tiếng Trung (中文)' },
  { id: 'fr', label: 'Tiếng Pháp (Français)' },
];

export const DEFAULT_VOICE_CONFIG: VoiceConfig = {
  voiceName: 'Kore',
  language: 'vi',
  speed: 1.0,
  style: 'professional',
  pauseStyle: 'natural',
  customStyleNote: '',
};

export const MOTION_PRESET_OPTIONS: {
  id: MotionPreset;
  label: string;
  description: string;
}[] = [
  {
    id: 'designer',
    label: 'UI Designer (Figma)',
    description: 'Con trỏ chuột lướt chọn, hiện khung xanh + nút kéo góc và thả từng thực thể vào slide',
  },
  {
    id: 'smooth',
    label: 'Mượt mà (Tự động)',
    description: 'Tiêu đề trượt lên, ảnh zoom & nổi nhẹ, nội dung hiện dần theo nhịp đọc',
  },
  {
    id: 'dynamic',
    label: 'Năng động',
    description: 'Chuyển động rõ nét, pop-in dứt khoát, phù hợp pitch deck & giới thiệu sản phẩm',
  },
  {
    id: 'minimal',
    label: 'Tối giản',
    description: 'Fade nhẹ tinh tế, ít dịch chuyển, phù hợp báo cáo chuyên nghiệp',
  },
  {
    id: 'none',
    label: 'Tắt (Slide tĩnh)',
    description: 'Giữ nguyên slide tĩnh không hoạt ảnh thực thể (xuất MP4 nhanh nhất)',
  },
];

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = {
  preDelay: 0.4,
  postDelay: 0.6,
  silentSlideDuration: 4.0,
  transition: 'fade',
  transitionDuration: 0.5,
  resolution: '1080p',
  motionPreset: 'smooth',
};

export function padSlideNumber(index: number): string {
  return String(index).padStart(3, '0');
}

export const MIN_SLIDE_DURATION = 0.5;
export const MAX_SLIDE_DURATION = 600;

export function getSlideAutomaticDuration(slide: SlideItem, settings: VideoSettings): number {
  if (slide.audioFile && slide.audioDuration && slide.audioDuration > 0) {
    return Math.max(0.5, settings.preDelay + slide.audioDuration + settings.postDelay);
  }
  return Math.max(1.0, settings.silentSlideDuration);
}

export function getSlidePresentationDuration(slide: SlideItem, settings: VideoSettings): number {
  const value = slide.durationOverride;
  return typeof value === 'number' && Number.isFinite(value) && value >= MIN_SLIDE_DURATION && value <= MAX_SLIDE_DURATION
    ? value : getSlideAutomaticDuration(slide, settings);
}

export function getSlideEffectiveDuration(slide: SlideItem, settings: VideoSettings): number {
  return getSlideVideoStart(slide, settings) + (slide.videoClip ? getVideoClipDuration(slide.videoClip) : 0);
}

export function getSlideVideoStart(slide: SlideItem, settings: VideoSettings): number {
  return slide.videoClip?.replacesSlide ? 0 : getSlidePresentationDuration(slide, settings);
}

export const MIN_VIDEO_PART_DURATION = 0.1;
export const MAX_VIDEO_PARTS = 32;

export function getVideoClipParts(clip: SlideVideoClip): VideoClipPart[] {
  return clip.parts ?? [{ start: 0, end: clip.duration }];
}

export function getVideoClipDuration(clip: SlideVideoClip): number {
  return getVideoClipParts(clip).reduce((total, part) => total + part.end - part.start, 0);
}

export function getVideoClipFrame(clip: SlideVideoClip, elapsed: number) {
  const parts = getVideoClipParts(clip);
  let offset = Math.max(0, elapsed);
  for (const [index, part] of parts.entries()) {
    const length = part.end - part.start;
    if (offset < length || index === parts.length - 1) {
      return { index, part, time: part.start + Math.min(length, offset), ended: offset >= length };
    }
    offset -= length;
  }
  return null;
}

export interface TimelineSegment {
  slide: SlideItem;
  startTime: number;
  endTime: number;
  duration: number;
  clipStart: number;
  audioStart: number;
  audioEnd: number;
  audioSourceStart: number;
  audioSourceEnd: number;
  audioClips: TimelineAudioClip[];
}
export interface TimelineAudioClip extends AudioEdit {
  id: string;
  part: number;
  slide: SlideItem;
  endTime: number;
}
export const MIN_AUDIO_DURATION = 0.1;
export const MAX_AUDIO_START = 86400;
export const MAX_AUDIO_PARTS = 32;

export function normalizeAudioEdit(input: unknown, sourceDuration: number): AudioEdit | null {
  const edit = input as Partial<AudioEdit> | null;
  if (!edit || !(sourceDuration > 0)) return null;
  const { timelineStart, trimStart, trimEnd } = edit;
  if (typeof timelineStart !== 'number' || !Number.isFinite(timelineStart) || timelineStart < 0 || timelineStart > MAX_AUDIO_START ||
      typeof trimStart !== 'number' || !Number.isFinite(trimStart) || trimStart < 0 ||
      typeof trimEnd !== 'number' || !Number.isFinite(trimEnd) || trimEnd > sourceDuration + 0.001) return null;
  const end = Math.min(trimEnd, sourceDuration);
  return end - trimStart >= Math.min(MIN_AUDIO_DURATION, sourceDuration) - 0.00001 ? { timelineStart, trimStart, trimEnd: end } : null;
}

export function getAudioEdit(slide: SlideItem, defaultStart: number): AudioEdit | null {
  if (!slide.audioFile || !slide.audioDuration || slide.audioDuration <= 0) return null;
  const sourceDuration = slide.audioDuration;
  return normalizeAudioEdit(slide.audioEdit, sourceDuration) ?? { timelineStart: defaultStart, trimStart: 0, trimEnd: sourceDuration };
}

export function buildProjectTimeline(slides: SlideItem[], settings: VideoSettings): { segments: TimelineSegment[]; totalDuration: number; visualDuration: number } {
  const segments: TimelineSegment[] = [];
  let cursor = 0;
  for (const slide of slides) {
    const duration = getSlideEffectiveDuration(slide, settings);
    const previous = segments.at(-1);
    if (previous && settings.transition !== 'none') cursor -= Math.min(Math.max(0, settings.transitionDuration), previous.duration * 0.4, duration * 0.4);
    const startTime = Math.max(0, cursor);
    const audio = getAudioEdit(slide, startTime + settings.preDelay);
    const parts = audio ? (slide.audioParts ?? [audio]) : [];
    const audioClips = parts.flatMap((part, index) => {
      const bounds = normalizeAudioEdit(part, slide.audioDuration ?? 0);
      return bounds ? [{ ...bounds, id: `${slide.id}:${index}`, part: index, slide, endTime: bounds.timelineStart + bounds.trimEnd - bounds.trimStart }] : [];
    });
    segments.push({ slide, startTime, endTime: startTime + duration, duration,
      clipStart: startTime + getSlideVideoStart(slide, settings),
      audioStart: audioClips[0]?.timelineStart ?? startTime,
      audioEnd: audioClips.length ? Math.max(...audioClips.map(clip => clip.endTime)) : startTime,
      audioSourceStart: audioClips[0]?.trimStart ?? 0, audioSourceEnd: audioClips[0]?.trimEnd ?? 0,
      audioClips,
    });
    cursor = startTime + duration;
  }
  return { segments, visualDuration: cursor, totalDuration: Math.max(cursor, ...segments.map(s => s.audioEnd), 0) };
}

// Freeze existing narration positions before any visual edit; slide resizing never trims voice.
export function freezeAudioPlacements(project: ProjectData): void {
  for (const segment of buildProjectTimeline(project.slides, project.videoSettings).segments) {
    if (segment.audioClips.length && !segment.slide.audioParts) {
      segment.slide.audioEdit = { timelineStart: segment.audioStart, trimStart: segment.audioSourceStart, trimEnd: segment.audioSourceEnd };
    }
  }
}

export function getTimelineTotalDuration(slides: SlideItem[], settings: VideoSettings): number {
  return buildProjectTimeline(slides, settings).totalDuration;
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10 + 1e-6);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
