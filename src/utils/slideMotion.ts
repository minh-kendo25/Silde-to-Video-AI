import type {
  ElementAnimation,
  ElementEntrance,
  ElementIdleMotion,
  MotionPreset,
  SlideScene,
  SlideSceneElement,
} from '../types/project.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function easeOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

function easeOutBack(t: number): number {
  const p = clamp(t, 0, 1);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
}

/**
 * Automatically choreographs entrance & idle animations for every entity on a slide
 * based on entity type (title, image, text, table, shape), spatial reading order,
 * slide duration, and selected motion preset.
 */
export function autoChoreographElements(
  elements: SlideSceneElement[],
  slideDuration: number,
  preset: MotionPreset = 'smooth',
  canvasWidth = 1920
): SlideSceneElement[] {
  if (elements.length === 0) return [];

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
      idleMotion = el.kind === 'image' ? 'panSlow' : 'none';
    } else if (preset === 'dynamic') {
      if (el.kind === 'title') {
        entrance = 'fadeDown';
      } else if (el.kind === 'subtitle') {
        entrance = 'fadeUp';
      } else if (el.kind === 'image') {
        entrance = 'pop';
        idleMotion = 'float';
      } else if (el.kind === 'table') {
        entrance = 'zoomIn';
      } else if (el.kind === 'shape') {
        entrance = 'zoomIn';
        idleMotion = el.bbox.w < canvasWidth * 0.4 ? 'pulse' : 'none';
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
        idleMotion = 'float';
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

export interface ComputedMotionFrame {
  opacity: number;
  tx: number;
  ty: number;
  scale: number;
  originX: number;
  originY: number;
}

/**
 * Computes exact per-element opacity & 2D transform at timestamp `localTime` (in seconds)
 * within a slide. Used identically by React PreviewStage and Node/Resvg MP4 exporter.
 */
export function computeElementMotionFrame(
  el: SlideSceneElement,
  localTime: number,
  slideDuration: number,
  preset: MotionPreset = 'smooth'
): ComputedMotionFrame {
  const originX = el.bbox.x + el.bbox.w / 2;
  const originY = el.bbox.y + el.bbox.h / 2;

  if (preset === 'none' || !el.animation) {
    return { opacity: 1, tx: 0, ty: 0, scale: 1, originX, originY };
  }

  const { entrance, delay, duration, idleMotion } = el.animation;
  const safeDur = Math.max(0.05, duration || 0.6);
  const t = Math.max(0, localTime);

  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;

  const moveDist = preset === 'dynamic' ? 68 : preset === 'minimal' ? 24 : 44;

  if (entrance !== 'none') {
    if (t < delay) {
      opacity = 0;
      if (entrance === 'fadeUp') ty = moveDist;
      else if (entrance === 'fadeDown') ty = -moveDist;
      else if (entrance === 'slideLeft') tx = moveDist * 1.4;
      else if (entrance === 'slideRight') tx = -moveDist * 1.4;
      else if (entrance === 'zoomIn') scale = 0.88;
      else if (entrance === 'pop') scale = 0.78;
    } else if (t < delay + safeDur) {
      const raw = (t - delay) / safeDur;
      const e = entrance === 'pop' ? easeOutBack(raw) : easeOutCubic(raw);
      opacity = clamp(easeOutCubic(Math.min(1, raw * 1.35)), 0, 1);

      if (entrance === 'fadeUp') ty = moveDist * (1 - e);
      else if (entrance === 'fadeDown') ty = -moveDist * (1 - e);
      else if (entrance === 'slideLeft') tx = moveDist * 1.4 * (1 - e);
      else if (entrance === 'slideRight') tx = -moveDist * 1.4 * (1 - e);
      else if (entrance === 'zoomIn') scale = 0.88 + 0.12 * e;
      else if (entrance === 'pop') scale = 0.78 + 0.22 * e;
    }
  }

  // Subtle continuous idle motion after element enters so the slide stays alive
  if (idleMotion !== 'none' && t >= delay) {
    const idleTime = t - delay;
    const rampIn = clamp(idleTime / 0.8, 0, 1);
    const amp = preset === 'dynamic' ? 1.35 : preset === 'minimal' ? 0.6 : 1.0;

    if (idleMotion === 'float') {
      ty += Math.sin(idleTime * 1.65) * 7 * amp * rampIn;
      scale *= 1 + Math.sin(idleTime * 0.9) * 0.008 * amp * rampIn;
    } else if (idleMotion === 'pulse') {
      scale *= 1 + Math.sin(idleTime * 2.1) * 0.022 * amp * rampIn;
    } else if (idleMotion === 'panSlow') {
      const progress = clamp(t / Math.max(1, slideDuration), 0, 1);
      scale *= 1 + progress * 0.035 * amp;
    }
  }

  return {
    opacity: Number(clamp(opacity, 0, 1).toFixed(4)),
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
    scale: Number(scale.toFixed(5)),
    originX: Number(originX.toFixed(1)),
    originY: Number(originY.toFixed(1)),
  };
}

export function buildSvgElementTransformAttr(frame: ComputedMotionFrame): string {
  const parts: string[] = [];
  if (frame.tx !== 0 || frame.ty !== 0) {
    parts.push(`translate(${frame.tx} ${frame.ty})`);
  }
  if (Math.abs(frame.scale - 1) > 0.0001) {
    parts.push(
      `translate(${frame.originX} ${frame.originY}) scale(${frame.scale}) translate(${-frame.originX} ${-frame.originY})`
    );
  }
  return parts.length > 0 ? ` transform="${parts.join(' ')}"` : '';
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
    const frame = computeElementMotionFrame(el, localTime, slideDuration, preset);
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

export interface DesignerCursorState {
  visible: boolean;
  x: number;
  y: number;
  opacity: number;
  clicking: boolean;
  clickRipple: number; // 0..1
  selectedBox: {
    x: number;
    y: number;
    w: number;
    h: number;
    opacity: number;
    label: string;
  } | null;
}

function easeInOutCubic(t: number): number {
  const p = clamp(t, 0, 1);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

/**
 * Computes the Figma / UI Designer cursor path, click ripple, and active blue selection box
 * as elements are placed onto the slide. Used identically by React PreviewStage and MP4 worker.
 */
export function computeDesignerCursorState(
  scene: SlideScene,
  localTime: number,
  preset: MotionPreset
): DesignerCursorState {
  if (preset !== 'designer' || scene.elements.length === 0) {
    return {
      visible: false,
      x: 0,
      y: 0,
      opacity: 0,
      clicking: false,
      clickRipple: 0,
      selectedBox: null,
    };
  }

  // Sort elements by entrance delay
  const ordered = [...scene.elements].sort(
    (a, b) => (a.animation?.delay ?? 0) - (b.animation?.delay ?? 0)
  );

  // Pick up to 10 key targets so slides with 20+ tiny icons still look clean and deliberate
  const stride = ordered.length > 10 ? ordered.length / 10 : 1;
  const targets: SlideSceneElement[] = [];
  for (let i = 0; i < Math.min(10, ordered.length); i++) {
    targets.push(ordered[Math.min(ordered.length - 1, Math.floor(i * stride))]);
  }

  const lastTarget = targets[targets.length - 1];
  const exitStart = (lastTarget.animation?.delay ?? 0) + (lastTarget.animation?.duration ?? 0.5) + 0.35;
  const exitDuration = 0.6;

  if (localTime > exitStart + exitDuration) {
    return {
      visible: false,
      x: scene.width * 0.92,
      y: scene.height * 0.92,
      opacity: 0,
      clicking: false,
      clickRipple: 0,
      selectedBox: null,
    };
  }

  const pointOf = (el: SlideSceneElement) => ({
    x: el.bbox.x + Math.min(el.bbox.w * 0.65, Math.max(24, el.bbox.w * 0.5)),
    y: el.bbox.y + Math.min(el.bbox.h * 0.65, Math.max(20, el.bbox.h * 0.5)),
  });

  const startPt = { x: scene.width * 0.12, y: scene.height * 0.88 };
  const exitPt = { x: scene.width * 0.94, y: scene.height * 0.92 };

  // Find which target segment localTime is currently in
  let activeIdx = 0;
  for (let i = 0; i < targets.length; i++) {
    if (localTime >= (targets[i].animation?.delay ?? 0) - 0.18) {
      activeIdx = i;
    }
  }

  const cur = targets[activeIdx];
  const curDelay = cur.animation?.delay ?? 0;
  const curDur = Math.max(0.3, cur.animation?.duration ?? 0.52);
  const prevPt = activeIdx === 0 ? startPt : pointOf(targets[activeIdx - 1]);
  const curPt = pointOf(cur);

  let x = curPt.x;
  let y = curPt.y;
  let opacity = 1;
  let clicking = false;
  let clickRipple = 0;
  let selectedBox: DesignerCursorState['selectedBox'] = null;

  if (localTime >= exitStart) {
    const p = easeInOutCubic((localTime - exitStart) / exitDuration);
    x = curPt.x + (exitPt.x - curPt.x) * p;
    y = curPt.y + (exitPt.y - curPt.y) * p;
    opacity = clamp(1 - p * 1.15, 0, 1);
  } else {
    const travelStart = Math.max(0, curDelay - 0.28);
    const travelEnd = curDelay + 0.06;
    if (localTime < travelEnd) {
      const raw = (localTime - travelStart) / Math.max(0.08, travelEnd - travelStart);
      const p = easeInOutCubic(raw);
      // Slight designer-hand arc
      const arc = Math.sin(clamp(raw, 0, 1) * Math.PI) * -28;
      x = prevPt.x + (curPt.x - prevPt.x) * p;
      y = prevPt.y + (curPt.y - prevPt.y) * p + arc;
      opacity = clamp(localTime / 0.15, 0, 1);
    } else {
      // Cursor holds / drags slightly during placement
      const holdProgress = clamp((localTime - curDelay) / curDur, 0, 1);
      const frame = computeElementMotionFrame(cur, localTime, Math.max(4, exitStart), preset);
      x = curPt.x + frame.tx * 0.65;
      y = curPt.y + frame.ty * 0.65;
      clicking = holdProgress < 0.35;
      clickRipple = holdProgress < 0.55 ? holdProgress / 0.55 : 0;

      const boxFadeOut =
        localTime > curDelay + curDur + 0.15
          ? clamp(1 - (localTime - (curDelay + curDur + 0.15)) / 0.25, 0, 1)
          : 1;
      const boxOpacity = clamp(frame.opacity * boxFadeOut, 0, 1);
      if (boxOpacity > 0.02) {
        selectedBox = {
          x: cur.bbox.x + frame.tx,
          y: cur.bbox.y + frame.ty,
          w: cur.bbox.w * frame.scale,
          h: cur.bbox.h * frame.scale,
          opacity: Number(boxOpacity.toFixed(3)),
          label: `${Math.round(cur.bbox.w)} × ${Math.round(cur.bbox.h)}`,
        };
      }
    }
  }

  return {
    visible: opacity > 0.01,
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    opacity: Number(opacity.toFixed(3)),
    clicking,
    clickRipple: Number(clickRipple.toFixed(3)),
    selectedBox,
  };
}

/**
 * Smooth Ken Burns camera transform for raster-only slides (PDF / custom PNG without scene JSON).
 */
export function computeKenBurnsTransform(
  localTime: number,
  slideDuration: number,
  slideIndex: number,
  preset: MotionPreset = 'smooth'
): { scale: number; txPercent: number; tyPercent: number } {
  if (preset === 'none') {
    return { scale: 1, txPercent: 0, tyPercent: 0 };
  }
  const progress = clamp(localTime / Math.max(0.5, slideDuration), 0, 1);
  const eased = easeOutCubic(progress);
  const maxZoom = preset === 'dynamic' ? 0.08 : preset === 'minimal' ? 0.03 : 0.055;
  const dir = slideIndex % 2 === 0 ? 1 : -1;
  const scale = 1 + maxZoom * eased;
  const txPercent = dir * maxZoom * 22 * eased;
  const tyPercent = (slideIndex % 3 === 0 ? -1 : 1) * maxZoom * 12 * eased;
  return { scale, txPercent, tyPercent };
}
