import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { Resvg } from '@resvg/resvg-js';
import { DEFAULT_VIDEO_SETTINGS, DEFAULT_VOICE_CONFIG, getSlidePresentationDuration, getSlideEffectiveDuration, getTimelineTotalDuration, type SlideItem, type ProjectData } from '../src/types/project.ts';
import { buildTimelineSegments } from '../src/components/PreviewStage.tsx';
import { saveProject, loadProject, getProjectDir, getSlidesDir, getAudioDir, getMediaDir, getExportsDir } from '../server/storage.ts';
import { getFfmpegBin } from '../server/ffmpegBin.ts';
import { getExportJob, startSingleSlideExport } from '../server/videoService.ts';
const settings = { ...DEFAULT_VIDEO_SETTINGS, preDelay: 0.4, postDelay: 0.6 };
const slide = { index: 1, audioFile: 'voice.wav', audioDuration: 5 } as SlideItem;

test('slides without a custom duration preserve automatic narration timing', () => {
  assert.equal(getSlidePresentationDuration(slide, settings), 6);
  assert.equal(getSlidePresentationDuration({ ...slide, audioFile: undefined }, settings), settings.silentSlideDuration);
});
test('custom visual timing moves the demo but leaves independent narration intact', () => {
  const timed = { ...slide, durationOverride: 2, videoClip: { duration: 3 } } as SlideItem;
  const project = { slides: [timed, { ...slide, index: 2, durationOverride: 0.5 }], videoSettings: settings } as ProjectData;
  const timeline = buildTimelineSegments(project);
  assert.equal(timeline.segments[0].clipStart, 2);
  assert.equal(timeline.segments[0].audioEnd, 5.4);
  assert.equal(getSlideEffectiveDuration(timed, settings), 5);
  assert.equal(timeline.totalDuration, getTimelineTotalDuration(project.slides, settings));
  const delayed = buildTimelineSegments({ ...project, videoSettings: { ...settings, preDelay: 4 } });
  assert.ok(delayed.segments[0].audioEnd >= delayed.segments[0].audioStart);
});
test('invalid persisted durations do not create zero or unbounded timeline segments', () => {
  for (const durationOverride of [0, -1, 601, Infinity, NaN]) assert.equal(getSlidePresentationDuration({ ...slide, durationOverride }, settings), 6);
});
test('MP4 keeps independent narration past a short slide and only trims it when audio is edited', { timeout: 90000 }, async () => {
  const id = `test_timing_${Date.now()}`;
  const bin = getFfmpegBin();
  const ff = (args: string[]) => execFileSync(bin, ['-hide_banner', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  try {
    const project: ProjectData = { id, name: 'Timing export', originalFileName: 'test.pptx', createdAt: Date.now(), updatedAt: Date.now(), slideWidth: 320, slideHeight: 180, renderEngine: 'pdf', globalVoice: DEFAULT_VOICE_CONFIG, videoSettings: { ...settings, motionPreset: 'none', transition: 'none', resolution: '720p' }, slides: [{ ...slide, id: 'slide_001', imageFile: 'slide.png', title: 'Short slide', imageUpdatedAt: Date.now(), notes: 'Narration remains intact on disk', originalNotes: '', useCustomVoice: false, audioStatus: 'ready', durationOverride: 2, videoClip: { fileName: 'demo.mp4', originalName: 'demo.mp4', duration: 1.5, width: 320, height: 180, hasAudio: false, muted: false } }] };
    saveProject(project);
    fs.writeFileSync(path.join(getSlidesDir(id), 'slide.png'), new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="red"/></svg>').render().asPng());
    ff(['-f','lavfi','-i','sine=frequency=440:sample_rate=48000:duration=5','-c:a','pcm_s16le',path.join(getAudioDir(id),'voice.wav')]);
    ff(['-f','lavfi','-i','color=c=blue:s=320x180:r=30:d=1.5','-c:v','libx264','-pix_fmt','yuv420p',path.join(getMediaDir(id),'demo.mp4')]);
    const job = startSingleSlideExport(project, 1);
    const deadline = Date.now()+60000;
    while (getExportJob(job.id)!.status !== 'completed') {
      const status = getExportJob(job.id)!;
      assert.notEqual(status.status, 'error', status.error); assert.ok(Date.now()<deadline);
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const output = path.join(getExportsDir(id), getExportJob(job.id)!.outputFile!);
    const frame = ff(['-ss','2.4','-i',output,'-frames:v','1','-vf','scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-']);
    assert.ok(frame[2]>180, 'demo starts at the new two-second boundary');
    const probe = spawnSync(bin,['-hide_banner','-i',output,'-f','null','-'],{encoding:'utf8',windowsHide:true});
    assert.equal(probe.status,0);
    const duration = /Duration: 00:00:([\d.]+)/.exec(probe.stderr);
    assert.ok(duration); assert.ok(Math.abs(Number(duration[1])-5.4)<0.1);
    const sound = spawnSync(bin,['-hide_banner','-ss','2.2','-t','0.8','-i',output,'-vn','-af','volumedetect','-f','null','-'],{encoding:'utf8',windowsHide:true});
    const volume = /mean_volume: ([\w.+-]+) dB/.exec(sound.stderr);
    assert.ok(volume); assert.ok(Number(volume[1])>-40,'voice continues after the visual slide ends');
    project.slides[0].audioEdit = { timelineStart: 0.4, trimStart: 1, trimEnd: 2 };
    const trimmedJob = startSingleSlideExport(project, 1);
    while (getExportJob(trimmedJob.id)!.status !== 'completed') { const status=getExportJob(trimmedJob.id)!;assert.notEqual(status.status,'error',status.error);assert.ok(Date.now()<deadline);await new Promise(resolve=>setTimeout(resolve,100)); }
    const trimmedSound=spawnSync(bin,['-hide_banner','-ss','2.2','-t','0.8','-i',output,'-vn','-af','volumedetect','-f','null','-'],{encoding:'utf8',windowsHide:true});
    const trimmedVolume=/mean_volume: ([\w.+-]+) dB/.exec(trimmedSound.stderr);assert.ok(trimmedVolume);assert.ok(trimmedVolume[1]==='-inf'||Number(trimmedVolume[1])<-80,'only the explicitly trimmed source segment plays');
    assert.equal(loadProject(id)!.slides[0].audioDuration,5);
  } finally {
    const dir=getProjectDir(id);assert.ok(dir.includes(`${path.sep}projects${path.sep}test_timing_`));fs.rmSync(dir,{recursive:true,force:true});
  }
});
