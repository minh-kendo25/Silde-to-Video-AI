import fs from 'fs';
import path from 'path';
import { Resvg } from '@resvg/resvg-js';
import type { SlideScene } from '../src/types/project.ts';

export const NATIVE_RENDER_VERSION = 2;

function image(filePath: string, bounds: { x: number; y: number; w: number; h: number }): string {
  const data = fs.readFileSync(filePath).toString('base64');
  return `<image href="data:image/png;base64,${data}" x="${bounds.x}" y="${bounds.y}" width="${bounds.w}" height="${bounds.h}" preserveAspectRatio="none"/>`;
}

export function composeNativeSceneSvg(scene: SlideScene, slidesDir: string): string {
  const canvas = { x: 0, y: 0, w: scene.width, h: scene.height };
  const background = scene.backgroundImageFile
    ? image(path.resolve(slidesDir, scene.backgroundImageFile), canvas)
    : scene.backgroundSvg;
  const elements = scene.elements.map((el) => el.imageFile
    ? image(path.resolve(slidesDir, el.imageFile), el.imageBounds || el.bbox)
    : el.svgMarkup).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">${background}${elements}</svg>`;
}

/** Compare settled layers to PowerPoint's untouched full-slide export. */
export function measureNativeSceneDifference(scene: SlideScene, slidesDir: string, imageFile: string) {
  const bounds = { x: 0, y: 0, w: scene.width, h: scene.height };
  const reference = `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}">${image(path.resolve(slidesDir, imageFile), bounds)}</svg>`;
  const options = { fitTo: { mode: 'width' as const, value: Math.min(960, scene.width) } };
  const original = new Resvg(reference, options).render().pixels;
  const composed = new Resvg(composeNativeSceneSvg(scene, slidesDir), options).render().pixels;
  let total = 0;
  let changed = 0;
  for (let i = 0; i < original.length; i += 4) {
    let maxDelta = 0;
    for (let c = 0; c < 3; c++) {
      const delta = Math.abs(original[i + c] - composed[i + c]);
      total += delta;
      maxDelta = Math.max(maxDelta, delta);
    }
    if (maxDelta > 24) changed++;
  }
  const meanError = total / (original.length / 4 * 3);
  const changedRatio = changed / (original.length / 4);
  return { meanError, changedRatio, accepted: meanError < 1.5 && changedRatio < 0.005 };
}

export function preserveNativeSlide(scene: SlideScene, imageFile: string): SlideScene {
  return {
    ...scene,
    backgroundImageFile: imageFile,
    elements: [],
    renderWarning: 'Không thể tách lớp slide này đủ chính xác. Đã giữ nguyên ảnh PowerPoint; hiệu ứng chuyển cảnh vẫn được áp dụng.',
  };
}
