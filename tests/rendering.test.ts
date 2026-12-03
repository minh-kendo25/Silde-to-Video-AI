import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { Resvg } from '@resvg/resvg-js';
import { computeElementMotionFrame } from '../src/utils/motionCore.js';
import { autoChoreographElements } from '../src/utils/slideMotion.ts';
import { getFfmpegBin } from '../server/ffmpegBin.ts';
import { measureNativeSceneDifference } from '../server/sceneQuality.ts';
import { DEFAULT_VIDEO_SETTINGS, getTimelineTotalDuration, type SlideScene, type SlideSceneElement } from '../src/types/project.ts';
import { buildTimelineSegments } from '../src/components/PreviewStage.tsx';

const element: SlideSceneElement = {
  id: 'label', kind: 'text', label: 'Text', bbox: { x: 0, y: 0, w: 70, h: 30 },
  svgMarkup: '<rect width="70" height="30" fill="red"/>',
  animation: { entrance: 'slideRight', delay: 0, duration: 0.6, idleMotion: 'none' },
};

test('entrances stay within the canvas and settle at original coordinates', () => {
  for (const entrance of ['fadeUp', 'fadeDown', 'slideLeft', 'slideRight', 'pop', 'zoomIn'] as const) {
    for (const bbox of [{ x: 0, y: 0, w: 70, h: 30 }, { x: 250, y: 150, w: 70, h: 30 }]) {
      const el = { ...element, bbox, animation: { ...element.animation, entrance } };
      for (let t = 0; t <= 1; t += 0.02) {
        const f = computeElementMotionFrame(el, t, 2, 'dynamic', { width: 320, height: 180 });
        const left = bbox.x + f.tx + bbox.w * (1 - f.scale) / 2;
        const top = bbox.y + f.ty + bbox.h * (1 - f.scale) / 2;
        assert.ok(left >= -0.02 && top >= -0.02);
        assert.ok(left + bbox.w * f.scale <= 320.02 && top + bbox.h * f.scale <= 180.02);
      }
      const final = computeElementMotionFrame(el, 1, 2, 'dynamic', { width: 320, height: 180 });
      assert.deepEqual([final.tx, final.ty, final.scale, final.opacity], [0, 0, 1, 1]);
    }
  }
});

test('native cumulative builds retain their sequence and never move text', () => {
  const builds = [element, { ...element, id: 'second', kind: 'title' as const }].map(el => ({ ...el, nativeBuild: true }));
  const animated = autoChoreographElements(builds, 4, 'designer');
  assert.ok(animated[0].animation.delay < animated[1].animation.delay);
  const frame = computeElementMotionFrame({ ...animated[1], animation: { ...animated[1].animation, entrance: 'pop' } }, 0.3, 4, 'designer');
  assert.deepEqual([frame.tx, frame.ty, frame.scale], [0, 0, 1]);
});

test('preview timeline uses the same transition overlap as export duration', () => {
  const slides = [1, 2, 3].map(index => ({ index, notes: '', audioDuration: index, audioFile: 'voice.wav' }));
  const project = { slides, videoSettings: { ...DEFAULT_VIDEO_SETTINGS, transitionDuration: 1.5 } } as any;
  assert.ok(Math.abs(buildTimelineSegments(project).totalDuration - getTimelineTotalDuration(project.slides, project.videoSettings)) < 1e-9);
});

test('native composition accepts exact layers and rejects shifted text', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2v-scene-'));
  try {
    const write = (name: string, content: string) => fs.writeFileSync(path.join(dir, name), new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180">${content}</svg>`).render().asPng());
    write('bg.png', '<rect width="320" height="180" fill="white"/>');
    write('layer.png', element.svgMarkup);
    write('original.png', '<rect width="320" height="180" fill="white"/>' + element.svgMarkup);
    const scene: SlideScene = { width: 320, height: 180, defsSvg: '', backgroundSvg: '', backgroundImageFile: 'bg.png', elements: [{ ...element, imageFile: 'layer.png', imageBounds: { x: 0, y: 0, w: 320, h: 180 } }] };
    assert.equal(measureNativeSceneDifference(scene, dir, 'original.png').accepted, true);
    scene.elements[0].imageBounds!.x = 15;
    assert.equal(measureNativeSceneDifference(scene, dir, 'original.png').accepted, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('MP4 worker keeps idle animation running at 30 fps after entrances end', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2v-worker-'));
  const bin = getFfmpegBin();
  try {
    const wav = path.join(dir, 'silence.wav');
    const output = path.join(dir, 'test.mp4');
    execFileSync(bin, ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', wav], { stdio: 'ignore' });
    await new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL('../server/renderWorker.mjs', import.meta.url), { workerData: {
        scene: { width: 320, height: 180, defsSvg: '', backgroundSvg: '<rect width="320" height="180" fill="white"/>', elements: [{ ...element, bbox: { x: 100, y: 70, w: 70, h: 30 }, svgMarkup: '<rect x="100" y="70" width="70" height="30" fill="red"/>', animation: { entrance: 'fadeIn', delay: 0, duration: 0.2, idleMotion: 'float' } }] },
        normWav: wav, duration: 2, entranceEnd: 0.2, preset: 'smooth',
        resCfg: { width: 320, height: 180, crf: '18' }, encodePreset: 'ultrafast', outputPath: output, ffmpegBin: bin,
        // This fixture contains shapes only. Production passes an explicit font config too.
        fontConfig: { loadSystemFonts: false },
      } });
      const timeout = setTimeout(() => { worker.terminate(); reject(new Error('Render worker timed out')); }, 45000);
      worker.on('message', msg => { if (msg.type === 'done') { clearTimeout(timeout); resolve(); } else if (msg.type === 'error') { clearTimeout(timeout); reject(new Error(msg.message)); } });
      worker.on('error', error => { clearTimeout(timeout); reject(error); });
    });
    const checksums = execFileSync(bin, ['-v', 'error', '-i', output, '-map', '0:v', '-f', 'framemd5', '-'], { encoding: 'utf8' });
    assert.match(checksums, /#tb 0: 1\/30/);
    const frames = checksums.split('\n').filter(line => /^0,/.test(line));
    assert.ok(frames.length >= 59 && frames.length <= 61, `${frames.length} frames`);
    assert.ok(new Set(frames.slice(35).map(line => line.split(',').at(-1)!.trim())).size > 5, 'Late motion was frozen');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
