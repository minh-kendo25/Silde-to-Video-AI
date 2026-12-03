import type { EditableTextBox } from '../types/project';
import { getSlideAssetUrl } from '../services/api';
import { textBoxSvg } from './textEditing';

let measuring: CanvasRenderingContext2D | null = null;
export function measureBrowserText(text: string, font: string) {
  measuring ||= document.createElement('canvas').getContext('2d')!;
  measuring.font = font;
  const m = measuring.measureText(text);
  return { width: m.width, ascent: m.fontBoundingBoxAscent || m.actualBoundingBoxAscent || 10, descent: m.fontBoundingBoxDescent || m.actualBoundingBoxDescent || 3 };
}
const imageCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(url: string): Promise<HTMLImageElement> {
  let promise = imageCache.get(url);
  if (!promise) {
    promise = new Promise((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('Không thể đọc ảnh slide.')); image.src = url; });
    imageCache.set(url, promise);
    if (imageCache.size > 32) imageCache.delete(imageCache.keys().next().value!);
    promise.catch(() => imageCache.delete(url));
  }
  return promise;
}
function png(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (!blob) { reject(new Error('Không thể tạo ảnh chữ.')); return; }
    const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(blob);
  }, 'image/png'));
}
function svgImage(box: EditableTextBox, width: number, height: number) {
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${textBoxSvg(box, measureBrowserText)}</svg>`;
  return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(markup));
}
export async function snapshotLiveText(projectId: string, backgroundFile: string, boxes: EditableTextBox[], width: number, height: number, isCurrent: () => boolean) {
  await document.fonts.ready;
  const poster = document.createElement('canvas'); poster.width = width; poster.height = height;
  const posterCtx = poster.getContext('2d')!;
  posterCtx.drawImage(await loadImage(getSlideAssetUrl(projectId, backgroundFile)), 0, 0, width, height);
  const layer = document.createElement('canvas'); layer.width = width; layer.height = height;
  const ctx = layer.getContext('2d')!;
  const layers: Record<string, string> = {};
  for (const box of boxes) {
    if (!isCurrent()) return null;
    const image = box.rasterFile ? await loadImage(getSlideAssetUrl(projectId, box.rasterFile)) : await svgImage(box, width, height);
    if (!isCurrent()) return null;
    ctx.clearRect(0, 0, width, height); ctx.drawImage(image, 0, 0, width, height);
    layers[box.id] = await png(layer);
    posterCtx.drawImage(image, 0, 0, width, height);
  }
  return { layers, poster: await png(poster) };
}
