import { computeElementMotionFrame, buildSvgElementTransformAttr } from './motionCore.js';
export { computeElementMotionFrame, buildSvgElementTransformAttr, computeDesignerCursorState, computeKenBurnsTransform } from './motionCore.js';
export type { ComputedMotionFrame, DesignerCursorState } from './motionCore.js';
import type {
  ElementAnimation,
  ElementEntrance,
  ElementIdleMotion,
  MotionPreset,
  SlideScene,
  SlideSceneElement,
} from '../types/project.ts';

/**
 * Automatically choreographs entrance & idle animations for every entity on a slide
 * based on entity type (title, image, text, table, shape), spatial reading order,
 * slide duration, and selected motion preset.
 */
function clamp(v: number, min: number, max: number): number { return Math.min(max, Math.max(min, v)); }

export function autoChoreographElements(
  elements: SlideSceneElement[],
  slideDuration: number,
  preset: MotionPreset = 'smooth',
  canvasWidth = 1920
): SlideSceneElement[] {
  if (elements.length === 0) return [];

  // Cumulative PowerPoint builds already contain preceding content. Keep their sequence
  // and crossfade full frames so text never moves separately from its card or diagram.
  if (elements.some((el) => el.nativeBuild)) {
    const duration = preset === 'none' ? 0.01 : 0.45;
    const available = Math.max(0, Math.min(3.5, slideDuration * 0.55) - duration);
    return elements.map((el, index) => ({
      ...el,
      animation: {
        entrance: preset === 'none' ? 'none' : 'fadeIn',
        delay: preset === 'none' ? 0 : index * available / Math.max(1, elements.length - 1),
        duration,
        idleMotion: 'none',
      },
    }));
  }

  if (preset === 'none') {
    return elements.map((el) => ({
      ...el,
      animation: {
        entrance: 'none',
        delay: 0,
        duration: 0.01,
        idleMotion: 'none',
      },
    }));
  }

  // Sort indices in natural presentation order: titles first, then top-to-bottom, left-to-right
  const priorityOf = (el: SlideSceneElement): number => {
    if (el.kind === 'title') return 0;
    if (el.kind === 'subtitle') return 1;
    if (el.kind === 'shape' && el.bbox.w * el.bbox.h > canvasWidth * 350) return 2;
    if (el.kind === 'image') return 3;
    if (el.kind === 'table') return 4;
    return 5;
  };

  const orderIndices = elements
    .map((el, idx) => ({ el, idx }))
    .sort((a, b) => {
      const pa = priorityOf(a.el);
      const pb = priorityOf(b.el);
      if (pa !== pb) return pa - pb;
      const rowDiff = Math.round(a.el.bbox.y / 80) - Math.round(b.el.bbox.y / 80);
      if (rowDiff !== 0) return rowDiff;
      return a.el.bbox.x - b.el.bbox.x;
    });

  const safeDur = Math.max(1.5, slideDuration);
  // Spread entrances across at most 55% of slide duration (capped at 4.5s so content appears promptly)
  const entranceWindow = Math.min(4.5, Math.max(0.8, safeDur * 0.55));
  const count = orderIndices.length;
  const step = count > 1 ? entranceWindow / (count - 1) : 0;

  const baseDuration =
    preset === 'designer'
      ? 0.52
      : preset === 'dynamic'
        ? 0.55
        : preset === 'minimal'
          ? 0.48
          : 0.65;

  const result = elements.map((el) => ({ ...el }));

  orderIndices.forEach(({ el, idx }, rank) => {
    const centerX = el.bbox.x + el.bbox.w / 2;
    const isLeftHalf = centerX < canvasWidth * 0.45;
    const isRightHalf = centerX > canvasWidth * 0.55;

    let entrance: ElementEntrance = 'fadeUp';
    let idleMotion: ElementIdleMotion = 'none';

    if (preset === 'designer') {
      if (el.kind === 'title' || el.kind === 'subtitle') {
        entrance = 'fadeUp';
      } else if (el.kind === 'image') {
        entrance = 'pop';
        idleMotion = 'none';
      } else if (el.kind === 'table') {
        entrance = 'zoomIn';
      } else {
        entrance = isLeftHalf ? 'slideRight' : isRightHalf ? 'slideLeft' : 'pop';
      }
    } else if (preset === 'minimal') {
      entrance = el.kind === 'title' ? 'fadeUp' : 'fadeIn';
      idleMotion = 'none';
    } else if (preset === 'dynamic') {
      if (el.kind === 'title') {
        entrance = 'fadeDown';
      } else if (el.kind === 'subtitle') {
        entrance = 'fadeUp';
      } else if (el.kind === 'image') {
        entrance = 'pop';
        idleMotion = 'none';
      } else if (el.kind === 'table') {
        entrance = 'zoomIn';
      } else if (el.kind === 'shape') {
        entrance = 'zoomIn';
        idleMotion = 'none';
      } else {
        entrance = isLeftHalf ? 'slideRight' : isRightHalf ? 'slideLeft' : 'fadeUp';
      }
    } else {
      // 'smooth' default
      if (el.kind === 'title') {
        entrance = 'fadeUp';
      } else if (el.kind === 'subtitle') {
        entrance = 'fadeUp';
      } else if (el.kind === 'image') {
        entrance = isRightHalf ? 'slideLeft' : isLeftHalf ? 'slideRight' : 'zoomIn';
        idleMotion = 'none';
      } else if (el.kind === 'table') {
        entrance = 'fadeUp';
      } else if (el.kind === 'shape') {
        entrance = 'fadeIn';
      } else {
        entrance = 'fadeUp';
      }
    }

    const delay =
      rank === 0
        ? 0.05
        : Number(clamp(0.05 + rank * Math.min(step, preset === 'dynamic' ? 0.45 : 0.65), 0.05, Math.max(0.2, safeDur - baseDuration - 0.15)).toFixed(2));

    const animation: ElementAnimation = {
      entrance,
      delay,
      duration: baseDuration,
      idleMotion,
    };

    result[idx] = {
      ...el,
      animation,
    };
  });

  return result;
}

/**
 * Renders the full animated SVG document for a given timestamp `localTime`.
 * Used by server/videoService.ts with @resvg/resvg-js to render crisp MP4 frames.
 */
export function composeAnimatedSlideSvg(
  scene: SlideScene,
  localTime: number,
  slideDuration: number,
  preset: MotionPreset = 'smooth'
): string {
  const renderedElements = scene.elements.map((el) => {
    const frame = computeElementMotionFrame(el, localTime, slideDuration, preset, scene);
    if (frame.opacity <= 0.001) return '';
    const transformAttr = buildSvgElementTransformAttr(frame);
    const opacityAttr = frame.opacity < 0.999 ? ` opacity="${frame.opacity}"` : '';
    return `<g${opacityAttr}${transformAttr}>${el.svgMarkup}</g>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">
  <defs>${scene.defsSvg}</defs>
  ${scene.backgroundSvg}
  ${renderedElements.join('\n  ')}
</svg>`;
}

/**
 * Checks whether a scene has any active animation changes after `localTime`.
 * Allows videoService to reuse the last rendered frame buffer during static tails.
 */
export function isSceneStaticAfter(
  scene: SlideScene,
  localTime: number,
  preset: MotionPreset
): boolean {
  if (preset === 'none') return true;
  for (const el of scene.elements) {
    if (!el.animation) continue;
    if (el.animation.idleMotion !== 'none') return false;
    if (el.animation.entrance !== 'none' && localTime < el.animation.delay + el.animation.duration + 0.05) {
      return false;
    }
  }
  return true;
}
