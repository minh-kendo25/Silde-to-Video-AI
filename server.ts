import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  padSlideNumber,
  type ElementAnimation,
  type MotionPreset,
  type ProjectData,
  type VideoSettings,
  type VoiceConfig,
} from './src/types/project.ts';
import {
  ensureProjectScenes,
  getSystemCapabilities,
  importPptxFile,
  renderPdfToPngs,
} from './server/pptxService.ts';
import {
  applyMotionPresetToProject,
  choreographSlideWithAi,
  loadSlideScene,
  updateSlideElementAnimation,
} from './server/motionService.ts';
import {
  assertValidFilename,
  assertValidProjectId,
  deleteProject,
  ensureDataRoots,
  getAudioDir,
  getExportsDir,
  getSlidesDir,
  getUploadsDir,
  listProjects,
  loadProject,
  resolveSafePath,
  saveProject,
} from './server/storage.ts';
import { createAudioZipBuffer, generateSlideAudio } from './server/ttsService.ts';
import {
  getExportJob,
  startFullVideoExport,
  startSingleSlideExport,
  subscribeExportJob,
} from './server/videoService.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

ensureDataRoots();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 150 * 1024 * 1024, // 150MB max for large PPTX/PDF decks
  },
});

interface UploadSession {
  id: string;
  fileName: string;
  filePath: string;
  totalSize: number;
  receivedBytes: number;
  createdAt: number;
}

interface ImportJobState {
  id: string;
  status: 'running' | 'completed' | 'error';
  progress: number;
  message: string;
  project?: ProjectData;
  error?: string;
}

const uploadSessions = new Map<string, UploadSession>();
const importJobs = new Map<string, ImportJobState>();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Health & host tool capabilities
  app.get('/api/health', async (_req, res) => {
    try {
      const capabilities = await getSystemCapabilities();
      res.json({ ok: true, capabilities });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Health error' });
    }
  });

  // List saved local workspace projects
  app.get('/api/projects', (_req, res) => {
    try {
      res.json({ projects: listProjects() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Không thể đọc danh sách dự án.' });
    }
  });

  // Step 1 of chunked PPTX upload (bypasses Cloud Run 32MB single-request limit)
  app.post('/api/projects/import/init', (req, res) => {
    try {
      const { fileName, totalSize } = req.body as { fileName?: string; totalSize?: number };
      if (!fileName || !fileName.toLowerCase().endsWith('.pptx')) {
        return res.status(400).json({ error: 'Định dạng không hỗ trợ. Vui lòng chọn tệp .pptx.' });
      }
      const size = Number(totalSize) || 0;
      if (size <= 0 || size > 200 * 1024 * 1024) {
        return res.status(400).json({ error: 'Kích thước file không hợp lệ (tối đa 200MB).' });
      }

      const uploadId = `upl_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const filePath = resolveSafePath(getUploadsDir(), `${uploadId}.pptx`);
      fs.writeFileSync(filePath, Buffer.alloc(0));

      uploadSessions.set(uploadId, {
        id: uploadId,
        fileName,
        filePath,
        totalSize: size,
        receivedBytes: 0,
        createdAt: Date.now(),
      });

      res.json({ uploadId });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể khởi tạo phiên tải lên PPTX.',
      });
    }
  });

  // Step 2 of chunked PPTX upload (receives <= 4MB binary chunks)
  app.post(
    '/api/projects/import/chunk/:uploadId',
    express.raw({ type: 'application/octet-stream', limit: '8mb' }),
    (req, res) => {
      try {
        const uploadId = assertValidProjectId(req.params.uploadId);
        const session = uploadSessions.get(uploadId);
        if (!session) {
          return res.status(404).json({ error: 'Phiên tải lên không tồn tại hoặc đã hết hạn.' });
        }
        const chunk = req.body as Buffer;
        if (!Buffer.isBuffer(chunk) || chunk.length === 0) {
          return res.status(400).json({ error: 'Dữ liệu chunk tải lên bị trống.' });
        }

        fs.appendFileSync(session.filePath, chunk);
        session.receivedBytes += chunk.length;
        res.json({ ok: true, receivedBytes: session.receivedBytes });
      } catch (err) {
        res.status(400).json({
          error: err instanceof Error ? err.message : 'Lỗi khi ghi dữ liệu tải lên.',
        });
      }
    }
  );

  // Step 3 of chunked PPTX upload: start async background import job (avoids proxy timeouts)
  app.post('/api/projects/import/finalize/:uploadId', (req, res) => {
    try {
      const uploadId = assertValidProjectId(req.params.uploadId);
      const session = uploadSessions.get(uploadId);
      if (!session) {
        return res.status(404).json({ error: 'Phiên tải lên không tồn tại hoặc đã hết hạn.' });
      }
      uploadSessions.delete(uploadId);

      const jobId = `imp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const job: ImportJobState = {
        id: jobId,
        status: 'running',
        progress: 5,
        message: 'Đang giải nén cấu trúc file PPTX...',
      };
      importJobs.set(jobId, job);

      void (async () => {
        try {
          const pptxBuffer = fs.readFileSync(session.filePath);
          const project = await importPptxFile(pptxBuffer, session.fileName, (pct, msg) => {
            const current = importJobs.get(jobId);
            if (current) {
              current.progress = pct;
              current.message = msg;
            }
          });
          const current = importJobs.get(jobId);
          if (current) {
            current.status = 'completed';
            current.progress = 100;
            current.message = 'Hoàn tất phân tích file PowerPoint.';
            current.project = project;
          }
        } catch (err) {
          console.error('Background PPTX import error:', err);
          const current = importJobs.get(jobId);
          if (current) {
            current.status = 'error';
            current.error =
              err instanceof Error ? err.message : 'Không thể phân tích tệp PPTX này.';
            current.message = 'Nhập PPTX thất bại.';
          }
        } finally {
          if (fs.existsSync(session.filePath)) {
            fs.unlinkSync(session.filePath);
          }
        }
      })();

      res.json({ job });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể hoàn tất tải lên PPTX.',
      });
    }
  });

  // Poll background PPTX import job status
  app.get('/api/projects/import-jobs/:jobId', (req, res) => {
    const job = importJobs.get(req.params.jobId);
    if (!job) {
      return res.status(404).json({ error: 'Không tìm thấy tiến trình phân tích PPTX.' });
    }
    res.json({ job });
  });

  // Direct multipart Import PPTX endpoint (kept for small files & compatibility)
  app.post('/api/projects/import', upload.single('file'), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Vui lòng chọn một file PowerPoint (.pptx).' });
      }
      const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      if (!originalName.toLowerCase().endsWith('.pptx')) {
        return res.status(400).json({ error: 'Định dạng không hỗ trợ. Vui lòng tải lên tệp .pptx.' });
      }

      const project = await importPptxFile(req.file.buffer, originalName);
      res.json({ project });
    } catch (err) {
      console.error('Import PPTX error:', err);
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể phân tích tệp PPTX này.',
      });
    }
  });

  // Load single project
  app.get('/api/projects/:id', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const ready = await ensureProjectScenes(project);
      res.json({ project: ready });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Yêu cầu không hợp lệ.' });
    }
  });

  // Delete project
  app.delete('/api/projects/:id', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const removed = deleteProject(projectId);
      res.json({ ok: removed });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xóa dự án.' });
    }
  });

  // Update project global settings (name, globalVoice, videoSettings)
  app.patch('/api/projects/:id', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }

      const { name, globalVoice, videoSettings } = req.body as {
        name?: string;
        globalVoice?: VoiceConfig;
        videoSettings?: VideoSettings;
      };

      const prevPreset = project.videoSettings.motionPreset || 'smooth';

      if (typeof name === 'string' && name.trim()) {
        project.name = name.trim().slice(0, 140);
      }
      if (globalVoice && typeof globalVoice === 'object') {
        project.globalVoice = {
          ...project.globalVoice,
          ...globalVoice,
          speed: Math.min(1.5, Math.max(0.75, Number(globalVoice.speed) || 1.0)),
        };
      }
      if (videoSettings && typeof videoSettings === 'object') {
        project.videoSettings = {
          ...project.videoSettings,
          ...videoSettings,
          preDelay: Math.min(5, Math.max(0, Number(videoSettings.preDelay) || 0)),
          postDelay: Math.min(5, Math.max(0, Number(videoSettings.postDelay) || 0)),
          silentSlideDuration: Math.min(30, Math.max(1, Number(videoSettings.silentSlideDuration) || 4)),
          transitionDuration: Math.min(2, Math.max(0.2, Number(videoSettings.transitionDuration) || 0.5)),
        };
      }

      const nextPreset = project.videoSettings.motionPreset || 'smooth';
      if (nextPreset !== prevPreset) {
        const updated = await applyMotionPresetToProject(project, nextPreset);
        return res.json({ project: updated });
      }

      saveProject(project);
      res.json({ project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật dự án.' });
    }
  });

  // Get animated SVG scene for a slide
  app.get('/api/projects/:id/slides/:index/scene', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const ready = await ensureProjectScenes(project);
      const slide = ready.slides.find((s) => s.index === slideIndex);
      if (!slide) return res.status(404).json({ error: 'Không tìm thấy slide.' });
      const scene = loadSlideScene(ready.id, slide);
      res.json({ scene });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể tải dữ liệu chuyển động.' });
    }
  });

  // AI-choreograph a single slide's elements synced to Speaker Notes
  app.post('/api/projects/:id/slides/:index/choreograph', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const result = await choreographSlideWithAi(project, slideIndex);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể biên đạo animation.' });
    }
  });

  // Choreograph all slides (mode: 'ai' | 'preset')
  app.post('/api/projects/:id/choreograph-all', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const { mode, preset } = (req.body || {}) as { mode?: 'ai' | 'preset'; preset?: MotionPreset };

      if (mode === 'preset' && preset) {
        const updated = await applyMotionPresetToProject(project, preset);
        return res.json({ project: updated, usedAi: false });
      }

      let latest = await ensureProjectScenes(project);
      let aiCount = 0;
      for (const slide of latest.slides) {
        const r = await choreographSlideWithAi(latest, slide.index);
        latest = r.project;
        if (r.usedAi) aiCount++;
      }
      res.json({ project: latest, usedAi: aiCount > 0, aiCount });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể biên đạo toàn bộ slide.' });
    }
  });

  // Update a single entity's animation on a slide
  app.put('/api/projects/:id/slides/:index/scene/:elementId', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const elementId = String(req.params.elementId || '');
      const project = loadProject(projectId);
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      const patch = (req.body || {}) as Partial<ElementAnimation>;
      const result = await updateSlideElementAnimation(project, slideIndex, elementId, patch);
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật animation thực thể.' });
    }
  });

  // Import PowerPoint-exported PDF to replace all slide visuals with 100% native render
  app.post('/api/projects/:id/import-pdf', upload.single('file'), async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Vui lòng chọn file PDF xuất từ PowerPoint.' });
      }
      if (!req.file.originalname.toLowerCase().endsWith('.pdf')) {
        return res.status(400).json({ error: 'Chỉ chấp nhận tệp định dạng .pdf.' });
      }

      const slidesDir = getSlidesDir(projectId);
      const tmpPdfPath = resolveSafePath(slidesDir, `_uploaded_${Date.now()}.pdf`);
      fs.writeFileSync(tmpPdfPath, req.file.buffer);

      try {
        const rendered = await renderPdfToPngs(tmpPdfPath, slidesDir, project.slides.length);
        const now = Date.now();
        for (let i = 0; i < rendered.length && i < project.slides.length; i++) {
          project.slides[i].imageFile = rendered[i];
          project.slides[i].imageUpdatedAt = now;
        }
        project.renderEngine = 'pdf';
        saveProject(project);
        res.json({ project, updatedCount: rendered.length });
      } finally {
        if (fs.existsSync(tmpPdfPath)) fs.unlinkSync(tmpPdfPath);
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể chuyển đổi file PDF.',
      });
    }
  });

  // Replace single slide image (PNG/JPG/WebP)
  app.post('/api/projects/:id/slides/:index/image', upload.single('file'), (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const slide = project.slides.find((s) => s.index === slideIndex);
      if (!slide) {
        return res.status(404).json({ error: 'Không tìm thấy slide.' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Vui lòng chọn tệp hình ảnh.' });
      }
      const allowedMimes = ['image/png', 'image/jpeg', 'image/webp'];
      if (!allowedMimes.includes(req.file.mimetype)) {
        return res.status(400).json({ error: 'Chỉ hỗ trợ ảnh PNG, JPG hoặc WebP.' });
      }

      const ext = req.file.mimetype === 'image/jpeg' ? '.jpg' : req.file.mimetype === 'image/webp' ? '.webp' : '.png';
      const fileName = `slide_${padSlideNumber(slide.index)}${ext}`;
      const outPath = resolveSafePath(getSlidesDir(projectId), fileName);
      fs.writeFileSync(outPath, req.file.buffer);

      slide.imageFile = fileName;
      slide.imageUpdatedAt = Date.now();
      saveProject(project);
      res.json({ slide, project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật ảnh slide.' });
    }
  });

  // Update slide Speaker Notes or per-slide voice settings
  app.patch('/api/projects/:id/slides/:index', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const slide = project.slides.find((s) => s.index === slideIndex);
      if (!slide) {
        return res.status(404).json({ error: 'Không tìm thấy slide.' });
      }

      const { notes, useCustomVoice, voiceOverride } = req.body as {
        notes?: string;
        useCustomVoice?: boolean;
        voiceOverride?: VoiceConfig;
      };

      if (typeof notes === 'string') {
        slide.notes = notes;
        if (slide.audioFile) {
          const changed = notes.trim() !== (slide.audioSourceNotes ?? '').trim();
          slide.audioStatus = changed ? 'stale' : 'ready';
        } else if (slide.audioStatus === 'error') {
          slide.audioStatus = 'idle';
          slide.audioError = undefined;
        }
      }

      if (typeof useCustomVoice === 'boolean') {
        slide.useCustomVoice = useCustomVoice;
        if (useCustomVoice && !slide.voiceOverride) {
          slide.voiceOverride = { ...project.globalVoice };
        }
      }

      if (voiceOverride && typeof voiceOverride === 'object') {
        slide.voiceOverride = {
          ...(slide.voiceOverride || project.globalVoice),
          ...voiceOverride,
          speed: Math.min(1.5, Math.max(0.75, Number(voiceOverride.speed) || 1.0)),
        };
      }

      saveProject(project);
      res.json({ slide, project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lưu thay đổi slide.' });
    }
  });

  // Generate AI Audio for a single slide using Gemini TTS
  app.post('/api/projects/:id/slides/:index/generate-audio', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const slide = project.slides.find((s) => s.index === slideIndex);
      if (!slide) {
        return res.status(404).json({ error: 'Không tìm thấy slide.' });
      }

      const body = req.body as { notes?: string; voice?: VoiceConfig };
      if (typeof body?.notes === 'string') {
        slide.notes = body.notes;
      }

      const effectiveVoice: VoiceConfig =
        body?.voice || (slide.useCustomVoice && slide.voiceOverride ? slide.voiceOverride : project.globalVoice);

      if (!slide.notes.trim()) {
        return res.status(400).json({
          error: `Slide ${slide.index} chưa có nội dung Speaker Notes. Vui lòng nhập lời thoại trước khi tạo audio.`,
        });
      }

      const { audioFile, audioDuration } = await generateSlideAudio({
        projectId,
        slideIndex: slide.index,
        text: slide.notes,
        voice: effectiveVoice,
      });

      // Reload latest project to avoid clobbering concurrent slide note edits
      const freshProject = loadProject(projectId) || project;
      const freshSlide = freshProject.slides.find((s) => s.index === slideIndex) || slide;
      freshSlide.audioFile = audioFile;
      freshSlide.audioDuration = audioDuration;
      freshSlide.audioStatus = 'ready';
      freshSlide.audioGeneratedAt = Date.now();
      freshSlide.audioSourceNotes = freshSlide.notes;
      freshSlide.audioError = undefined;
      saveProject(freshProject);

      res.json({ slide: freshSlide, project: freshProject });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể tạo audio bằng Gemini TTS.';
      // Record error on slide so user can retry cleanly
      try {
        const projectId = assertValidProjectId(req.params.id);
        const slideIndex = Number(req.params.index);
        const project = loadProject(projectId);
        const slide = project?.slides.find((s) => s.index === slideIndex);
        if (project && slide) {
          slide.audioStatus = 'error';
          slide.audioError = message;
          saveProject(project);
        }
      } catch {
        // ignore persistence error
      }
      res.status(500).json({ error: message });
    }
  });

  // Download all generated slide WAVs as ZIP
  app.get('/api/projects/:id/audio-zip', async (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const { buffer } = await createAudioZipBuffer(projectId, project.slides);
      const safeName = project.name.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'slides';
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}_audio.zip"`);
      res.send(buffer);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể tạo file ZIP audio.' });
    }
  });

  // Start full presentation MP4 export
  app.post('/api/projects/:id/export-video', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const settingsOverride = req.body?.videoSettings as VideoSettings | undefined;
      if (settingsOverride) {
        project.videoSettings = { ...project.videoSettings, ...settingsOverride };
        saveProject(project);
      }
      const job = startFullVideoExport(project, project.videoSettings);
      res.json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể bắt đầu xuất video.' });
    }
  });

  // Start single slide MP4 export
  app.post('/api/projects/:id/slides/:index/export-video', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const slideIndex = Number(req.params.index);
      const project = loadProject(projectId);
      if (!project) {
        return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      }
      const settingsOverride = req.body?.videoSettings as VideoSettings | undefined;
      const job = startSingleSlideExport(project, slideIndex, settingsOverride || project.videoSettings);
      res.json({ job });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xuất video cho slide này.' });
    }
  });

  // Poll export job status
  app.get('/api/projects/:id/export-jobs/:jobId', (req, res) => {
    const job = getExportJob(req.params.jobId);
    if (!job || job.projectId !== req.params.id) {
      return res.status(404).json({ error: 'Không tìm thấy tiến trình xuất video.' });
    }
    res.json({ job });
  });

  // Stream export job status via SSE
  app.get('/api/projects/:id/export-jobs/:jobId/stream', (req, res) => {
    const job = getExportJob(req.params.jobId);
    if (!job || job.projectId !== req.params.id) {
      return res.status(404).json({ error: 'Không tìm thấy tiến trình xuất video.' });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let unsubscribe: (() => void) | null = null;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      unsubscribe?.();
      unsubscribe = null;
    };

    unsubscribe = subscribeExportJob(req.params.jobId, (updated) => {
      if (closed || res.writableEnded) return;
      res.write(`data: ${JSON.stringify(updated)}\n\n`);
      if (updated.status === 'completed' || updated.status === 'error') {
        cleanup();
        res.end();
      }
    });

    if (closed) {
      unsubscribe?.();
      unsubscribe = null;
    }

    req.on('close', cleanup);
  });

  // Serve slide images safely
  app.get('/api/projects/:id/files/slides/:filename', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const fileName = assertValidFilename(req.params.filename);
      const filePath = resolveSafePath(getSlidesDir(projectId), fileName);
      if (!fs.existsSync(filePath)) return res.status(404).end();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(filePath);
    } catch {
      res.status(400).end();
    }
  });

  // Serve WAV audio files safely (supports range streaming & direct download)
  app.get('/api/projects/:id/files/audio/:filename', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const fileName = assertValidFilename(req.params.filename);
      const filePath = resolveSafePath(getAudioDir(projectId), fileName);
      if (!fs.existsSync(filePath)) return res.status(404).end();
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(filePath);
    } catch {
      res.status(400).end();
    }
  });

  // Serve exported MP4 files safely (supports range streaming & direct download)
  app.get('/api/projects/:id/files/exports/:filename', (req, res) => {
    try {
      const projectId = assertValidProjectId(req.params.id);
      const fileName = assertValidFilename(req.params.filename);
      const filePath = resolveSafePath(getExportsDir(projectId), fileName);
      if (!fs.existsSync(filePath)) return res.status(404).end();
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      }
      res.sendFile(filePath);
    } catch {
      res.status(400).end();
    }
  });

  // Global JSON error handler for all /api/* routes (prevents HTML error pages from Multer/Express)
  app.use(
    '/api',
    (
      err: Error & { status?: number; code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      console.error('API middleware error:', err);
      const status =
        err.status || (err.name === 'MulterError' || err.code === 'LIMIT_FILE_SIZE' ? 400 : 500);
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Tệp tải lên vượt quá giới hạn kích thước cho phép.'
          : err.message || 'Lỗi xử lý yêu cầu trên máy chủ.';
      res.status(status).json({ error: message });
    }
  );

  // Mount Vite middleware in dev or serve dist in prod
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Slide to Video AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Slide to Video AI server:', err);
  process.exit(1);
});
