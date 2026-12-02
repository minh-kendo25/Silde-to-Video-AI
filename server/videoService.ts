import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  getSlideEffectiveDuration,
  getTimelineTotalDuration,
  padSlideNumber,
  type ExportJobStatus,
  type ProjectData,
  type SlideItem,
  type TransitionType,
  type VideoResolution,
  type VideoSettings,
} from '../src/types/project.ts';
import {
  getAudioDir,
  getExportsDir,
  getSlidesDir,
  loadProject,
  resolveSafePath,
  saveProject,
} from './storage.ts';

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
    const proc = spawn('ffmpeg', ['-y', '-progress', 'pipe:1', '-nostats', ...args], {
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

async function prepareSlideAudioWav(
  slide: SlideItem,
  audioDir: string,
  settings: VideoSettings,
  targetDuration: number,
  outWavPath: string
): Promise<void> {
  const hasRealAudio = Boolean(
    slide.audioFile &&
      slide.audioDuration &&
      slide.audioDuration > 0 &&
      fs.existsSync(resolveSafePath(audioDir, slide.audioFile))
  );

  if (!hasRealAudio) {
    // Generate clean 48kHz stereo silence matching targetDuration
    await runFfmpegWithProgress(
      [
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=stereo',
        '-t',
        targetDuration.toFixed(3),
        '-c:a',
        'pcm_s16le',
        outWavPath,
      ],
      targetDuration,
      () => {}
    );
    return;
  }

  const audioPath = resolveSafePath(audioDir, slide.audioFile!);
  const preMs = Math.max(0, Math.round(settings.preDelay * 1000));
  const filter = `aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo,adelay=${preMs}|${preMs},apad=whole_dur=${targetDuration.toFixed(3)},atrim=0:${targetDuration.toFixed(3)}`;

  await runFfmpegWithProgress(
    ['-i', audioPath, '-af', filter, '-c:a', 'pcm_s16le', outWavPath],
    targetDuration,
    () => {}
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
    const audioDir = getAudioDir(project.id);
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
      await prepareSlideAudioWav(slide, audioDir, settings, duration, normWav);

      const resCfg = RESOLUTION_MAP[settings.resolution] || RESOLUTION_MAP['1080p'];
      const outputFile = `slide_${padSlideNumber(slide.index)}_${settings.resolution}.mp4`;
      const outputPath = resolveSafePath(exportsDir, outputFile);

      updateJob(jobId, {
        progress: 25,
        message: `Đang render Slide ${slide.index} (${settings.resolution})...`,
      });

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
        (ratio) => {
          updateJob(jobId, {
            progress: Math.round(25 + ratio * 73),
            message: `Đang mã hóa MP4 Slide ${slide.index} (${Math.round(ratio * 100)}%)...`,
          });
        }
      );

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
    const audioDir = getAudioDir(project.id);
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
        await prepareSlideAudioWav(slides[i], audioDir, settings, durations[i], wavOut);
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

      if (slides.length === 1 || settings.transition === 'none') {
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
            .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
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
            Math.max(0.2, settings.transitionDuration),
            durations[i - 1] * 0.35,
            durations[i] * 0.35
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

      // Persist last export metadata on project
      const latest = loadProject(project.id);
      if (latest) {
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
