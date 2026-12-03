import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { applyPptxTextEdits, extractEditableTextBoxes, validateTextBoxEdit } from './pptxText.ts';
import { renderEditedSlide } from './pptxService.ts';
import { getProjectDir, getSlidesDir, loadProject, resolveSafePath, saveProject } from './storage.ts';
import { autoChoreographElements } from '../src/utils/slideMotion.ts';
import { getSlideEffectiveDuration, padSlideNumber, type ProjectData, type TextBoxEdit } from '../src/types/project.ts';

const queues = new Map<string, Promise<unknown>>();
function projectSource(project: ProjectData, original = false) {
  return resolveSafePath(getProjectDir(project.id), original ? 'source.pptx' : project.editedSourceFile || 'source.pptx');
}
export async function getProjectTextBoxes(project: ProjectData, index: number) {
  if (!project.slides.some(s => s.index === index)) throw new Error('Không tìm thấy slide.');
  if (project.renderEngine === 'pdf') return { supported: false, boxes: [], message: 'Slide đang dùng ảnh PDF. Hãy nhập PPTX để chỉnh các ô chữ gốc.' };
  if (project.slides.find(s => s.index === index)?.visualOverride) return { supported: false, boxes: [], message: 'Slide này đã được thay bằng ảnh. Chữ trong ảnh không thể chỉnh riêng.' };
  const file = projectSource(project);
  if (!fs.existsSync(file)) return { supported: false, boxes: [], message: 'Dự án không còn file PPTX gốc để chỉnh chữ.' };
  const boxes = await extractEditableTextBoxes(fs.readFileSync(file), index, project.slideWidth, project.slideHeight);
  const edits = project.slides.find(s => s.index === index)?.textEdits || {};
  return { supported: true, boxes: boxes.map(b => ({ ...b, edited: Boolean(edits[b.id]) })) };
}

export async function updateProjectTextBox(projectId: string, index: number, shapeId: string, patch: TextBoxEdit | null) {
  if (!/^\d{1,10}$/.test(shapeId)) throw new Error('Mã ô chữ không hợp lệ.');
  const validated = patch === null ? null : validateTextBoxEdit(patch);
  const previous = queues.get(projectId) || Promise.resolve();
  const task = previous.catch(() => undefined).then(async () => {
    const project = loadProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');
    if (project.renderEngine === 'pdf') throw new Error('Ảnh PDF không có ô chữ PPTX để chỉnh.');
    const slide = project.slides.find(s => s.index === index);
    if (!slide) throw new Error('Không tìm thấy slide.');
    if (slide.visualOverride) throw new Error('Slide này đang dùng ảnh thay thế, không thể sửa ô chữ PPTX.');
    const original = fs.readFileSync(projectSource(project, true));
    const originals = await extractEditableTextBoxes(original, index, project.slideWidth, project.slideHeight);
    if (!originals.some(b => b.id === shapeId)) throw new Error('Không tìm thấy ô chữ gốc.');
    const nextEdits = { ...slide.textEdits };
    if (validated === null) delete nextEdits[shapeId];
    else nextEdits[shapeId] = { ...nextEdits[shapeId], ...validated };
    const edits = Object.fromEntries(project.slides.map(s => [s.index, s.index === index ? nextEdits : s.textEdits || {}]));
    const buffer = await applyPptxTextEdits(original, edits, project.slideWidth, project.slideHeight);
    const token = crypto.randomBytes(6).toString('hex');
    const dir = resolveSafePath(getProjectDir(projectId), `_text_${token}`);
    fs.mkdirSync(dir, { recursive: true });
    try {
      const pptx = resolveSafePath(dir, 'edited.pptx');
      fs.writeFileSync(pptx, buffer);
      const { engine, scene } = await renderEditedSlide(project, pptx, dir, index);
      const prefix = `slide_${padSlideNumber(index)}`;
      const newPrefix = `${prefix}_text_${token}`;
      const files = fs.readdirSync(dir).filter(f => f.startsWith(prefix) && f.endsWith('.png'));
      if (!files.includes(prefix + '.png')) throw new Error('Không thể kết xuất thay đổi chữ.');
      // Reload after rendering: note/audio changes made while PowerPoint runs must survive.
      const fresh = loadProject(projectId);
      if (!fresh) throw new Error('Dự án đã bị xóa khi đang chỉnh chữ.');
      const freshSlide = fresh.slides.find(s => s.index === index)!;
      for (const file of files) fs.copyFileSync(resolveSafePath(dir, file), resolveSafePath(getSlidesDir(projectId), file.replace(prefix, newPrefix)));
      if (scene) {
        if (scene.backgroundImageFile) scene.backgroundImageFile = scene.backgroundImageFile.replace(prefix, newPrefix);
        for (const el of scene.elements) if (el.imageFile) el.imageFile = el.imageFile.replace(prefix, newPrefix);
        scene.elements = autoChoreographElements(scene.elements, getSlideEffectiveDuration(freshSlide, fresh.videoSettings), fresh.videoSettings.motionPreset || 'smooth', scene.width);
        fs.writeFileSync(resolveSafePath(getSlidesDir(projectId), newPrefix + '.scene.json'), JSON.stringify(scene));
      }
      const editedSource = resolveSafePath(getProjectDir(projectId), 'edited.pptx');
      fs.renameSync(pptx, editedSource);
      fresh.editedSourceFile = 'edited.pptx';
      fresh.renderEngine = engine;
      freshSlide.imageFile = newPrefix + '.png';
      freshSlide.imageUpdatedAt = Date.now();
      freshSlide.sceneFile = scene ? newPrefix + '.scene.json' : undefined;
      freshSlide.sceneElementCount = scene?.elements.length;
      freshSlide.textEdits = nextEdits;
      delete freshSlide.textEditor;
      delete fresh.lastExportFile;
      delete fresh.lastExportAt;
      delete fresh.lastExportResolution;
      saveProject(fresh);
      return { project: fresh, ...(await getProjectTextBoxes(fresh, index)) };
    } finally {
      const resolved = path.resolve(dir);
      if (path.dirname(resolved) !== path.resolve(getProjectDir(projectId)) || !path.basename(resolved).startsWith('_text_')) throw new Error('Thư mục tạm không hợp lệ.');
      fs.rmSync(resolved, { recursive: true, force: true });
    }
  });
  queues.set(projectId, task);
  try { return await task; } finally { if (queues.get(projectId) === task) queues.delete(projectId); }
}
