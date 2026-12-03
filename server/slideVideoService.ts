import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getFfmpegBin } from './ffmpegBin.ts';
import { getMediaDir, loadProject, resolveSafePath, saveProject } from './storage.ts';
import { freezeAudioPlacements } from '../src/types/project.ts';
import type { SlideVideoClip } from '../src/types/project.ts';

function run(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(getFfmpegBin(), ['-hide_banner', '-nostdin', ...args], { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => { proc.kill(); reject(new Error('Video mất quá lâu để xử lý. Vui lòng thử clip ngắn hơn.')); }, 10 * 60_000);
    proc.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-16000); });
    proc.on('error', err => { clearTimeout(timer); reject(err); });
    proc.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve(stderr);
      else reject(new Error('Không đọc được video. Hãy chọn tệp MP4, WebM hoặc MOV hợp lệ.'));
    });
  });
}

export function parseVideoMetadata(log: string): Pick<SlideVideoClip, 'duration' | 'width' | 'height' | 'hasAudio'> {
  const time = /Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/.exec(log);
  const videoLine = log.split('\n').find(line => /Stream .*Video:/.test(line));
  const size = videoLine && /[, ](\d{2,5})x(\d{2,5})(?:[ ,\[])/.exec(videoLine);
  const duration = time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0;
  if (!size || !Number.isFinite(duration) || duration <= 0 || duration > 1800) {
    throw new Error('Video cần có hình ảnh, thời lượng lớn hơn 0 và tối đa 30 phút.');
  }
  return { duration, width: Number(size[1]), height: Number(size[2]), hasAudio: /Stream .*Audio:/.test(log) };
}

export async function attachSlideVideo(projectId: string, index: number, inputPath: string, originalName: string) {
  const initial = loadProject(projectId);
  if (!initial?.slides.some(s => s.index === index)) throw new Error('Không tìm thấy slide.');
  if (!/\.(mp4|webm|mov|m4v)$/i.test(originalName)) throw new Error('Chỉ hỗ trợ video MP4, WebM, MOV hoặc M4V.');
  // Probe the actual stream, never trust the extension or metadata supplied by the browser.
  parseVideoMetadata(await run(['-i', inputPath, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-']));
  const mediaDir = getMediaDir(projectId);
  fs.mkdirSync(mediaDir, { recursive: true });
  const fileName = `video_${index}_${crypto.randomBytes(8).toString('hex')}.mp4`;
  const outPath = resolveSafePath(mediaDir, fileName);
  try {
    await run(['-y', '-i', inputPath, '-map', '0:v:0', '-map', '0:a:0?', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,setsar=1', '-c:v', 'libx264', '-preset', 'fast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-sn', '-dn', '-movflags', '+faststart', outPath]);
    const metadata = parseVideoMetadata(await run(['-i', outPath, '-map', '0:v:0', '-frames:v', '1', '-f', 'null', '-']));
    const project = loadProject(projectId);
    const slide = project?.slides.find(s => s.index === index);
    if (!project || !slide) throw new Error('Slide đã bị xóa trong lúc tải video.');
    freezeAudioPlacements(project);
    slide.videoClip = { fileName, originalName: path.basename(originalName).slice(0, 180), ...metadata, muted: false };
    saveProject(project);
    return project;
  } catch (err) {
    fs.rmSync(outPath, { force: true });
    throw err;
  }
}

export function updateSlideVideo(projectId: string, index: number, muted: boolean | null) {
  const project = loadProject(projectId);
  const slide = project?.slides.find(s => s.index === index);
  if (!project || !slide) throw new Error('Không tìm thấy slide.');
  if (muted === null) { freezeAudioPlacements(project); delete slide.videoClip; }
  else if (slide.videoClip) slide.videoClip.muted = muted;
  else throw new Error('Slide chưa có video.');
  // Retain versioned media files for in-flight exports. Deleting the project removes them.
  saveProject(project);
  return project;
}
