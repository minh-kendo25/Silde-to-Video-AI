// Shared by browser preview and the Node render worker.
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
function computeElementMotionFrame(el, localTime, slideDuration, preset = "smooth", canvas) {
  const originX = el.bbox.x + el.bbox.w / 2;
  const originY = el.bbox.y + el.bbox.h / 2;
  if (preset === "none" || !el.animation) {
    return { opacity: 1, tx: 0, ty: 0, scale: 1, originX, originY };
  }
  const { delay, duration } = el.animation;
  const entrance = el.nativeBuild ? (preset === 'none' ? 'none' : 'fadeIn') : el.animation.entrance;
  const idleMotion = el.nativeBuild ? 'none' : el.animation.idleMotion;
  const safeDur = Math.max(0.05, duration || 0.6);
  const t = Math.max(0, localTime);
  let opacity = 1;
  let tx = 0;
  let ty = 0;
  let scale = 1;
  const moveDist = preset === "dynamic" ? 68 : preset === "minimal" ? 24 : 44;
  if (entrance !== "none") {
    if (t < delay) {
      opacity = 0;
      if (entrance === "fadeUp") ty = moveDist;
      else if (entrance === "fadeDown") ty = -moveDist;
      else if (entrance === "slideLeft") tx = moveDist * 1.4;
      else if (entrance === "slideRight") tx = -moveDist * 1.4;
      else if (entrance === "zoomIn") scale = 0.88;
      else if (entrance === "pop") scale = 0.78;
    } else if (t < delay + safeDur) {
      const raw = (t - delay) / safeDur;
      const e = entrance === "pop" ? easeOutBack(raw) : easeOutCubic(raw);
      opacity = clamp(easeOutCubic(Math.min(1, raw * 1.35)), 0, 1);
      if (entrance === "fadeUp") ty = moveDist * (1 - e);
      else if (entrance === "fadeDown") ty = -moveDist * (1 - e);
      else if (entrance === "slideLeft") tx = moveDist * 1.4 * (1 - e);
      else if (entrance === "slideRight") tx = -moveDist * 1.4 * (1 - e);
      else if (entrance === "zoomIn") scale = 0.88 + 0.12 * e;
      else if (entrance === "pop") scale = 0.78 + 0.22 * e;
    }
  }
  if (idleMotion !== "none" && t >= delay) {
    const idleTime = t - delay;
    const rampIn = clamp(idleTime / 0.8, 0, 1);
    const amp = preset === "dynamic" ? 1.35 : preset === "minimal" ? 0.6 : 1;
    if (idleMotion === "float") {
      ty += Math.sin(idleTime * 1.65) * 7 * amp * rampIn;
      scale *= 1 + Math.sin(idleTime * 0.9) * 8e-3 * amp * rampIn;
    } else if (idleMotion === "pulse") {
      scale *= 1 + Math.sin(idleTime * 2.1) * 0.022 * amp * rampIn;
    } else if (idleMotion === "panSlow") {
      const progress = clamp(t / Math.max(1, slideDuration), 0, 1);
      scale *= 1 + progress * 0.035 * amp;
    }
  }
  scale = Math.min(1, scale);
  if (canvas) {
    const insetX = (1 - scale) * el.bbox.w / 2;
    const insetY = (1 - scale) * el.bbox.h / 2;
    tx = clamp(tx, Math.min(0, -el.bbox.x - insetX), Math.max(0, canvas.width - el.bbox.x - el.bbox.w + insetX));
    ty = clamp(ty, Math.min(0, -el.bbox.y - insetY), Math.max(0, canvas.height - el.bbox.y - el.bbox.h + insetY));
  }
  return {
    opacity: Number(clamp(opacity, 0, 1).toFixed(4)),
    tx: Number(tx.toFixed(2)),
    ty: Number(ty.toFixed(2)),
    scale: Number(scale.toFixed(5)),
    originX: Number(originX.toFixed(1)),
    originY: Number(originY.toFixed(1))
  };
}
function buildSvgElementTransformAttr(frame) {
  const parts = [];
  if (frame.tx !== 0 || frame.ty !== 0) {
    parts.push(`translate(${frame.tx} ${frame.ty})`);
  }
  if (Math.abs(frame.scale - 1) > 1e-4) {
    parts.push(
      `translate(${frame.originX} ${frame.originY}) scale(${frame.scale}) translate(${-frame.originX} ${-frame.originY})`
    );
  }
  return parts.length > 0 ? ` transform="${parts.join(" ")}"` : "";
}
function computeDesignerCursorState(scene, localTime, preset) {
  if (preset !== "designer" || scene.elements.length === 0) {
    return {
      visible: false,
      x: 0,
      y: 0,
      opacity: 0,
      clicking: false,
      clickRipple: 0,
      selectedBox: null
    };
  }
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
  if (localTime > exitStart + exitDuration) {
    return {
      visible: false,
      x: scene.width * 0.92,
      y: scene.height * 0.92,
      opacity: 0,
      clicking: false,
      clickRipple: 0,
      selectedBox: null
    };
  }
  const pointOf = (el) => ({
    x: el.bbox.x + Math.min(el.bbox.w * 0.65, Math.max(24, el.bbox.w * 0.5)),
    y: el.bbox.y + Math.min(el.bbox.h * 0.65, Math.max(20, el.bbox.h * 0.5))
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
  let selectedBox = null;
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
      const frame = computeElementMotionFrame(cur, localTime, Math.max(4, exitStart), preset, scene);
      x = curPt.x + frame.tx * 0.65;
      y = curPt.y + frame.ty * 0.65;
      clicking = holdProgress < 0.35;
      clickRipple = holdProgress < 0.55 ? holdProgress / 0.55 : 0;
      const boxFadeOut = localTime > curDelay + curDur + 0.15 ? clamp(1 - (localTime - (curDelay + curDur + 0.15)) / 0.25, 0, 1) : 1;
      const boxOpacity = clamp(frame.opacity * boxFadeOut, 0, 1);
      if (boxOpacity > 0.02) {
        selectedBox = {
          x: cur.bbox.x + frame.tx + cur.bbox.w * (1 - frame.scale) / 2,
          y: cur.bbox.y + frame.ty + cur.bbox.h * (1 - frame.scale) / 2,
          w: cur.bbox.w * frame.scale,
          h: cur.bbox.h * frame.scale,
          opacity: Number(boxOpacity.toFixed(3)),
          label: `${Math.round(cur.bbox.w)} \xD7 ${Math.round(cur.bbox.h)}`
        };
      }
    }
  }
  return {
    visible: opacity > 0.01,
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    opacity: Number(opacity.toFixed(3)),
    clicking,
    clickRipple: Number(clickRipple.toFixed(3)),
    selectedBox
  };
}
function computeKenBurnsTransform(localTime, slideDuration, slideIndex, preset = "smooth") {
  if (preset === "none") {
    return { scale: 1, txPercent: 0, tyPercent: 0 };
  }
  const progress = clamp(localTime / Math.max(0.5, slideDuration), 0, 1);
  const eased = easeOutCubic(progress);
  const maxZoom = preset === "dynamic" ? 0.08 : preset === "minimal" ? 0.03 : 0.055;
  const dir = slideIndex % 2 === 0 ? 1 : -1;
  const scale = 1 + maxZoom * eased;
  const txPercent = dir * maxZoom * 22 * eased;
  const tyPercent = (slideIndex % 3 === 0 ? -1 : 1) * maxZoom * 12 * eased;
  return { scale, txPercent, tyPercent };
}
export {
  buildSvgElementTransformAttr,
  computeDesignerCursorState,
  computeElementMotionFrame,
  computeKenBurnsTransform
};
