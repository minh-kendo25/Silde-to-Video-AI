import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Resvg } from '@resvg/resvg-js';
import { getProjectDir, getSlidesDir, loadProject, resolveSafePath, saveProject } from './storage.ts';
import { extractEditableTextBoxes, validateTextBoxEdit, applyPptxTextEdits } from './pptxText.ts';
import { SHORT_LABEL_LAYOUT_SCRIPT } from './powerPointTextLayout.ts';
import { renderEditedSlide } from './pptxService.ts';
import { NATIVE_RENDER_VERSION } from './sceneQuality.ts';
import { encodeRgbaPng, validatePngDataUrl } from './png.ts';
import { applyTextEdit, textBoxSignature } from '../src/utils/textEditing.ts';
import { autoChoreographElements } from '../src/utils/slideMotion.ts';
import { getSlideEffectiveDuration, type EditableTextBox, type ProjectData, type SlideScene, type TextBoxEdit } from '../src/types/project.ts';

const execFileAsync = promisify(execFile);
const prepares = new Map<string, Promise<void>>();
const saves = new Map<string, Promise<unknown>>();
async function originalBoxes(project: ProjectData, index: number) {
  return extractEditableTextBoxes(fs.readFileSync(resolveSafePath(getProjectDir(project.id), 'source.pptx')), index, project.slideWidth, project.slideHeight);
}
function logicalBoxes(original: EditableTextBox[], edits: Record<string, TextBoxEdit> = {}) {
  return original.map(box => edits[box.id] ? applyTextEdit(box, edits[box.id]) : box);
}
function pixels(file: string, width: number, height: number) {
  const data = fs.readFileSync(file).toString('base64');
  return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><image href="data:image/png;base64,${data}" width="${width}" height="${height}"/></svg>`).render().pixels;
}

/** One native export when entering a slide editor; never on input or resize. */
async function prepare(project: ProjectData, index: number) {
  const slide = project.slides.find(s => s.index === index)!;
  const dir = getSlidesDir(project.id);
  if (slide.textEditor && fs.existsSync(resolveSafePath(dir, slide.textEditor.backgroundFile))) return;
  const key = `${project.id}:${index}`;
  if (prepares.has(key)) return prepares.get(key);
  const work = (async () => {
    const token = crypto.randomBytes(6).toString('hex');
    const temp = resolveSafePath(getProjectDir(project.id), `_live_${token}`);
    fs.mkdirSync(temp, { recursive: true });
    try {
      const source = resolveSafePath(getProjectDir(project.id), project.editedSourceFile || 'source.pptx');
      const nativeBoxes = await extractEditableTextBoxes(fs.readFileSync(source), index, project.slideWidth, project.slideHeight);
      const full = resolveSafePath(temp, 'full.png'), clean = resolveSafePath(temp, 'clean.png');
      const metricsFile = resolveSafePath(temp, 'metrics.json');
      let bounds: Record<string, { x: number; y: number; w: number; h: number }> = {};
      const script = String.raw`
$ErrorActionPreference = 'Stop'
${SHORT_LABEL_LAYOUT_SCRIPT}
$ppt = $null; $pres = $null
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  $pres = $ppt.Presentations.Open($args[0], -1, 0, 0)
  $slide = $pres.Slides.Item([int]$args[1])
  Repair-ShortSlideLabels $slide
  $w = [int]$args[2]; $h = [int]$args[3]
  $sx = $w / $pres.PageSetup.SlideWidth; $sy = $h / $pres.PageSetup.SlideHeight
  $ids = @($args[7].Split(',')); $targets = New-Object 'System.Collections.Generic.List[object]'
  $metrics = @{}
  function Collect-Text($shapes) {
    for ($i = 1; $i -le $shapes.Count; $i++) {
      $s = $shapes.Item($i)
      if ($s.Type -eq 6) { Collect-Text $s.GroupItems }
      if ($ids -contains [string]$s.Id) {
        $tr = $s.TextFrame.TextRange
        $metrics[[string]$s.Id] = @{ x=$tr.BoundLeft*$sx; y=$tr.BoundTop*$sy; w=$tr.BoundWidth*$sx; h=$tr.BoundHeight*$sy }
        [void]$targets.Add($s)
      }
    }
  }
  Collect-Text $slide.Shapes
  $slide.Export($args[4], 'PNG', $w, $h)
  foreach ($s in $targets) {
    $l=$s.Left; $t=$s.Top; $sw=$s.Width; $sh=$s.Height
    $s.TextFrame.AutoSize=0; $s.TextFrame.TextRange.Text=''
    $s.Left=$l; $s.Top=$t; $s.Width=$sw; $s.Height=$sh
  }
  $slide.Export($args[5], 'PNG', $w, $h)
  $metrics | ConvertTo-Json -Depth 4 | Set-Content $args[6] -Encoding UTF8
} finally {
  if ($pres -ne $null) { $pres.Saved=-1; $pres.Close(); [void][System.Runtime.Interopservices.Marshal]::ReleaseComObject($pres) }
  if ($ppt -ne $null) { if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }; [void][System.Runtime.Interopservices.Marshal]::ReleaseComObject($ppt) }
}
`;
      try {
        if (process.platform !== 'win32') throw new Error('No native PowerPoint');
        const scriptFile = resolveSafePath(temp, 'prepare.ps1');
        fs.writeFileSync(scriptFile, '\uFEFF' + script);
        await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptFile, source, String(index), String(project.slideWidth), String(project.slideHeight), full, clean, metricsFile, nativeBoxes.map(b => b.id).join(',')], { timeout: 45000 });
        bounds = JSON.parse(fs.readFileSync(metricsFile, 'utf8').replace(/^\uFEFF/, ''));
      } catch {
        const cleared = await applyPptxTextEdits(fs.readFileSync(source), { [index]: Object.fromEntries(nativeBoxes.map(b => [b.id, { text: '' }])) }, project.slideWidth, project.slideHeight);
        const pptx = resolveSafePath(temp, 'clean.pptx'); fs.writeFileSync(pptx, cleared);
        await renderEditedSlide(project, pptx, temp, index);
        fs.copyFileSync(resolveSafePath(temp, `slide_${String(index).padStart(3, '0')}.png`), clean);
        fs.copyFileSync(resolveSafePath(dir, slide.imageFile), full);
      }
      const width = project.slideWidth, height = project.slideHeight;
      const foreground = pixels(full, width, height), background = pixels(clean, width, height);
      const owners = new Int32Array(width * height).fill(-1);
      const ink = nativeBoxes.map(b => bounds[b.id] || b.bbox);
      for (let p = 0; p < owners.length; p++) {
        const at = p * 4;
        if (foreground[at] === background[at] && foreground[at + 1] === background[at + 1] && foreground[at + 2] === background[at + 2]) continue;
        const x = p % width, y = Math.floor(p / width);
        let best = -1, score = Infinity;
        for (let i = 0; i < ink.length; i++) {
          const r = ink[i], dx = Math.max(r.x - x, 0, x - r.x - r.w), dy = Math.max(r.y - y, 0, y - r.y - r.h);
          const distance = (dx * dx + dy * dy) * 1e8 + r.w * r.h;
          if (distance < score) { score = distance; best = i; }
        }
        owners[p] = best;
      }
      const nativeFiles: Record<string, string> = {};
      for (let i = 0; i < nativeBoxes.length; i++) {
        const rgba = new Uint8Array(width * height * 4);
        for (let p = 0; p < owners.length; p++) if (owners[p] === i) rgba.set(foreground.subarray(p * 4, p * 4 + 4), p * 4);
        const file = `live_${token}_${nativeBoxes[i].id}.png`;
        fs.writeFileSync(resolveSafePath(dir, file), encodeRgbaPng(width, height, rgba));
        nativeFiles[nativeBoxes[i].id] = file;
      }
      const backgroundFile = `live_${token}_background.png`;
      fs.copyFileSync(clean, resolveSafePath(dir, backgroundFile));
      const fresh = loadProject(project.id);
      if (!fresh) throw new Error('Dự án đã bị xóa.');
      fresh.slides.find(s => s.index === index)!.textEditor = { backgroundFile, nativeFiles, nativeBoxes };
      saveProject(fresh);
    } finally {
      if (path.dirname(path.resolve(temp)) !== path.resolve(getProjectDir(project.id)) || !path.basename(temp).startsWith('_live_')) throw new Error('Invalid temporary directory');
      fs.rmSync(temp, { recursive: true, force: true });
    }
  })();
  prepares.set(key, work);
  try { await work; } finally { prepares.delete(key); }
}

export async function getLiveTextEditor(project: ProjectData, index: number) {
  const slide = project.slides.find(s => s.index === index);
  if (!slide) throw new Error('Không tìm thấy slide.');
  if (project.renderEngine === 'pdf' || slide.visualOverride) return { supported: false, boxes: [], originalBoxes: [], message: 'Chữ trong ảnh/PDF không thể chọn riêng. Hãy dùng slide PPTX có textbox.' };
  const originals = await originalBoxes(project, index);
  if (!originals.length) return { supported: true, boxes: [], originalBoxes: [], message: 'Slide này không có ô chữ để chỉnh.' };
  await prepare(project, index);
  const fresh = loadProject(project.id)!;
  const current = fresh.slides.find(s => s.index === index)!;
  const editor = current.textEditor!;
  const boxes = logicalBoxes(originals, current.textEdits).map(box => {
    const native = editor.nativeBoxes.find(b => b.id === box.id);
    const signature = textBoxSignature(box);
    const rasterFile = editor.snapshotSignatures?.[box.id] === signature ? editor.snapshotFiles?.[box.id] : native && textBoxSignature(native) === signature ? editor.nativeFiles[box.id] : undefined;
    return { ...box, rasterFile };
  });
  return { supported: true, boxes, originalBoxes: originals, backgroundFile: editor.backgroundFile, edits: current.textEdits || {} };
}

export async function saveLiveText(projectId: string, index: number, input: { backgroundFile: string; edits: Record<string, TextBoxEdit>; layers: Record<string, string>; poster: string }) {
  const previous = saves.get(projectId) || Promise.resolve();
  const task = previous.catch(() => undefined).then(async () => {
    const project = loadProject(projectId);
    if (!project) throw new Error('Không tìm thấy dự án.');
    const slide = project.slides.find(s => s.index === index);
    if (!slide?.textEditor || slide.visualOverride || project.renderEngine === 'pdf' || input.backgroundFile !== slide.textEditor.backgroundFile) throw new Error('Nền slide đã thay đổi. Hãy mở lại chế độ chỉnh chữ.');
    const original = await originalBoxes(project, index);
    if (!input.edits || !input.layers || typeof input.edits !== 'object' || typeof input.layers !== 'object') throw new Error('Thay đổi chữ không hợp lệ.');
    const edits: Record<string, TextBoxEdit> = {};
    for (const [id, value] of Object.entries(input.edits)) { if (!original.some(b => b.id === id)) throw new Error('Ô chữ không tồn tại.'); edits[id] = validateTextBoxEdit(value); }
    const boxes = logicalBoxes(original, edits);
    const poster = validatePngDataUrl(input.poster, project.slideWidth, project.slideHeight);
    const buffers = boxes.map(box => validatePngDataUrl(input.layers[box.id], project.slideWidth, project.slideHeight));
    if (poster.length + buffers.reduce((n, b) => n + b.length, 0) > 18 * 1024 * 1024) throw new Error('Ảnh chữ vượt giới hạn.');
    const fresh = loadProject(projectId);
    if (!fresh) throw new Error('Dự án đã bị xóa.');
    const current = fresh.slides.find(s => s.index === index)!;
    const token = crypto.randomBytes(6).toString('hex'), prefix = `live_${token}`;
    const files: Record<string, string> = {};
    for (let i = 0; i < boxes.length; i++) { const name = `${prefix}_${boxes[i].id}.png`; fs.writeFileSync(resolveSafePath(getSlidesDir(projectId), name), buffers[i]); files[boxes[i].id] = name; }
    const imageFile = prefix + '_slide.png', sceneFile = prefix + '.scene.json';
    fs.writeFileSync(resolveSafePath(getSlidesDir(projectId), imageFile), poster);
    const scene: SlideScene = {
      width: project.slideWidth, height: project.slideHeight, defsSvg: '', backgroundSvg: '', backgroundImageFile: input.backgroundFile,
      renderSource: 'powerpoint-layers', renderVersion: NATIVE_RENDER_VERSION, choreographedBy: 'auto',
      elements: autoChoreographElements(boxes.map(box => ({ id: box.id, kind: box.style.fontSize > 40 ? 'title' : 'text', label: box.text.slice(0, 80), bbox: box.bbox, imageFile: files[box.id], imageBounds: { x: 0, y: 0, w: project.slideWidth, h: project.slideHeight }, svgMarkup: '', animation: { entrance: 'fadeIn', delay: 0, duration: 0.4, idleMotion: 'none' } })), getSlideEffectiveDuration(current, fresh.videoSettings), fresh.videoSettings.motionPreset || 'smooth', project.slideWidth),
    };
    fs.writeFileSync(resolveSafePath(getSlidesDir(projectId), sceneFile), JSON.stringify(scene));
    current.textEdits = edits; current.imageFile = imageFile; current.sceneFile = sceneFile; current.imageUpdatedAt = Date.now(); current.sceneElementCount = scene.elements.length; current.motionChoreographedBy = 'auto';
    current.textEditor!.snapshotFiles = files;
    current.textEditor!.snapshotSignatures = Object.fromEntries(boxes.map(box => [box.id, textBoxSignature(box)]));
    delete fresh.lastExportAt; delete fresh.lastExportFile; delete fresh.lastExportResolution;
    saveProject(fresh);
    return { project: fresh };
  });
  saves.set(projectId, task);
  try { return await task; } finally { if (saves.get(projectId) === task) saves.delete(projectId); }
}
