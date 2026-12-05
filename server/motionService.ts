import fs from 'fs';
import {
  getSlideEffectiveDuration,
  padSlideNumber,
  type ElementAnimation,
  type ElementEntrance,
  type ElementIdleMotion,
  type MotionPreset,
  type ProjectData,
  type SlideItem,
  type SlideScene,
} from '../src/types/project.ts';
import { autoChoreographElements } from '../src/utils/slideMotion.ts';
import { createGeminiClient, markGeminiKeyCooldown, pickNextGeminiKey } from './geminiKeys.ts';
import { ensureProjectScenes } from './pptxService.ts';
import { getSlidesDir, resolveSafePath, saveProject } from './storage.ts';

const VALID_ENTRANCES = new Set<ElementEntrance>([
  'none',
  'fadeIn',
  'fadeUp',
  'fadeDown',
  'slideLeft',
  'slideRight',
  'zoomIn',
  'pop',
]);

const VALID_IDLE_MOTIONS = new Set<ElementIdleMotion>(['none', 'float', 'pulse', 'panSlow']);

export function loadSlideScene(projectId: string, slide: SlideItem): SlideScene | null {
  if (slide.visualOverride) return null;
  const slidesDir = getSlidesDir(projectId);
  const sceneFile = slide.sceneFile || `slide_${padSlideNumber(slide.index)}.scene.json`;
  const scenePath = resolveSafePath(slidesDir, sceneFile);
  if (!fs.existsSync(scenePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(scenePath, 'utf8')) as SlideScene;
  } catch {
    return null;
  }
}

export function saveSlideScene(projectId: string, slide: SlideItem, scene: SlideScene): string {
  const slidesDir = getSlidesDir(projectId);
  const sceneFile = slide.sceneFile || `slide_${padSlideNumber(slide.index)}.scene.json`;
  const scenePath = resolveSafePath(slidesDir, sceneFile);
  fs.writeFileSync(scenePath, JSON.stringify(scene), 'utf8');
  return sceneFile;
}

/**
 * Applies a MotionPreset to all slides in a project using instant rule-based auto-choreography.
 */
export async function applyMotionPresetToProject(
  project: ProjectData,
  preset: MotionPreset
): Promise<ProjectData> {
  const ready = await ensureProjectScenes(project, preset);
  ready.videoSettings.motionPreset = preset;

  for (const slide of ready.slides) {
    const scene = loadSlideScene(ready.id, slide);
    if (!scene) continue;
    const duration = getSlideEffectiveDuration(slide, ready.videoSettings);
    scene.elements = autoChoreographElements(scene.elements, duration, preset, scene.width);
    scene.choreographedBy = 'auto';
    slide.sceneFile = saveSlideScene(ready.id, slide, scene);
    slide.sceneElementCount = scene.elements.length;
    slide.motionChoreographedBy = 'auto';
  }

  saveProject(ready);
  return ready;
}

/**
 * Uses Gemini AI to choreograph per-element entrance delays, animations, and idle motions
 * so they synchronize with the slide's Speaker Notes and audio duration.
 * Falls back cleanly to rule-based auto-choreography if Gemini API is unavailable.
 */
export async function choreographSlideWithAi(
  project: ProjectData,
  slideIndex: number
): Promise<{ project: ProjectData; scene: SlideScene | null; usedAi: boolean; warning?: string }> {
  const ready = await ensureProjectScenes(project);
  const slide = ready.slides.find((s) => s.index === slideIndex);
  if (!slide) {
    throw new Error(`Không tìm thấy slide ${slideIndex}.`);
  }

  const scene = loadSlideScene(ready.id, slide);
  if (!scene || scene.elements.length === 0) {
    return {
      project: ready,
      scene,
      usedAi: false,
      warning: 'Slide này không có lớp thực thể tách rời (sẽ dùng hiệu ứng camera Ken Burns mượt).',
    };
  }

  const preset = ready.videoSettings.motionPreset || 'smooth';
  const duration = getSlideEffectiveDuration(slide, ready.videoSettings);
  const effectivePreset: MotionPreset = preset === 'none' ? 'smooth' : preset;

  // Native builds have an intentional sequence. AI must not reorder cumulative frames.
  if (scene.elements.some((el) => el.nativeBuild)) {
    ready.videoSettings.motionPreset = effectivePreset;
    scene.elements = autoChoreographElements(scene.elements, duration, effectivePreset, scene.width);
    scene.choreographedBy = 'auto';
    slide.sceneFile = saveSlideScene(ready.id, slide, scene);
    slide.motionChoreographedBy = 'auto';
    saveProject(ready);
    return { project: ready, scene, usedAi: false, warning: 'Slide có lớp chồng phức tạp: đã dùng hiệu ứng hiện dần từ PowerPoint để giữ nguyên bố cục.' };
  }

  const picked = pickNextGeminiKey();
  if (!picked) {
    scene.elements = autoChoreographElements(scene.elements, duration, effectivePreset, scene.width);
    scene.choreographedBy = 'auto';
    slide.sceneFile = saveSlideScene(ready.id, slide, scene);
    slide.motionChoreographedBy = 'auto';
    saveProject(ready);
    return {
      project: ready,
      scene,
      usedAi: false,
      warning: 'Chưa cấu hình GEMINI_API_KEY nên đã dùng biên đạo tự động thông minh.',
    };
  }
  const ai = createGeminiClient(picked.slot.key, false);

  const elementsSummary = scene.elements.map((el) => ({
    id: el.id,
    kind: el.kind,
    label: el.label,
    x: el.bbox.x,
    y: el.bbox.y,
    w: el.bbox.w,
    h: el.bbox.h,
  }));

  const prompt = `You are a motion-graphics director for presentation videos.
Given the slide entities and the speaker narration below, assign smooth, natural entrance timing and animations so each entity appears right when the speaker introduces that point.

Slide duration: ${duration.toFixed(2)} seconds
Motion style preset: ${effectivePreset} (minimal = subtle fades, smooth = polished slides/zooms, dynamic = energetic pops/slides)
Speaker Notes: ${slide.notes.trim() || '(No speaker notes — pace smoothly across the first half of the slide)'}

Slide entities (canvas ${scene.width}x${scene.height}):
${JSON.stringify(elementsSummary)}

Return ONLY valid JSON (no markdown fences) as an array of objects with exact schema:
[
  {
    "id": "el_1",
    "entrance": "fadeIn" | "fadeUp" | "fadeDown" | "slideLeft" | "slideRight" | "zoomIn" | "pop" | "none",
    "delay": number (0.05 to ${Math.max(0.5, duration - 0.8).toFixed(2)}),
    "duration": number (0.35 to 0.95),
    "idleMotion": "none" | "float" | "pulse" | "panSlow"
  }
]
Rules:
- Titles/subtitles appear first (0.05s - 0.35s).
- Images/charts look great with zoomIn/slideLeft/slideRight and idleMotion "float" or "panSlow".
- Text blocks should stay crisp with idleMotion "none" and appear sequentially matching the narration flow.
- Include every entity id from the input.`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        temperature: 0.3,
      },
    });

    const rawText = (response.text || '').trim();
    const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Array<{
      id?: string;
      entrance?: string;
      delay?: number;
      duration?: number;
      idleMotion?: string;
    }>;

    if (!Array.isArray(parsed)) {
      throw new Error('AI response is not an array');
    }

    const byId = new Map(parsed.map((item) => [item.id, item]));
    const fallbackElements = autoChoreographElements(
      scene.elements,
      duration,
      effectivePreset,
      scene.width
    );

    scene.elements = fallbackElements.map((el) => {
      const plan = byId.get(el.id);
      if (!plan) return el;
      const entrance = VALID_ENTRANCES.has(plan.entrance as ElementEntrance)
        ? (plan.entrance as ElementEntrance)
        : el.animation.entrance;
      const idleMotion = VALID_IDLE_MOTIONS.has(plan.idleMotion as ElementIdleMotion)
        ? (plan.idleMotion as ElementIdleMotion)
        : el.animation.idleMotion;
      const animDuration = Number(
        Math.min(1.1, Math.max(0.3, Number(plan.duration) || el.animation.duration)).toFixed(2)
      );
      const maxDelay = Math.max(0.1, duration - animDuration - 0.1);
      const delay = Number(
        Math.min(maxDelay, Math.max(0.05, Number(plan.delay) ?? el.animation.delay)).toFixed(2)
      );

      const animation: ElementAnimation = {
        entrance,
        delay,
        duration: animDuration,
        idleMotion,
      };
      return { ...el, animation };
    });

    scene.choreographedBy = 'ai';
    if (ready.videoSettings.motionPreset === 'none') {
      ready.videoSettings.motionPreset = 'smooth';
    }
    slide.sceneFile = saveSlideScene(ready.id, slide, scene);
    slide.sceneElementCount = scene.elements.length;
    slide.motionChoreographedBy = 'ai';
    saveProject(ready);

    return { project: ready, scene, usedAi: true };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
      markGeminiKeyCooldown(picked.slot, { isDaily: /PerDay|daily|RPD/i.test(raw) });
    } else if (/403|API_KEY_INVALID|PERMISSION_DENIED/i.test(raw)) {
      markGeminiKeyCooldown(picked.slot, { isInvalid: true });
    }
    console.warn(`AI choreography fallback for slide ${slideIndex}:`, err);
    scene.elements = autoChoreographElements(scene.elements, duration, effectivePreset, scene.width);
    scene.choreographedBy = 'auto';
    slide.sceneFile = saveSlideScene(ready.id, slide, scene);
    slide.motionChoreographedBy = 'auto';
    saveProject(ready);
    return {
      project: ready,
      scene,
      usedAi: false,
      warning: 'Không thể gọi Gemini AI, đã áp dụng biên đạo tự động thay thế.',
    };
  }
}

export async function updateSlideElementAnimation(
  project: ProjectData,
  slideIndex: number,
  elementId: string,
  patch: Partial<ElementAnimation>
): Promise<{ project: ProjectData; scene: SlideScene }> {
  const ready = await ensureProjectScenes(project);
  const slide = ready.slides.find((s) => s.index === slideIndex);
  if (!slide) {
    throw new Error(`Không tìm thấy slide ${slideIndex}.`);
  }
  const scene = loadSlideScene(ready.id, slide);
  if (!scene) {
    throw new Error('Slide này chưa có dữ liệu lớp thực thể.');
  }

  const target = scene.elements.find((e) => e.id === elementId);
  if (!target) {
    throw new Error(`Không tìm thấy thực thể ${elementId}.`);
  }

  target.animation = {
    entrance: VALID_ENTRANCES.has(patch.entrance as ElementEntrance)
      ? (patch.entrance as ElementEntrance)
      : target.animation.entrance,
    delay:
      patch.delay !== undefined
        ? Number(Math.max(0, Math.min(30, Number(patch.delay) || 0)).toFixed(2))
        : target.animation.delay,
    duration:
      patch.duration !== undefined
        ? Number(Math.max(0.2, Math.min(2, Number(patch.duration) || 0.6)).toFixed(2))
        : target.animation.duration,
    idleMotion: VALID_IDLE_MOTIONS.has(patch.idleMotion as ElementIdleMotion)
      ? (patch.idleMotion as ElementIdleMotion)
      : target.animation.idleMotion,
  };

  scene.choreographedBy = 'manual';
  slide.sceneFile = saveSlideScene(ready.id, slide, scene);
  slide.motionChoreographedBy = 'manual';
  saveProject(ready);

  return { project: ready, scene };
}
