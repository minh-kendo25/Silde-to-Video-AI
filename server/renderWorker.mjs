import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { parentPort, workerData } from 'worker_threads';
import { Resvg } from '@resvg/resvg-js';

function clamp(v, min, max) {
  return Math.min(max, Math.max(min, v));
}

function easeOutCubic(t) {
  const p = clamp(t, 0, 1);
  return 1 - Math.pow(1 - p, 3);
}

function easeOutBack(t) {
  const p = clamp(t, 0, 1);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
}

function easeInOutCubic(t) {
  const p = clamp(t, 0, 1);
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

function computeFrame(el, localTime, preset) {
  const originX = el.bbox.x + el.bbox.w / 2;
  const originY = el.bbox.y + el.bbox.h / 2;
  if (preset === 'none' || !el.animation) {
    return { opacity: 1, tx: 0, ty: 0, scale: 1, originX, originY };
  }
  const { entrance, delay, duration } = el.animation;
  const safeDur = Math.max(0.05, duration || 0.6);
  const t = Math.max(0, localTime);

  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;
  const moveDist = preset === 'dynamic' ? 68 : preset === 'minimal' ? 24 : 44;

  if (entrance !== 'none') {
    if (t < delay) {
      opacity = 0;
      if (entrance === 'fadeUp') ty = moveDist;
      else if (entrance === 'fadeDown') ty = -moveDist;
      else if (entrance === 'slideLeft') tx = moveDist * 1.4;
      else if (entrance === 'slideRight') tx = -moveDist * 1.4;
      else if (entrance === 'zoomIn') scale = 0.88;
      else if (entrance === 'pop') scale = 0.78;
    } else if (t < delay + safeDur) {
      const raw = (t - delay) / safeDur;
      const e = entrance === 'pop' ? easeOutBack(raw) : easeOutCubic(raw);
      opacity = clamp(easeOutCubic(Math.min(1, raw * 1.35)), 0, 1);
      if (entrance === 'fadeUp') ty = moveDist * (1 - e);
      else if (entrance === 'fadeDown') ty = -moveDist * (1 - e);
      else if (entrance === 'slideLeft') tx = moveDist * 1.4 * (1 - e);
      else if (entrance === 'slideRight') tx = -moveDist * 1.4 * (1 - e);
      else if (entrance === 'zoomIn') scale = 0.88 + 0.12 * e;
      else if (entrance === 'pop') scale = 0.78 + 0.22 * e;
    }
  }

  return {
    opacity: Number(clamp(opacity, 0, 1).toFixed(4)),
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
    scale: Number(scale.toFixed(5)),
    originX: Number(originX.toFixed(1)),
    originY: Number(originY.toFixed(1)),
  };
}

function buildDesignerCursorOverlaySvg(scene, localTime, preset) {
  if (preset !== 'designer' || scene.elements.length === 0) return '';

  const ordered = [...scene.elements].sort(
    (a, b) => (a.animation?.delay ?? 0) - (b.animation?.delay ?? 0)
  );
  const stride = ordered.length > 10 ? ordered.length / 10 : 1;
  const targets = [];
  for (let i = 0; i < Math.min(10, ordered.length); i++) {
    targets.push(ordered[Math.min(ordered.length - 1, Math.floor(i * stride))]);
  }

  const lastTarget = targets[targets.length - 1];
  const exitStart = (lastTarget.animation?.delay ?? 0) + (lastTarget.animation?.duration ?? 0.5) + 0.35;
  const exitDuration = 0.6;
  if (localTime > exitStart + exitDuration) return '';

  const pointOf = (el) => ({
    x: el.bbox.x + Math.min(el.bbox.w * 0.65, Math.max(24, el.bbox.w * 0.5)),
    y: el.bbox.y + Math.min(el.bbox.h * 0.65, Math.max(20, el.bbox.h * 0.5)),
  });

  const startPt = { x: scene.width * 0.12, y: scene.height * 0.88 };
  const exitPt = { x: scene.width * 0.94, y: scene.height * 0.92 };

  let activeIdx = 0;
  for (let i = 0; i < targets.length; i++) {
    if (localTime >= (targets[i].animation?.delay ?? 0) - 0.18) {
      activeIdx = i;
    }
  }

  const cur = targets[activeIdx];
  const curDelay = cur.animation?.delay ?? 0;
  const curDur = Math.max(0.3, cur.animation?.duration ?? 0.52);
  const prevPt = activeIdx === 0 ? startPt : pointOf(targets[activeIdx - 1]);
  const curPt = pointOf(cur);

  let x = curPt.x;
  let y = curPt.y;
  let opacity = 1;
  let clicking = false;
  let clickRipple = 0;
  let boxSvg = '';

  if (localTime >= exitStart) {
    const p = easeInOutCubic((localTime - exitStart) / exitDuration);
    x = curPt.x + (exitPt.x - curPt.x) * p;
    y = curPt.y + (exitPt.y - curPt.y) * p;
    opacity = clamp(1 - p * 1.15, 0, 1);
  } else {
    const travelStart = Math.max(0, curDelay - 0.28);
    const travelEnd = curDelay + 0.06;
    if (localTime < travelEnd) {
      const raw = (localTime - travelStart) / Math.max(0.08, travelEnd - travelStart);
      const p = easeInOutCubic(raw);
      const arc = Math.sin(clamp(raw, 0, 1) * Math.PI) * -28;
      x = prevPt.x + (curPt.x - prevPt.x) * p;
      y = prevPt.y + (curPt.y - prevPt.y) * p + arc;
      opacity = clamp(localTime / 0.15, 0, 1);
    } else {
      const holdProgress = clamp((localTime - curDelay) / curDur, 0, 1);
      const frame = computeFrame(cur, localTime, preset);
      x = curPt.x + frame.tx * 0.65;
      y = curPt.y + frame.ty * 0.65;
      clicking = holdProgress < 0.35;
      clickRipple = holdProgress < 0.55 ? holdProgress / 0.55 : 0;

      const boxFadeOut =
        localTime > curDelay + curDur + 0.15
          ? clamp(1 - (localTime - (curDelay + curDur + 0.15)) / 0.25, 0, 1)
          : 1;
      const boxOpacity = clamp(frame.opacity * boxFadeOut, 0, 1);
      if (boxOpacity > 0.02) {
        const bx = cur.bbox.x + frame.tx;
        const by = cur.bbox.y + frame.ty;
        const bw = cur.bbox.w * frame.scale;
        const bh = cur.bbox.h * frame.scale;
        const label = `${Math.round(cur.bbox.w)} × ${Math.round(cur.bbox.h)}`;
        const handles = [
          [bx, by],
          [bx + bw, by],
          [bx, by + bh],
          [bx + bw, by + bh],
        ]
          .map(
            ([hx, hy]) =>
              `<rect x="${(hx - 6).toFixed(1)}" y="${(hy - 6).toFixed(1)}" width="12" height="12" rx="2" fill="#FFFFFF" stroke="#2563EB" stroke-width="2.5" />`
          )
          .join('');
        boxSvg = `<g opacity="${boxOpacity.toFixed(3)}">
          <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="rgba(37, 99, 235, 0.05)" stroke="#2563EB" stroke-width="3" />
          ${handles}
          <g transform="translate(${(bx + bw / 2).toFixed(1)}, ${(by + bh + 18).toFixed(1)})">
            <rect x="-56" y="-14" width="112" height="28" rx="6" fill="#2563EB" />
            <text x="0" y="5" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="16" font-weight="600" fill="#FFFFFF">${label}</text>
          </g>
        </g>`;
      }
    }
  }

  if (opacity <= 0.01) return '';

  const rippleSvg =
    clickRipple > 0 && clickRipple < 1
      ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(10 + clickRipple * 34).toFixed(1)}" fill="none" stroke="#2563EB" stroke-width="3.5" opacity="${(1 - clickRipple).toFixed(3)}" />`
      : '';

  const cursorSvg = `<g opacity="${opacity.toFixed(3)}" transform="translate(${x.toFixed(1)}, ${y.toFixed(1)}) scale(${clicking ? 0.9 : 1})">
    <path d="M0 0 L0 36 L10 27 L18 42 L25 38 L17 23 L29 22 Z" fill="#1D4ED8" stroke="#FFFFFF" stroke-width="3" stroke-linejoin="round" />
    <g transform="translate(24, 30)">
      <rect x="0" y="0" width="96" height="28" rx="6" fill="#2563EB" />
      <text x="48" y="19" text-anchor="middle" font-family="Segoe UI, Arial, sans-serif" font-size="15" font-weight="700" fill="#FFFFFF">Designer</text>
    </g>
  </g>`;

  return `${boxSvg}\n${rippleSvg}\n${cursorSvg}`;
}

function hydratePowerPointLayerScene(scene, slidesDir) {
  if (scene.renderSource !== 'powerpoint-layers' || !slidesDir) {
    return scene;
  }

  let backgroundSvg = scene.backgroundSvg || '';
  if (scene.backgroundImageFile) {
    const bgPath = path.resolve(slidesDir, scene.backgroundImageFile);
    if (fs.existsSync(bgPath)) {
      const b64 = fs.readFileSync(bgPath).toString('base64');
      backgroundSvg = `<image href="data:image/png;base64,${b64}" x="0" y="0" width="${scene.width}" height="${scene.height}" preserveAspectRatio="xMidYMid meet" />`;
    }
  }

  const elements = scene.elements.map((el) => {
    if (!el.imageFile) return el;
    const elPath = path.resolve(slidesDir, el.imageFile);
    if (!fs.existsSync(elPath)) return el;
    const b64 = fs.readFileSync(elPath).toString('base64');
    const markup = `<image href="data:image/png;base64,${b64}" x="${el.bbox.x}" y="${el.bbox.y}" width="${el.bbox.w}" height="${el.bbox.h}" preserveAspectRatio="xMidYMid meet" />`;
    return { ...el, svgMarkup: markup };
  });

  return {
    ...scene,
    backgroundSvg,
    elements,
  };
}

function composeSvg(scene, localTime, preset) {
  const renderedElements = scene.elements.map((el) => {
    if (!el.svgMarkup) return '';
    const f = computeFrame(el, localTime, preset);
    if (f.opacity <= 0.001) return '';
    const parts = [];
    if (f.tx !== 0 || f.ty !== 0) parts.push(`translate(${f.tx} ${f.ty})`);
    if (Math.abs(f.scale - 1) > 0.0001) {
      parts.push(`translate(${f.originX} ${f.originY}) scale(${f.scale}) translate(${-f.originX} ${-f.originY})`);
    }
    const transformAttr = parts.length > 0 ? ` transform="${parts.join(' ')}"` : '';
    const opacityAttr = f.opacity < 0.999 ? ` opacity="${f.opacity}"` : '';
    return `<g${opacityAttr}${transformAttr}>${el.svgMarkup}</g>`;
  });

  const cursorOverlay = buildDesignerCursorOverlaySvg(scene, localTime, preset);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${scene.width}" height="${scene.height}" viewBox="0 0 ${scene.width} ${scene.height}">
  <defs>${scene.defsSvg || ''}</defs>
  ${scene.backgroundSvg || ''}
  ${renderedElements.join('\n  ')}
  ${cursorOverlay}
</svg>`;
}

async function run() {
  const {
    scene: rawScene,
    slidesDir,
    normWav,
    duration,
    entranceEnd,
    preset,
    resCfg,
    encodePreset,
    outputPath,
    ffmpegBin,
    fontConfig,
  } = workerData;

  const scene = hydratePowerPointLayerScene(rawScene, slidesDir);
  const fps = 15;
  const extraCursorTail = preset === 'designer' ? 1.05 : 0.1;
  const animDuration = Math.min(duration, Math.max(0.2, entranceEnd + extraCursorTail));
  const animFrames = Math.max(2, Math.ceil(animDuration * fps));
  const tailDuration = Math.max(0, duration - animFrames / fps + 0.25);
  const renderWidth = Math.min(resCfg.width, 1280);

  const renderFrame = (t) => {
    const svg = composeSvg(scene, t, preset);
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: renderWidth },
      font: fontConfig,
    });
    const rendered = resvg.render();
    return {
      pixels: Buffer.from(rendered.pixels),
      width: rendered.width,
      height: rendered.height,
    };
  };

  const first = renderFrame(0);
  const tpadFilter =
    tailDuration > 0.02
      ? `,tpad=stop_mode=clone:stop_duration=${tailDuration.toFixed(3)}`
      : '';
  const vf = `scale=${resCfg.width}:${resCfg.height}:force_original_aspect_ratio=decrease,pad=${resCfg.width}:${resCfg.height}:(ow-iw)/2:(oh-ih)/2:black${tpadFilter},setsar=1,fps=30,format=yuv420p`;

  await new Promise((resolve, reject) => {
    const proc = spawn(
      ffmpegBin,
      [
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${first.width}x${first.height}`,
        '-r',
        String(fps),
        '-i',
        'pipe:0',
        '-i',
        normWav,
        '-vf',
        vf,
        '-c:v',
        'libx264',
        '-preset',
        encodePreset,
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
        '-shortest',
        outputPath,
      ],
      { stdio: ['pipe', 'ignore', 'pipe'] }
    );

    let stderrBuf = '';
    let failed = false;

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString('utf8');
      if (stderrBuf.length > 4000) stderrBuf = stderrBuf.slice(-4000);
    });

    proc.on('error', (err) => {
      failed = true;
      reject(new Error(`Không thể chạy FFmpeg: ${err.message}`));
    });

    proc.on('close', (code) => {
      if (failed) return;
      if (code === 0) {
        parentPort?.postMessage({ type: 'progress', ratio: 1 });
        resolve();
      } else {
        reject(new Error(`FFmpeg kết thúc với mã lỗi ${code}: ${stderrBuf.slice(-450)}`));
      }
    });

    const writeFrame = (buf) => {
      if (proc.stdin.destroyed) return Promise.resolve();
      if (proc.stdin.write(buf)) return Promise.resolve();
      return new Promise((res) => proc.stdin.once('drain', res));
    };

    (async () => {
      try {
        for (let f = 0; f < animFrames; f++) {
          if (failed || proc.stdin.destroyed) break;
          const t =
            f === animFrames - 1 ? Math.max(entranceEnd + extraCursorTail + 0.15, f / fps) : f / fps;
          const pixels = f === 0 ? first.pixels : renderFrame(t).pixels;
          await writeFrame(pixels);
          if (f % 3 === 0 || f === animFrames - 1) {
            parentPort?.postMessage({
              type: 'progress',
              ratio: Math.min(0.95, (f + 1) / animFrames),
            });
          }
        }
        if (!proc.stdin.destroyed) {
          proc.stdin.end();
        }
      } catch (err) {
        failed = true;
        try {
          proc.kill('SIGKILL');
        } catch {
          // ignore
        }
        reject(err instanceof Error ? err : new Error('Lỗi kết xuất khung hình hoạt ảnh.'));
      }
    })();
  });

  parentPort?.postMessage({ type: 'done' });
}

run().catch((err) => {
  parentPort?.postMessage({
    type: 'error',
    message: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
