import crypto from 'node:crypto';
import fs from 'node:fs';
import { DEFAULT_VIDEO_SETTINGS, DEFAULT_VOICE_CONFIG, padSlideNumber, type ProjectData } from '../src/types/project.ts';
import { renderPdfToPngs } from './pptxService.ts';
import { deleteProject, ensureProjectDirs, getProjectDir, getSlidesDir, resolveSafePath, saveProject } from './storage.ts';

const MAX_PDF_PAGES = 200;

export async function importPdfProject(
  inputPath: string,
  originalFileName: string,
  onProgress: (percent: number, message: string) => void,
): Promise<ProjectData> {
  const id = `proj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  ensureProjectDirs(id);
  try {
    const source = resolveSafePath(getProjectDir(id), 'source.pdf');
    fs.copyFileSync(inputPath, source);
    onProgress(25, 'Đang chuyển các trang PDF thành ảnh slide…');
    const slidesDir = getSlidesDir(id);
    const images = await renderPdfToPngs(source, slidesDir, MAX_PDF_PAGES + 1);
    if (images.length > MAX_PDF_PAGES) throw new Error(`PDF tối đa ${MAX_PDF_PAGES} trang.`);
    const fd = fs.openSync(resolveSafePath(slidesDir, images[0]), 'r');
    const header = Buffer.alloc(24);
    try { fs.readSync(fd, header, 0, header.length, 0); }
    finally { fs.closeSync(fd); }
    const now = Date.now();
    return saveProject({
      id,
      name: originalFileName.replace(/\.pdf$/i, '').trim() || 'Tài liệu PDF',
      originalFileName,
      createdAt: now,
      updatedAt: now,
      slideWidth: header.readUInt32BE(16),
      slideHeight: header.readUInt32BE(20),
      renderEngine: 'pdf',
      globalVoice: { ...DEFAULT_VOICE_CONFIG },
      videoSettings: { ...DEFAULT_VIDEO_SETTINGS, motionPreset: 'none' },
      slides: images.map((imageFile, index) => ({
        id: `slide_${padSlideNumber(index + 1)}`,
        index: index + 1,
        title: `Trang ${index + 1}`,
        imageFile,
        imageUpdatedAt: now,
        originalNotes: '',
        notes: '',
        useCustomVoice: false,
        audioStatus: 'idle',
      })),
    });
  } catch (err) {
    deleteProject(id);
    throw err;
  }
}
