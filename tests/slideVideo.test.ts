import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { Resvg } from '@resvg/resvg-js';
import { attachSlideVideo, parseVideoMetadata, updateSlideVideo } from '../server/slideVideoService.ts';
import { getFfmpegBin } from '../server/ffmpegBin.ts';
import { getExportJob, startFullVideoExport, startSingleSlideExport } from '../server/videoService.ts';
import { getProjectDir, getSlidesDir, getExportsDir, loadProject, saveProject } from '../server/storage.ts';
import { DEFAULT_VIDEO_SETTINGS, DEFAULT_VOICE_CONFIG, getSlidePresentationDuration, getTimelineTotalDuration, type ProjectData } from '../src/types/project.ts';
import { buildTimelineSegments } from '../src/components/PreviewStage.tsx';

const bin = getFfmpegBin();
const ff = (args: string[]) => execFileSync(bin, ['-hide_banner', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
async function completed(jobId: string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const job = getExportJob(jobId)!;
    if (job.status === 'error') throw new Error(job.error);
    if (job.status === 'completed') return job;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Export timed out');
}
function pixel(file: string, time: number) {
  return ff(['-ss', String(time), '-i', file, '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
}

function meanVolume(file: string) {
  const result = spawnSync(bin, ['-hide_banner', '-ss', '1.1', '-t', '1', '-i', file, '-af', 'volumedetect', '-vn', '-f', 'null', '-'], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stderr);
  const match = /mean_volume: ([\w.+-]+) dB/.exec(result.stderr);
  assert.ok(match, result.stderr);
  return match[1] === '-inf' ? -Infinity : Number(match[1]);
}

test('metadata requires an actual video stream and bounded positive duration', () => {
  assert.throws(() => parseVideoMetadata('Duration: 00:00:02.50, Stream #0:0: Audio: aac'));
  assert.throws(() => parseVideoMetadata('Duration: 00:31:00.00, Stream #0:0: Video: h264, yuv420p, 320x180 '));
  assert.deepEqual(parseVideoMetadata('Duration: 00:00:02.50,\nStream #0:0: Video: h264, yuv420p, 320x180 [SAR 1:1]\nStream #0:1: Audio: aac'), { duration: 2.5, width: 320, height: 180, hasAudio: true });
});

test('video persists, previews after narration, exports actual frames, and can be replaced/muted/removed', { timeout: 180000 }, async () => {
  const id = `test_video_${Date.now()}`;
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'slide-video-'));
  try {
    const project: ProjectData = { id, name: 'Video test', originalFileName: 'test.pptx', createdAt: Date.now(), updatedAt: Date.now(), slideWidth: 320, slideHeight: 180, renderEngine: 'pdf', globalVoice: { ...DEFAULT_VOICE_CONFIG }, videoSettings: { ...DEFAULT_VIDEO_SETTINGS, motionPreset: 'none', transition: 'none', silentSlideDuration: 1, resolution: '720p' }, slides: [{ id: 'slide_001', index: 1, title: 'Slide', imageFile: 'slide.png', imageUpdatedAt: Date.now(), notes: 'Keep my notes', originalNotes: 'Original', useCustomVoice: false, audioStatus: 'idle', textEdits: { title: { text: 'Edited title' } } }] };
    saveProject(project);
    fs.writeFileSync(path.join(getSlidesDir(id), 'slide.png'), new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="red"/></svg>').render().asPng());
    const clip = path.join(temp, 'demo.mp4');
    ff(['-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=30:d=1.5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip]);
    await assert.rejects(() => attachSlideVideo(id, 99, clip, 'demo.mp4'));
    await assert.rejects(() => attachSlideVideo(id, 1, clip, 'demo.txt'));
    const invalid = path.join(temp, 'bad.mp4'); fs.writeFileSync(invalid, 'not video');
    await assert.rejects(() => attachSlideVideo(id, 1, invalid, 'bad.mp4'));
    let saved = await attachSlideVideo(id, 1, clip, 'demo.mp4');
    assert.equal(saved.slides[0].videoClip?.hasAudio, false);
    assert.equal(loadProject(id)!.slides[0].notes, 'Keep my notes');
    assert.equal(loadProject(id)!.slides[0].textEdits?.title.text, 'Edited title');
    const timeline = buildTimelineSegments(saved);
    assert.equal(timeline.segments[0].clipStart, getSlidePresentationDuration(saved.slides[0], saved.videoSettings));
    assert.equal(timeline.totalDuration, 2.5);
    assert.equal(timeline.totalDuration, getTimelineTotalDuration(saved.slides, saved.videoSettings));
    const one = await completed(startSingleSlideExport(saved, 1).id);
    const oneFile = path.join(getExportsDir(id), one.outputFile!);
    assert.ok(pixel(oneFile, 0.5)[0] > 180, 'starts with original red slide');
    assert.ok(pixel(oneFile, 1.5)[2] > 180, 'continues with actual blue demo frames');
    // A real audio stream, followed by mute and full-deck fade export exercises the other branch.
    const voiced = path.join(temp, 'audio-demo.mp4');
    ff(['-i', clip, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.5', '-c:v', 'copy', '-c:a', 'aac', '-shortest', voiced]);
    saved = await attachSlideVideo(id, 1, voiced, 'with-audio.mp4');
    assert.equal(saved.slides[0].videoClip?.hasAudio, true);
    const audible = await completed(startSingleSlideExport(saved, 1).id);
    assert.ok(meanVolume(path.join(getExportsDir(id), audible.outputFile!)) > -40, 'preserves original clip audio');
    saved = updateSlideVideo(id, 1, true);
    assert.equal(loadProject(id)!.slides[0].videoClip?.muted, true);
    saved.slides.push({ ...saved.slides[0], id: 'slide_002', index: 2, videoClip: undefined });
    saved.videoSettings.transition = 'fade'; saved.videoSettings.transitionDuration = 0.3;
    const full = await completed(startFullVideoExport(saved).id);
    const fullFile = path.join(getExportsDir(id), full.outputFile!);
    assert.ok(pixel(fullFile, 1.5)[2] > 180, 'full export includes demo with transitions enabled');
    assert.ok(meanVolume(fullFile) < -80, 'mute applies to actual exported audio');
    saved = updateSlideVideo(id, 1, null);
    assert.equal(saved.slides[0].videoClip, undefined);
    assert.equal(saved.slides[0].notes, 'Keep my notes');
  } finally {
    const dir = getProjectDir(id);
    assert.ok(dir.includes(`${path.sep}projects${path.sep}test_video_`));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
