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
  animation: ElementAnimation;
}

export interface SlideScene {
  width: number;
  height: number;
  defsSvg: string;
  backgroundSvg: string;
  backgroundImageFile?: string; // Clean background PNG exported natively by PowerPoint
  renderSource?: 'ooxml' | 'powerpoint-layers';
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

export interface SlideItem {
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
  lastExportFile?: string;
  lastExportAt?: number;
  lastExportResolution?: VideoResolution;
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
  motionPreset: 'designer',
};

export function padSlideNumber(index: number): string {
  return String(index).padStart(3, '0');
}

export function getSlideEffectiveDuration(slide: SlideItem, settings: VideoSettings): number {
  if (slide.audioFile && slide.audioDuration && slide.audioDuration > 0) {
    return Math.max(0.5, settings.preDelay + slide.audioDuration + settings.postDelay);
  }
  return Math.max(1.0, settings.silentSlideDuration);
}

export function getTimelineTotalDuration(slides: SlideItem[], settings: VideoSettings): number {
  if (slides.length === 0) return 0;
  let total = 0;
  const transitionOverlap =
    settings.transition === 'none' ? 0 : Math.max(0, settings.transitionDuration);
  for (let i = 0; i < slides.length; i++) {
    const dur = getSlideEffectiveDuration(slides[i], settings);
    total += dur;
    if (i > 0 && transitionOverlap > 0) {
      const prevDur = getSlideEffectiveDuration(slides[i - 1], settings);
      const effectiveOverlap = Math.min(transitionOverlap, prevDur * 0.4, dur * 0.4);
      total -= effectiveOverlap;
    }
  }
  return Math.max(0, total);
}

export function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}
