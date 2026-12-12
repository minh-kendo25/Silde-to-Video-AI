import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { Worker } from 'worker_threads';
import {
  getSlideEffectiveDuration,
  getVideoClipParts,
  buildProjectTimeline,
  getSlidePresentationDuration,
  getTimelineTotalDuration,
  padSlideNumber,
  type ExportJobStatus,
  type MotionPreset,
  type ProjectData,
  type SlideItem,
  type SlideScene,
  type TransitionType,
  type VideoResolution,
  type VideoSettings,
} from '../src/types/project.ts';
import { getFfmpegBin } from './ffmpegBin.ts';
import { loadSlideScene } from './motionService.ts';
import { ensureProjectScenes } from './pptxService.ts';
import {
  getAudioDir,
  getMediaDir,
  getExportsDir,
  getSlidesDir,
  loadProject,
  resolveSafePath,
  saveProject,
} from './storage.ts';

const RENDER_WORKER_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'renderWorker.mjs');

const RESOLUTION_MAP: Record<VideoResolution, { width: number; height: number; crf: string; preset: string }> = {
  '720p': { width: 1280, height: 720, crf: '21', preset: 'fast' },
  '1080p': { width: 1920, height: 1080, crf: '20', preset: 'fast' },
  '4k': { width: 3840, height: 2160, crf: '20', preset: 'veryfast' },
};

const XFADE_MAP: Record<Exclude<TransitionType, 'none'>, string> = {
  fade: 'fade',
  slide: 'slideleft',
  dissolve: 'dissolve',
};

const jobs = new Map<string, ExportJobStatus>();

export function hasActiveVideoExport() {
  return Array.from(jobs.values()).some(job => job.status === 'running' || job.status === 'queued');
}
const jobListeners = new Map<string, Set<(job: ExportJobStatus) => void>>();

export function getExportJob(jobId: string): ExportJobStatus | undefined {
  return jobs.get(jobId);
}

export function subscribeExportJob(
  jobId: string,
  listener: (job: ExportJobStatus) => void
): () => void {
  if (!jobListeners.has(jobId)) {
    jobListeners.set(jobId, new Set());
  }
  jobListeners.get(jobId)!.add(listener);
  const current = jobs.get(jobId);
  if (current) listener(current);
  return () => {
    const set = jobListeners.get(jobId);
    if (set) {
      set.delete(listener);
      if (set.size === 0) jobListeners.delete(jobId);
    }
  };
}

function updateJob(jobId: string, patch: Partial<ExportJobStatus>): void {
  const prev = jobs.get(jobId);
  if (!prev) return;
  const next: ExportJobStatus = { ...prev, ...patch };
  jobs.set(jobId, next);
  const listeners = jobListeners.get(jobId);
  if (listeners) {
    for (const fn of listeners) {
      fn(next);
    }
  }
}

function runFfmpegWithProgress(
  args: string[],
  expectedDurationSec: number,
  onProgress: (ratio: number) => void
): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegBin(), ['-y', '-progress', 'pipe:1', '-nostats', ...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stderrBuf = '';
    let stdoutBuf = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      stdoutBuf += chunk.toString('utf8');
      const lines = stdoutBuf.split('\n');
      stdoutBuf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const us = Number(trimmed.slice('out_time_us='.length));
          if (Number.isFinite(us) && expectedDurationSec > 0) {
            const sec = us / 1_000_000;
            onProgress(Math.min(0.99, Math.max(0, sec / expectedDurationSec)));
          }
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 6000) {
        stderrBuf = stderrBuf.slice(-6000);
      }
    });

    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code === 0) {
        onProgress(1);
        resolve();
      } else {
        reject(new Error(`FFmpeg kết thúc với mã lỗi ${code}: ${stderrBuf.slice(-450)}`));
      }
    });
  });
}

async function prepareSilentAudioWav(
  targetDuration: number,
  outWavPath: string
): Promise<void> {
  // Visual segments retain their demo soundtrack; narration is mixed on an independent track later.
  await runFfmpegWithProgress(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', targetDuration.toFixed(3), '-c:a', 'pcm_s16le', outWavPath], targetDuration, () => {});
}

async function mixProjectNarration(project: ProjectData, settings: VideoSettings, outputPath: string, singleSlideIndex?: number): Promise<void> {
  const timeline = buildProjectTimeline(project.slides, settings);
  const selected = singleSlideIndex === undefined ? undefined : timeline.segments.find(segment => segment.slide.index === singleSlideIndex);
  const origin = selected?.startTime ?? 0;
  const voices = (selected ? [selected] : timeline.segments).flatMap(segment => segment.audioClips).filter(clip => clip.endTime > origin);
  const visualDuration = selected?.duration ?? timeline.visualDuration;
  const duration = selected ? Math.max(visualDuration, selected.audioEnd - origin) : timeline.totalDuration;
  if (!voices.length) return;
  const args = ['-i', outputPath];
  const filters = [`[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${duration.toFixed(3)},asetpts=PTS-STARTPTS[base]`];
  const labels = ['[base]'];
  const sources = new Map<string, number>();
  for (const [index, clip] of voices.entries()) {
    const file = clip.slide.audioFile!;
    if (!sources.has(file)) {
      const sourcePath = resolveSafePath(getAudioDir(project.id), file);
      if (!fs.existsSync(sourcePath)) throw new Error(`Không tìm thấy voice của slide ${clip.slide.index}.`);
      args.push('-i', sourcePath);
      sources.set(file, sources.size + 1);
    }
    const skip = Math.max(0, origin - clip.timelineStart);
    const sourceStart = clip.trimStart + skip;
    const delay = Math.round(Math.max(0, clip.timelineStart - origin) * 1000);
    const label = `voice${index}`;
    filters.push(`[${sources.get(file)}:a]atrim=start=${sourceStart.toFixed(3)}:end=${clip.trimEnd.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,adelay=${delay}|${delay}[${label}]`);
    labels.push(`[${label}]`);
  }
  filters.push(`${labels.join('')}amix=inputs=${labels.length}:normalize=0:dropout_transition=0,apad,atrim=duration=${duration.toFixed(3)}[audio]`);
  args.push('-filter_complex', filters.join(';'), '-map', '0:v:0', '-map', '[audio]');
  if (duration > visualDuration + 0.02) {
    const res = RESOLUTION_MAP[settings.resolution] || RESOLUTION_MAP['1080p'];
    args.push('-vf', `tpad=stop_mode=clone:stop_duration=${(duration-visualDuration+0.1).toFixed(3)}`, '-c:v', 'libx264', '-preset', res.preset, '-crf', res.crf, '-pix_fmt', 'yuv420p');
  } else args.push('-c:v', 'copy');
  const mixedPath = `${outputPath}.mixed.mp4`;
  args.push('-t', duration.toFixed(3), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', mixedPath);
  try {
    await runFfmpegWithProgress(args, duration, () => {});
    fs.rmSync(outputPath, { force: true }); fs.renameSync(mixedPath, outputPath);
  } finally { fs.rmSync(mixedPath, { force: true }); }
}

let cachedFastFontConfig: {
  loadSystemFonts: boolean;
  fontFiles?: string[];
  defaultFontFamily: string;
} | null = null;

function getFastResvgFontConfig() {
  if (cachedFastFontConfig) return cachedFastFontConfig;
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Windows\\Fonts\\segoeui.ttf',
          'C:\\Windows\\Fonts\\segoeuib.ttf',
          'C:\\Windows\\Fonts\\arial.ttf',
          'C:\\Windows\\Fonts\\arialbd.ttf',
        ]
      : [
          '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf',
          '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
          '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
        ];
  const existing = candidates.filter((p) => fs.existsSync(p));
  if (existing.length > 0) {
    cachedFastFontConfig = {
      loadSystemFonts: false,
      fontFiles: existing,
      defaultFontFamily: process.platform === 'win32' ? 'Segoe UI' : 'Noto Sans',
    };
  } else {
    cachedFastFontConfig = {
      loadSystemFonts: true,
      defaultFontFamily: 'Noto Sans',
    };
  }
  return cachedFastFontConfig;
}

function getSceneEntranceEndTime(scene: SlideScene, preset: MotionPreset): number {
  if (preset === 'none') return 0;
  let maxEnd = 0;
  for (const el of scene.elements) {
    if (!el.animation || el.animation.entrance === 'none') continue;
    const end = el.animation.delay + el.animation.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return maxEnd;
}

async function renderAnimatedSceneSegment(params: {
  scene: SlideScene;
  slidesDir: string;
  slideImageFile: string;
  normWav: string;
  duration: number;
  preset: MotionPreset;
  resCfg: { width: number; height: number; crf: string; preset: string };
  outputPath: string;
  isIntermediate?: boolean;
  onProgress: (ratio: number) => void;
}): Promise<void> {
  const {
    scene,
    slidesDir,
    slideImageFile,
    normWav,
    duration,
    preset,
    resCfg,
    outputPath,
    isIntermediate,
    onProgress,
  } = params;
  const encodePreset = isIntermediate ? 'ultrafast' : 'veryfast';
  const entranceEnd = Math.min(duration, getSceneEntranceEndTime(scene, preset) + 0.08);

  await new Promise<void>((resolve, reject) => {
    const worker = new Worker(RENDER_WORKER_PATH, {
      workerData: {
        scene,
        slidesDir,
        slideImageFile,
        normWav,
        duration,
        entranceEnd,
        preset,
        resCfg,
        encodePreset,
        outputPath,
        ffmpegBin: getFfmpegBin(),
        fontConfig: getFastResvgFontConfig(),
      },
    });

    let settled = false;
    worker.on('message', (msg: { type: string; ratio?: number; message?: string }) => {
      if (msg.type === 'progress' && typeof msg.ratio === 'number') {
        onProgress(msg.ratio);
      } else if (msg.type === 'done' && !settled) {
        settled = true;
        resolve();
      } else if (msg.type === 'error' && !settled) {
        settled = true;
        reject(new Error(msg.message || 'Lỗi kết xuất khung hình hoạt ảnh.'));
      }
    });

    worker.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    worker.on('exit', (code) => {
      if (!settled) {
        settled = true;
        reject(new Error(`Worker render kết thúc với mã lỗi ${code}.`));
      }
    });
  });
}

async function renderSlideSegmentMp4(params: {
  project: ProjectData;
  slide: SlideItem;
  imagePath: string;
  normWav: string;
  duration: number;
  settings: VideoSettings;
  resCfg: { width: number; height: number; crf: string; preset: string };
  outputPath: string;
  isIntermediate?: boolean;
  onProgress: (ratio: number) => void;
}): Promise<void> {
  const {
    project,
    slide,
    imagePath,
    normWav,
    duration,
    settings,
    resCfg,
    outputPath,
    isIntermediate,
    onProgress,
  } = params;
  if (slide.videoClip) {
    const clip = slide.videoClip;
    const clipPath = resolveSafePath(getMediaDir(project.id), clip.fileName);
    if (!fs.existsSync(clipPath)) throw new Error(`Không tìm thấy video của Slide ${slide.index}.`);
    const includeSlide = !clip.replacesSlide;
    const baseDuration = includeSlide ? getSlidePresentationDuration(slide, settings) : 0;
    const basePath = `${outputPath}.base.mp4`;
    try {
      if (includeSlide) {
        await renderSlideSegmentMp4({ ...params, slide: { ...slide, videoClip: undefined }, duration: baseDuration, outputPath: basePath, onProgress: r => onProgress(r * 0.4) });
      }
      const vf = `scale=${resCfg.width}:${resCfg.height}:force_original_aspect_ratio=decrease,pad=${resCfg.width}:${resCfg.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p,settb=AVTB`;
      const af = 'aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo';
      const source = includeSlide ? 1 : 0;
      const sound = clip.hasAudio ? source : source + 1;
      const filters: string[] = [];
      const inputs: string[] = [];
      if (includeSlide) {
        filters.push(`[0:v]${vf},setpts=PTS-STARTPTS[vbase]`);
        filters.push(`[0:a]${af},apad,atrim=duration=${baseDuration.toFixed(6)},asetpts=PTS-STARTPTS[abase]`);
        inputs.push('[vbase][abase]');
      }
      for (const [index, part] of getVideoClipParts(clip).entries()) {
        const range = `start=${part.start.toFixed(6)}:end=${part.end.toFixed(6)}`;
        filters.push(`[${source}:v:0]tpad=stop_mode=clone:stop_duration=0.1,trim=${range},setpts=PTS-STARTPTS,${vf}[vp${index}]`);
        filters.push(`[${sound}:a:0]${af},volume=${clip.muted ? 0 : 1},apad,atrim=${range},asetpts=PTS-STARTPTS[ap${index}]`);
        inputs.push(`[vp${index}][ap${index}]`);
      }
      filters.push(`${inputs.join('')}concat=n=${inputs.length}:v=1:a=1[v][a]`);
      const args = includeSlide ? ['-i', basePath, '-i', clipPath] : ['-i', clipPath];
      if (!clip.hasAudio) args.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo');
      args.push('-filter_complex', filters.join(';'), '-map', '[v]', '-map', '[a]', '-t', duration.toFixed(3), '-c:v', 'libx264', '-preset', resCfg.preset, '-crf', resCfg.crf, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outputPath);
      await runFfmpegWithProgress(args, duration, r => onProgress(includeSlide ? 0.4 + r * 0.6 : r));
    } finally { if (includeSlide) fs.rmSync(basePath, { force: true }); }
    return;
  }

  const preset: MotionPreset = settings.motionPreset || 'smooth';

  if (preset !== 'none') {
    if (project.renderEngine === 'ooxml' || project.renderEngine === 'powerpoint') {
      const scene = loadSlideScene(project.id, slide);
      if (scene && scene.elements.length > 0) {
        await renderAnimatedSceneSegment({
          scene,
          slidesDir: getSlidesDir(project.id),
          slideImageFile: slide.imageFile,
          normWav,
          duration,
          preset,
          resCfg,
          outputPath,
          isIntermediate,
          onProgress,
        });
        return;
      }
    }
  }

  // Keep raster-only and unverified slides intact; slide transitions still apply.
  const vf = `scale=${resCfg.width}:${resCfg.height}:force_original_aspect_ratio=decrease,pad=${resCfg.width}:${resCfg.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p`;
  await runFfmpegWithProgress(
    [
      '-loop',
      '1',
      '-framerate',
      '30',
      '-t',
      duration.toFixed(3),
      '-i',
      imagePath,
      '-i',
      normWav,
      '-vf',
      vf,
      '-c:v',
      'libx264',
      '-preset',
      resCfg.preset,
      '-crf',
      resCfg.crf,
      '-tune',
      'stillimage',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '192k',
      '-movflags',
      '+faststart',
      '-shortest',
      outputPath,
    ],
    duration,
    onProgress
  );
}

export function startSingleSlideExport(
  project: ProjectData,
  slideIndex: number,
  settingsOverride?: VideoSettings
): ExportJobStatus {
  const settings = settingsOverride || project.videoSettings;
  const slide = project.slides.find((s) => s.index === slideIndex);
  if (!slide) {
    throw new Error(`Không tìm thấy slide ${slideIndex}.`);
  }

  const jobId = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const job: ExportJobStatus = {
    id: jobId,
    projectId: project.id,
    type: 'slide',
    slideIndex,
    status: 'queued',
    progress: 0,
    message: `Đang chuẩn bị xuất video cho Slide ${slideIndex}...`,
    startedAt: Date.now(),
  };
  jobs.set(jobId, job);

  void (async () => {
    const exportsDir = getExportsDir(project.id);
    const slidesDir = getSlidesDir(project.id);
    const tmpDir = path.resolve(exportsDir, `_tmp_${jobId}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      updateJob(jobId, { status: 'running', progress: 10, message: 'Đang đồng bộ âm thanh slide...' });

      const duration = getSlideEffectiveDuration(slide, settings);
      const imagePath = resolveSafePath(slidesDir, slide.imageFile);
      if (!fs.existsSync(imagePath)) {
        throw new Error(`Không tìm thấy ảnh của Slide ${slide.index}.`);
      }

      const normWav = path.resolve(tmpDir, 'slide_audio.wav');
      await prepareSilentAudioWav( getSlidePresentationDuration(slide, settings), normWav);

      const resCfg = RESOLUTION_MAP[settings.resolution] || RESOLUTION_MAP['1080p'];
      const outputFile = `slide_${padSlideNumber(slide.index)}_${settings.resolution}.mp4`;
      const outputPath = resolveSafePath(exportsDir, outputFile);

      updateJob(jobId, {
        progress: 25,
        message:
          (settings.motionPreset || 'smooth') !== 'none'
            ? `Đang render hoạt ảnh Slide ${slide.index} (${settings.resolution})...`
            : `Đang render Slide ${slide.index} (${settings.resolution})...`,
      });

      const readyProject =
        (settings.motionPreset || 'smooth') !== 'none'
          ? await ensureProjectScenes(project)
          : project;
      const readySlide = readyProject.slides.find((s) => s.index === slide.index) || slide;

      await renderSlideSegmentMp4({
        project: readyProject,
        slide: readySlide,
        imagePath,
        normWav,
        duration,
        settings,
        resCfg,
        outputPath,
        onProgress: (ratio) => {
          updateJob(jobId, {
            progress: Math.round(25 + ratio * 73),
            message: `Đang mã hóa MP4 Slide ${slide.index} (${Math.round(ratio * 100)}%)...`,
          });
        },
      });

      await mixProjectNarration(readyProject, settings, outputPath, slideIndex);

      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        message: `Xuất thành công ${outputFile}.`,
        outputFile,
        completedAt: Date.now(),
      });
    } catch (err) {
      updateJob(jobId, {
        status: 'error',
        error: err instanceof Error ? err.message : 'Lỗi xuất video slide.',
        message: 'Xuất video thất bại.',
        completedAt: Date.now(),
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  })();

  return job;
}

export function startFullVideoExport(
  project: ProjectData,
  settingsOverride?: VideoSettings
): ExportJobStatus {
  if (project.slides.length === 0) {
    throw new Error('Dự án không có slide nào để xuất video.');
  }

  const settings = settingsOverride || project.videoSettings;
  const jobId = `job_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const job: ExportJobStatus = {
    id: jobId,
    projectId: project.id,
    type: 'full',
    status: 'queued',
    progress: 0,
    message: 'Đang khởi tạo tiến trình xuất video MP4...',
    startedAt: Date.now(),
  };
  jobs.set(jobId, job);

  void (async () => {
    const exportsDir = getExportsDir(project.id);
    const slidesDir = getSlidesDir(project.id);
    const tmpDir = path.resolve(exportsDir, `_tmp_${jobId}`);
    fs.mkdirSync(tmpDir, { recursive: true });

    try {
      const resCfg = RESOLUTION_MAP[settings.resolution] || RESOLUTION_MAP['1080p'];
      const slides = project.slides;
      const durations = slides.map((s) => getSlideEffectiveDuration(s, settings));
      const totalExpectedDuration = getTimelineTotalDuration(slides, settings);

      updateJob(jobId, {
        status: 'running',
        progress: 5,
        message: `Đang chuẩn hóa âm thanh cho ${slides.length} slide...`,
      });

      const normAudioFiles: string[] = [];
      for (let i = 0; i < slides.length; i++) {
        const wavOut = path.resolve(tmpDir, `audio_${padSlideNumber(i + 1)}.wav`);
        await prepareSilentAudioWav( getSlidePresentationDuration(slides[i], settings), wavOut);
        normAudioFiles.push(wavOut);
        const prepPct = 5 + Math.round(((i + 1) / slides.length) * 20);
        updateJob(jobId, {
          progress: prepPct,
          message: `Đang đồng bộ audio slide ${i + 1}/${slides.length}...`,
        });
      }

      const outputFile = `presentation_${settings.resolution}_${Date.now().toString(36)}.mp4`;
      const outputPath = resolveSafePath(exportsDir, outputFile);
      const scaleFilter = `scale=${resCfg.width}:${resCfg.height}:force_original_aspect_ratio=decrease,pad=${resCfg.width}:${resCfg.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=30,format=yuv420p`;

      const motionPreset: MotionPreset = settings.motionPreset || 'smooth';
      const readyProject = motionPreset !== 'none' ? await ensureProjectScenes(project) : project;
      const readySlides = readyProject.slides;

      if (motionPreset !== 'none' || slides.some(slide => slide.videoClip)) {
        // Render slides in parallel on real OS worker_threads (capped at 3 to avoid RAM spikes)
        const concurrency = Math.min(3, Math.max(1, Math.floor(os.cpus().length / 2)));
        const segmentPaths: string[] = new Array(readySlides.length);
        const slideRatios: number[] = new Array(readySlides.length).fill(0);
        let completedCount = 0;
        let nextIndex = 0;
        const isIntermediate = readySlides.length > 1 && settings.transition !== 'none';

        const reportParallelProgress = () => {
          const sum = slideRatios.reduce((acc, v) => acc + v, 0);
          const avg = sum / Math.max(1, readySlides.length);
          updateJob(jobId, {
            progress: Math.round(22 + avg * 60),
            message: `Đang render hoạt ảnh song song (${completedCount}/${readySlides.length} slide xong · ${settings.resolution})...`,
          });
        };

        reportParallelProgress();

        const worker = async () => {
          while (true) {
            const i = nextIndex++;
            if (i >= readySlides.length) break;
            const slide = readySlides[i];
            const imgPath = resolveSafePath(slidesDir, slide.imageFile);
            if (!fs.existsSync(imgPath)) {
              throw new Error(`Không tìm thấy ảnh của Slide ${slide.index}.`);
            }
            const segPath = path.resolve(tmpDir, `seg_${padSlideNumber(i + 1)}.mp4`);
            await renderSlideSegmentMp4({
              project: readyProject,
              slide,
              imagePath: imgPath,
              normWav: normAudioFiles[i],
              duration: durations[i],
              settings,
              resCfg,
              outputPath: segPath,
              isIntermediate,
              onProgress: (ratio) => {
                slideRatios[i] = ratio;
                reportParallelProgress();
              },
            });
            segmentPaths[i] = segPath;
            slideRatios[i] = 1;
            completedCount++;
            reportParallelProgress();
          }
        };

        await Promise.all(
          Array.from({ length: Math.min(concurrency, readySlides.length) }, () => worker())
        );

        if (segmentPaths.length === 1) {
          fs.copyFileSync(segmentPaths[0], outputPath);
        } else if (settings.transition === 'none') {
          updateJob(jobId, { progress: 86, message: 'Đang ghép nối các đoạn video hoạt ảnh...' });
          const listPath = path.resolve(tmpDir, 'concat.txt');
          const listContent = segmentPaths
            .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
            .join('\n');
          fs.writeFileSync(listPath, listContent, 'utf8');

          await runFfmpegWithProgress(
            [
              '-f',
              'concat',
              '-safe',
              '0',
              '-i',
              listPath,
              '-c',
              'copy',
              '-movflags',
              '+faststart',
              outputPath,
            ],
            totalExpectedDuration,
            (ratio) => {
              updateJob(jobId, {
                progress: Math.round(86 + ratio * 13),
                message: 'Đang hoàn tất tệp MP4...',
              });
            }
          );
        } else {
          // Chain xfade + acrossfade transitions across the animated MP4 segments
          const xfadeType = XFADE_MAP[settings.transition] || 'fade';
          const inputArgs: string[] = [];
          const filterLines: string[] = [];

          for (let i = 0; i < segmentPaths.length; i++) {
            inputArgs.push('-i', segmentPaths[i]);
            filterLines.push(`[${i}:v]settb=AVTB,setpts=PTS-STARTPTS[v${i}]`);
            filterLines.push(`[${i}:a]asetpts=PTS-STARTPTS[a${i}]`);
          }

          let currentV = 'v0';
          let currentA = 'a0';
          let timelineLength = durations[0];

          for (let i = 1; i < segmentPaths.length; i++) {
            const overlap = Math.min(
              Math.max(0, settings.transitionDuration),
              durations[i - 1] * 0.4,
              durations[i] * 0.4
            );
            const offset = Math.max(0, timelineLength - overlap);
            const nextV = i === segmentPaths.length - 1 ? 'vout' : `vt${i}`;
            const nextA = i === segmentPaths.length - 1 ? 'aout' : `at${i}`;

            filterLines.push(
              `[${currentV}][v${i}]xfade=transition=${xfadeType}:duration=${overlap.toFixed(3)}:offset=${offset.toFixed(3)}[${nextV}]`
            );
            filterLines.push(
              `[${currentA}][a${i}]acrossfade=d=${overlap.toFixed(3)}:c1=tri:c2=tri[${nextA}]`
            );

            currentV = nextV;
            currentA = nextA;
            timelineLength = offset + durations[i];
          }

          const filterScriptPath = path.resolve(tmpDir, 'filtergraph_anim.txt');
          fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf8');

          updateJob(jobId, {
            progress: 84,
            message: 'Đang ghép hiệu ứng chuyển cảnh giữa các slide...',
          });

          await runFfmpegWithProgress(
            [
              ...inputArgs,
              '-filter_complex_script',
              filterScriptPath,
              '-map',
              '[vout]',
              '-map',
              '[aout]',
              '-c:v',
              'libx264',
              '-preset',
              resCfg.preset,
              '-crf',
              resCfg.crf,
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-movflags',
              '+faststart',
              outputPath,
            ],
            timelineLength,
            (ratio) => {
              updateJob(jobId, {
                progress: Math.round(84 + ratio * 15),
                message: `Đang hoàn tất video MP4 (${Math.round(ratio * 100)}%)...`,
              });
            }
          );
        }
      } else if (slides.length === 1 || settings.transition === 'none') {
        // Build crisp per-slide segments and concatenate cleanly (handles arbitrarily large decks without OOM)
        const segmentPaths: string[] = [];
        for (let i = 0; i < slides.length; i++) {
          const slide = slides[i];
          const imgPath = resolveSafePath(slidesDir, slide.imageFile);
          if (!fs.existsSync(imgPath)) {
            throw new Error(`Không tìm thấy ảnh của Slide ${slide.index}.`);
          }
          const segPath = path.resolve(tmpDir, `seg_${padSlideNumber(i + 1)}.mp4`);
          await runFfmpegWithProgress(
            [
              '-loop',
              '1',
              '-framerate',
              '30',
              '-t',
              durations[i].toFixed(3),
              '-i',
              imgPath,
              '-i',
              normAudioFiles[i],
              '-vf',
              scaleFilter,
              '-c:v',
              'libx264',
              '-preset',
              resCfg.preset,
              '-crf',
              resCfg.crf,
              '-tune',
              'stillimage',
              '-pix_fmt',
              'yuv420p',
              '-c:a',
              'aac',
              '-b:a',
              '192k',
              '-ar',
              '48000',
              '-ac',
              '2',
              '-shortest',
              segPath,
            ],
            durations[i],
            (ratio) => {
              const segProgress = (i + ratio) / slides.length;
              updateJob(jobId, {
                progress: Math.round(25 + segProgress * 65),
                message: `Đang render Slide ${i + 1}/${slides.length} (${settings.resolution})...`,
              });
            }
          );
          segmentPaths.push(segPath);
        }

        if (segmentPaths.length === 1) {
          fs.copyFileSync(segmentPaths[0], outputPath);
        } else {
          updateJob(jobId, { progress: 92, message: 'Đang ghép nối toàn bộ các đoạn video...' });
          const listPath = path.resolve(tmpDir, 'concat.txt');
          const listContent = segmentPaths
            .map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`)
            .join('\n');
          fs.writeFileSync(listPath, listContent, 'utf8');

          await runFfmpegWithProgress(
            [
              '-f',
              'concat',
              '-safe',
              '0',
              '-i',
              listPath,
              '-c',
              'copy',
              '-movflags',
              '+faststart',
              outputPath,
            ],
            totalExpectedDuration,
            (ratio) => {
              updateJob(jobId, {
                progress: Math.round(92 + ratio * 7),
                message: 'Đang hoàn tất tệp MP4...',
              });
            }
          );
        }
      } else {
        // Real FFmpeg xfade + acrossfade transitions
        const xfadeType = XFADE_MAP[settings.transition] || 'fade';
        const inputArgs: string[] = [];
        const filterLines: string[] = [];

        for (let i = 0; i < slides.length; i++) {
          const imgPath = resolveSafePath(slidesDir, slides[i].imageFile);
          if (!fs.existsSync(imgPath)) {
            throw new Error(`Không tìm thấy ảnh của Slide ${slides[i].index}.`);
          }
          inputArgs.push(
            '-loop',
            '1',
            '-framerate',
            '30',
            '-t',
            durations[i].toFixed(3),
            '-i',
            imgPath
          );
        }
        for (let i = 0; i < slides.length; i++) {
          inputArgs.push('-i', normAudioFiles[i]);
        }

        // Normalize every video input
        for (let i = 0; i < slides.length; i++) {
          filterLines.push(`[${i}:v]${scaleFilter},settb=AVTB,setpts=PTS-STARTPTS[v${i}]`);
        }

        // Chain xfade for video and acrossfade for audio with exact shared overlap
        let currentV = 'v0';
        let currentA = `${slides.length}:a`;
        let timelineLength = durations[0];

        for (let i = 1; i < slides.length; i++) {
          const overlap = Math.min(
            Math.max(0, settings.transitionDuration),
            durations[i - 1] * 0.4,
            durations[i] * 0.4
          );
          const offset = Math.max(0, timelineLength - overlap);
          const nextV = i === slides.length - 1 ? 'vout' : `vt${i}`;
          const nextA = i === slides.length - 1 ? 'aout' : `at${i}`;

          filterLines.push(
            `[${currentV}][v${i}]xfade=transition=${xfadeType}:duration=${overlap.toFixed(3)}:offset=${offset.toFixed(3)}[${nextV}]`
          );
          filterLines.push(
            `[${currentA}][${slides.length + i}:a]acrossfade=d=${overlap.toFixed(3)}:c1=tri:c2=tri[${nextA}]`
          );

          currentV = nextV;
          currentA = nextA;
          timelineLength = offset + durations[i];
        }

        const filterScriptPath = path.resolve(tmpDir, 'filtergraph.txt');
        fs.writeFileSync(filterScriptPath, filterLines.join(';\n'), 'utf8');

        updateJob(jobId, {
          progress: 28,
          message: `Đang render video ${settings.resolution} với hiệu ứng chuyển cảnh...`,
        });

        await runFfmpegWithProgress(
          [
            ...inputArgs,
            '-filter_complex_script',
            filterScriptPath,
            '-map',
            '[vout]',
            '-map',
            '[aout]',
            '-c:v',
            'libx264',
            '-preset',
            resCfg.preset,
            '-crf',
            resCfg.crf,
            '-pix_fmt',
            'yuv420p',
            '-c:a',
            'aac',
            '-b:a',
            '192k',
            '-movflags',
            '+faststart',
            outputPath,
          ],
          timelineLength,
          (ratio) => {
            updateJob(jobId, {
              progress: Math.round(28 + ratio * 70),
              message: `Đang kết xuất video MP4 (${Math.round(ratio * 100)}%)...`,
            });
          }
        );
      }

      updateJob(jobId, { progress: 98, message: 'Đang ghép track voice theo timeline...' });
      await mixProjectNarration(readyProject, settings, outputPath);

      // Persist last export metadata on project
      const latest = loadProject(project.id);
      if (latest && (latest.slideListRevision ?? 0) === (readyProject.slideListRevision ?? 0)) {
        latest.lastExportFile = outputFile;
        latest.lastExportAt = Date.now();
        latest.lastExportResolution = settings.resolution;
        latest.videoSettings = settings;
        saveProject(latest);
      }

      updateJob(jobId, {
        status: 'completed',
        progress: 100,
        message: 'Xuất video MP4 hoàn tất!',
        outputFile,
        completedAt: Date.now(),
      });
    } catch (err) {
      updateJob(jobId, {
        status: 'error',
        error: err instanceof Error ? err.message : 'Lỗi không xác định khi xuất video MP4.',
        message: 'Xuất video thất bại.',
        completedAt: Date.now(),
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  })();

  return job;
}
