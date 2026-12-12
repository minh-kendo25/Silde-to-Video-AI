import { registerAiSettingsRoutes } from './server/aiSettingsRoutes.ts';
import { importPdfProject } from './server/pdfProjectService.ts';
import { attachPowerPointSlideVideo } from './server/powerPointVideoService.ts';
import { removeProjectSlide } from './server/slideEditService.ts';
import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  padSlideNumber,
  freezeAudioPlacements,
  getAudioEdit,
  normalizeAudioEdit,
  MAX_AUDIO_PARTS,
  MIN_SLIDE_DURATION,
  MAX_SLIDE_DURATION,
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
  getMediaDir,
  getExportsDir,
  getSlidesDir,
  getUploadsDir,
  listProjects,
  loadProject,
  resolveSafePath,
  saveProject,
} from './server/storage.ts';
import { createAudioZipBuffer, generateSlideAudio } from './server/ttsService.ts';
import { getProjectTextBoxes, updateProjectTextBox } from './server/textEditService.ts';
import { attachSlideVideo, updateSlideVideo } from './server/slideVideoService.ts';
import { getLiveTextEditor, saveLiveText } from './server/liveTextService.ts';
import {
  getExportJob,
  hasActiveVideoExport,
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

const videoUpload = multer({ dest: getUploadsDir(), limits: { fileSize: 150 * 1024 * 1024, files: 1 } });

interface UploadSession {
  id: string;
  fileName: string;
  filePath: string;
  totalSize: number;
  receivedBytes: number;
  createdAt: number;
  kind: 'pptx' | 'pdf';
  motionPreset: MotionPreset;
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
  let activeWrites = 0;
  app.use('/api', (req, res, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      activeWrites++;
      res.once('close', () => { activeWrites--; });
    }
    next();
  });
  app.get('/api/update-readiness', (_req, res) => {
    const importing = Array.from(importJobs.values()).some(job => job.status === 'running');
    res.set('Cache-Control', 'no-store').json({ ready: !activeWrites && !importing && !hasActiveVideoExport() });
  });
  app.use(express.json({ limit: '24mb' }));
  registerAiSettingsRoutes(app);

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
      const { fileName, totalSize, animate } = req.body as { fileName?: string; totalSize?: number; animate?: boolean };
      if (typeof fileName !== 'string' || !/\.(pptx|pdf)$/i.test(fileName)) {
        return res.status(400).json({ error: 'Vui lòng chọn tệp .pptx hoặc .pdf.' });
      }
      const kind = /\.pdf$/i.test(fileName) ? 'pdf' : 'pptx';
      const size = Number(totalSize) || 0;
      if (size <= 0 || size > 200 * 1024 * 1024) {
        return res.status(400).json({ error: 'Kích thước file không hợp lệ (tối đa 200MB).' });
      }

      const uploadId = `upl_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const filePath = resolveSafePath(getUploadsDir(), `${uploadId}.${kind}`);
      fs.writeFileSync(filePath, Buffer.alloc(0));

      uploadSessions.set(uploadId, {
        id: uploadId,
        fileName,
        filePath,
        totalSize: size,
        receivedBytes: 0,
        createdAt: Date.now(),
        kind,
        motionPreset: animate === true ? 'minimal' : 'none',
      });

      res.json({ uploadId });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể bắt đầu tải tệp.',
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
        if (session.receivedBytes + chunk.length > session.totalSize) {
          return res.status(400).json({ error: 'Dữ liệu tải lên vượt kích thước đã khai báo.' });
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
      if (session.receivedBytes !== session.totalSize) return res.status(400).json({ error: 'Tệp chưa được tải lên đầy đủ.' });
      uploadSessions.delete(uploadId);

      const jobId = `imp_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
      const job: ImportJobState = {
        id: jobId,
        status: 'running',
        progress: 5,
        message: 'Đang đọc tài liệu…',
      };
      importJobs.set(jobId, job);

      void (async () => {
        try {
          const onProgress = (pct: number, msg: string) => {
            const current = importJobs.get(jobId);
            if (current) {
              current.progress = pct;
              current.message = msg;
            }
          };
          const project = session.kind === 'pdf'
            ? await importPdfProject(session.filePath, session.fileName, onProgress)
            : await importPptxFile(fs.readFileSync(session.filePath), session.fileName, onProgress, session.motionPreset);
          const current = importJobs.get(jobId);
          if (current) {
            current.status = 'completed';
            current.progress = 100;
            current.message = 'Đã nhập tài liệu.';
            current.project = project;
          }
        } catch (err) {
          console.error('Background document import error:', err);
          const current = importJobs.get(jobId);
          if (current) {
            current.status = 'error';
            current.error =
              err instanceof Error ? err.message : 'Không thể đọc tài liệu.';
            current.message = 'Nhập tài liệu thất bại.';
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
          error: err instanceof Error ? err.message : 'Không thể hoàn tất tải tệp.',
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
        freezeAudioPlacements(project);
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

  app.get('/api/projects/:id/slides/:index/live-text', async (req, res) => {
    try {
      const project = loadProject(assertValidProjectId(req.params.id));
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      res.json(await getLiveTextEditor(project, Number(req.params.index)));
    } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể mở trình chỉnh chữ.' }); }
  });
  app.put('/api/projects/:id/slides/:index/live-text', async (req, res) => {
    try { res.json(await saveLiveText(assertValidProjectId(req.params.id), Number(req.params.index), req.body)); }
    catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lưu chữ.' }); }
  });

  app.get('/api/projects/:id/slides/:index/textboxes', async (req, res) => {
    try {
      const project = loadProject(assertValidProjectId(req.params.id));
      if (!project) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
      res.json(await getProjectTextBoxes(project, Number(req.params.index)));
    } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể đọc ô chữ.' }); }
  });
  app.patch('/api/projects/:id/slides/:index/textboxes/:shapeId', async (req, res) => {
    try {
      res.json(await updateProjectTextBox(assertValidProjectId(req.params.id), Number(req.params.index), req.params.shapeId, req.body?.reset === true ? null : req.body));
    } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể sửa chữ.' }); }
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
        const rendered = await renderPdfToPngs(tmpPdfPath, slidesDir, project.slides.length, `pdf_${crypto.randomBytes(8).toString('hex')}`);
        const latest = loadProject(projectId);
        if (!latest) return res.status(404).json({ error: 'Không tìm thấy dự án.' });
        if ((latest.slideListRevision ?? 0) !== (project.slideListRevision ?? 0)) {
          return res.status(409).json({ error: 'Một số slide đã thay đổi. Hãy nhập lại PDF để cập nhật ảnh.' });
        }
        const now = Date.now();
        for (let i = 0; i < rendered.length && i < latest.slides.length; i++) {
          latest.slides[i].imageFile = rendered[i];
          latest.slides[i].imageUpdatedAt = now;
          latest.slides[i].visualOverride = true;
        }
        saveProject(latest);
        res.json({ project: latest, updatedCount: rendered.length });
      } finally {
        if (fs.existsSync(tmpPdfPath)) fs.unlinkSync(tmpPdfPath);
      }
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Không thể chuyển đổi file PDF.',
      });
    }
  });

  // Videos are stored locally per project and appended after each slide's narration.
  app.post('/api/projects/:id/slides/:index/video', videoUpload.single('file'), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: 'Vui lòng chọn video.' });
      const id = assertValidProjectId(req.params.id);
      const project = loadProject(id);
      if (!project?.slides.some(slide => slide.index === Number(req.params.index))) return res.status(404).json({ error: 'Không tìm thấy slide.' });
      const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
      res.json({ project: await attachSlideVideo(id, Number(req.params.index), req.file.path, name) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể thêm video.' });
    } finally {
      if (req.file) fs.rmSync(req.file.path, { force: true });
    }
  });
  app.post('/api/projects/:id/slides/:index/powerpoint-video', async (req, res) => {
    try {
      res.json({ project: await attachPowerPointSlideVideo(assertValidProjectId(req.params.id), Number(req.params.index)) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xuất animation PowerPoint.' });
    }
  });
  app.delete('/api/projects/:id/slides/:index/video', (req, res) => {
    try { res.json({ project: updateSlideVideo(assertValidProjectId(req.params.id), Number(req.params.index), null) }); }
    catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể gỡ video.' }); }
  });
  app.patch('/api/projects/:id/slides/:index/video', (req, res) => {
    try {
      const { muted, fileName, parts, replacesSlide } = req.body || {};
      const edit = typeof muted === 'boolean' ? muted : req.body;
      if (typeof edit !== 'boolean' && (typeof fileName !== 'string' || (parts === undefined && replacesSlide === undefined))) {
        return res.status(400).json({ error: 'Thay đổi video không hợp lệ.' });
      }
      res.json({ project: updateSlideVideo(assertValidProjectId(req.params.id), Number(req.params.index), edit) });
    } catch (err) { res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể lưu video.' }); }
  });
  app.get('/api/projects/:id/files/media/:filename', (req, res) => {
    try {
      const filePath = resolveSafePath(getMediaDir(assertValidProjectId(req.params.id)), assertValidFilename(req.params.filename));
      if (!fs.existsSync(filePath)) return res.status(404).end();
      res.sendFile(filePath); // Express supports HTTP Range for seeking.
    } catch { res.status(400).end(); }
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
      slide.visualOverride = true;
      slide.imageUpdatedAt = Date.now();
      saveProject(project);
      res.json({ slide, project });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể cập nhật ảnh slide.' });
    }
  });

  // Update slide Speaker Notes or per-slide voice settings
  app.delete('/api/projects/:id/slides/:index', (req, res) => {
    try {
      const project = loadProject(assertValidProjectId(req.params.id));
      const index = Number(req.params.index);
      if (!project || !project.slides.some(slide => slide.index === index)) {
        return res.status(404).json({ error: 'Không tìm thấy slide.' });
      }
      res.json({ project: removeProjectSlide(project, index) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Không thể xóa slide.' });
    }
  });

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

      const { notes, useCustomVoice, voiceOverride, durationOverride } = req.body as {
        notes?: string;
        durationOverride?: number | null;
        useCustomVoice?: boolean;
        voiceOverride?: VoiceConfig;
      };

      if (Object.prototype.hasOwnProperty.call(req.body, 'audioEdit')) {
        const edit = req.body.audioEdit;
        if (!slide.audioFile || !slide.audioDuration) return res.status(400).json({ error: 'Slide chưa có voice để chỉnh.' });
        const valid = normalizeAudioEdit(edit, slide.audioDuration);
        if (edit !== null && (!valid || slide.audioParts !== undefined)) {
          return res.status(400).json({ error: 'Voice chỉ được cắt trong phạm vi file gốc; không thể kéo dài quá điểm kết thúc.' });
        }
        freezeAudioPlacements(project);
        const position = getAudioEdit(slide, 0)!.timelineStart;
        delete slide.audioParts;
        slide.audioEdit = valid ?? { timelineStart: position, trimStart: 0, trimEnd: slide.audioDuration };
      }

      if (Object.hasOwn(req.body, 'audioParts')) {
        const parts = req.body.audioParts;
        if (!slide.audioFile || !slide.audioDuration) return res.status(400).json({ error: 'Slide chưa có voice để chỉnh.' });
        if (req.body.audioGeneratedAt !== (slide.audioGeneratedAt ?? null)) {
          return res.status(409).json({ error: 'File lời đọc đã thay đổi. Hãy mở lại dự án.' });
        }
        const valid = Array.isArray(parts) && parts.length <= MAX_AUDIO_PARTS
          ? parts.map(part => normalizeAudioEdit(part, slide.audioDuration!)) : null;
        if (!valid || valid.some(part => part === null)) return res.status(400).json({ error: 'Điểm cắt lời đọc không hợp lệ.' });
        freezeAudioPlacements(project);
        slide.audioParts = valid.filter(part => part !== null);
      }

      if (Object.prototype.hasOwnProperty.call(req.body, 'durationOverride')) {
        freezeAudioPlacements(project);
        if (durationOverride === null) delete slide.durationOverride;
        else if (typeof durationOverride === 'number' && Number.isFinite(durationOverride) && durationOverride >= MIN_SLIDE_DURATION && durationOverride <= MAX_SLIDE_DURATION) {
          slide.durationOverride = Math.round(durationOverride * 1000) / 1000;
        } else return res.status(400).json({ error: `Thời lượng slide phải từ ${MIN_SLIDE_DURATION} đến ${MAX_SLIDE_DURATION} giây.` });
      }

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

      if ('audioEdit' in req.body || 'audioParts' in req.body || 'durationOverride' in req.body) {
        delete project.lastExportFile; delete project.lastExportAt; delete project.lastExportResolution;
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
      const freshProject = loadProject(projectId);
      const freshSlide = freshProject?.slides.find((s) => s.index === slideIndex);
      if (!freshProject || !freshSlide) return res.status(404).json({ error: 'Slide đã bị xóa.' });
      freezeAudioPlacements(freshProject);
      freshSlide.audioFile = audioFile;
      freshSlide.audioDuration = audioDuration;
      freshSlide.audioStatus = 'ready';
      freshSlide.audioGeneratedAt = Date.now();
      freshSlide.audioSourceNotes = freshSlide.notes;
      freshSlide.audioError = undefined;
      // A newly generated voice starts untrimmed at its slide's current position.
      delete freshSlide.audioEdit;
      delete freshSlide.audioParts;
      freezeAudioPlacements(freshProject);
      delete freshProject.lastExportFile; delete freshProject.lastExportAt; delete freshProject.lastExportResolution;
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

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Chức năng chưa có trong phiên máy chủ này. Hãy khởi động lại tool rồi thử lại.' }); });

  // Mount Vite middleware in dev or serve dist in prod
  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: process.env.DISABLE_HMR === 'true' ? false : { port: Number(process.env.VITE_WS_PORT || PORT + 21678) } },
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

  app.listen(PORT, process.env.HOST || '127.0.0.1', () => {
    console.log(`Slide to Video AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Slide to Video AI server:', err);
  process.exit(1);
});
