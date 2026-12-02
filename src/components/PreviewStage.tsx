import { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileUp,
  ImagePlus,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  MOTION_PRESET_OPTIONS,
  formatTimecode,
  getSlideEffectiveDuration,
  type MotionPreset,
  type ProjectData,
  type SlideItem,
  type SlideScene,
} from '../types/project';
import {
  getSlideAssetUrl,
  getSlideAudioUrl,
  getSlideImageUrl,
  getSlideSceneApi,
} from '../services/api';
import {
  buildSvgElementTransformAttr,
  computeDesignerCursorState,
  computeElementMotionFrame,
  computeKenBurnsTransform,
} from '../utils/slideMotion';

export interface TimelineSegment {
  slide: SlideItem;
  startTime: number;
  endTime: number;
  duration: number;
  audioStart: number;
  audioEnd: number;
}

export function buildTimelineSegments(project: ProjectData): {
  segments: TimelineSegment[];
  totalDuration: number;
} {
  const settings = project.videoSettings;
  const overlapSetting =
    settings.transition === 'none' ? 0 : Math.max(0, settings.transitionDuration);

  const segments: TimelineSegment[] = [];
  let cursor = 0;

  for (let i = 0; i < project.slides.length; i++) {
    const slide = project.slides[i];
    const duration = getSlideEffectiveDuration(slide, settings);
    if (i > 0 && overlapSetting > 0) {
      const prevDur = segments[i - 1].duration;
      const overlap = Math.min(overlapSetting, prevDur * 0.35, duration * 0.35);
      cursor = Math.max(0, cursor - overlap);
    }
    const startTime = cursor;
    const endTime = startTime + duration;
    const hasAudio = Boolean(slide.audioFile && slide.audioDuration && slide.audioDuration > 0);
    const audioStart = hasAudio ? startTime + settings.preDelay : startTime;
    const audioEnd = hasAudio
      ? Math.min(endTime, audioStart + (slide.audioDuration || 0))
      : startTime;

    segments.push({
      slide,
      startTime,
      endTime,
      duration,
      audioStart,
      audioEnd,
    });
    cursor = endTime;
  }

  const totalDuration = segments.length > 0 ? segments[segments.length - 1].endTime : 0;
  return { segments, totalDuration };
}

interface PreviewStageProps {
  project: ProjectData;
  selectedIndex: number;
  previewMode: 'slide' | 'video';
  isPlaying: boolean;
  currentTime: number;
  onChangeMode: (mode: 'slide' | 'video') => void;
  onSelectSlide: (index: number) => void;
  onPlayPause: (playing: boolean) => void;
  onSeekTime: (time: number) => void;
  onImportPdf: (file: File) => Promise<void>;
  onReplaceSlideImage: (slideIndex: number, file: File) => Promise<void>;
}

export function PreviewStage({
  project,
  selectedIndex,
  previewMode,
  isPlaying,
  currentTime,
  onChangeMode,
  onSelectSlide,
  onPlayPause,
  onSeekTime,
  onImportPdf,
  onReplaceSlideImage,
}: PreviewStageProps) {
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadedAudioKeyRef = useRef<string | null>(null);
  const playPendingRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  const playAnchorWallRef = useRef<number>(0);
  const playAnchorTimeRef = useRef<number>(0);

  const [isMuted, setIsMuted] = useState(false);
  const [isUploadingAsset, setIsUploadingAsset] = useState(false);
  const [assetMessage, setAssetMessage] = useState<string | null>(null);
  const [sceneCache, setSceneCache] = useState<Record<string, SlideScene | null>>({});

  const motionPreset: MotionPreset = project.videoSettings.motionPreset || 'smooth';

  const { segments, totalDuration } = useMemo(() => buildTimelineSegments(project), [project]);

  // Find active segment for current playback time
  const activeSegment = useMemo(() => {
    if (segments.length === 0) return null;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (currentTime >= segments[i].startTime - 0.01) {
        return segments[i];
      }
    }
    return segments[0];
  }, [segments, currentTime]);

  const displayedSlide =
    previewMode === 'video'
      ? activeSegment?.slide || project.slides[0]
      : project.slides.find((s) => s.index === selectedIndex) || project.slides[0];

  const activeSceneKey = displayedSlide
    ? `${project.id}:${displayedSlide.index}:${project.updatedAt}:${motionPreset}`
    : null;
  const activeScene = activeSceneKey ? sceneCache[activeSceneKey] ?? null : null;

  // Load & cache scene for PowerPoint transparent layers or OOXML SVG slides
  useEffect(() => {
    if (
      (project.renderEngine !== 'ooxml' && project.renderEngine !== 'powerpoint') ||
      !displayedSlide ||
      !activeSceneKey ||
      motionPreset === 'none'
    ) {
      return;
    }
    if (Object.prototype.hasOwnProperty.call(sceneCache, activeSceneKey)) return;

    let cancelled = false;
    void getSlideSceneApi(project.id, displayedSlide.index).then((scene) => {
      if (cancelled) return;
      setSceneCache((prev) => ({ ...prev, [activeSceneKey]: scene }));
    });

    const nextSlide = project.slides.find((s) => s.index === displayedSlide.index + 1);
    if (nextSlide) {
      const nextKey = `${project.id}:${nextSlide.index}:${project.updatedAt}:${motionPreset}`;
      if (!Object.prototype.hasOwnProperty.call(sceneCache, nextKey)) {
        void getSlideSceneApi(project.id, nextSlide.index).then((scene) => {
          if (cancelled) return;
          setSceneCache((prev) => ({ ...prev, [nextKey]: scene }));
        });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [displayedSlide, activeSceneKey, motionPreset, project.id, project.updatedAt, project.slides, sceneCache]);

  const localSlideTime = useMemo(() => {
    if (previewMode !== 'video' || !activeSegment) return 0;
    return Math.max(0, currentTime - activeSegment.startTime);
  }, [previewMode, activeSegment, currentTime]);

  const activeSlideDuration = activeSegment?.duration || project.videoSettings.silentSlideDuration || 4;

  const isPowerPointLayerScene = Boolean(
    previewMode === 'video' &&
      motionPreset !== 'none' &&
      activeScene &&
      activeScene.renderSource === 'powerpoint-layers' &&
      activeScene.backgroundImageFile &&
      activeScene.elements.length > 0
  );

  const animatedSvgMarkup = useMemo(() => {
    if (
      previewMode !== 'video' ||
      motionPreset === 'none' ||
      !activeScene ||
      activeScene.renderSource === 'powerpoint-layers' ||
      activeScene.elements.length === 0
    ) {
      return null;
    }
    const groups = activeScene.elements.map((el) => {
      const frame = computeElementMotionFrame(
        el,
        localSlideTime,
        activeSlideDuration,
        motionPreset
      );
      if (frame.opacity <= 0.001) return '';
      const transformAttr = buildSvgElementTransformAttr(frame);
      const opacityAttr = frame.opacity < 0.999 ? ` opacity="${frame.opacity}"` : '';
      return `<g${opacityAttr}${transformAttr}>${el.svgMarkup}</g>`;
    });
    return `<defs>${activeScene.defsSvg}</defs>${activeScene.backgroundSvg}${groups.join('')}`;
  }, [previewMode, motionPreset, activeScene, localSlideTime, activeSlideDuration]);

  const designerCursor = useMemo(() => {
    if (
      previewMode !== 'video' ||
      motionPreset !== 'designer' ||
      !activeScene ||
      activeScene.elements.length === 0
    ) {
      return null;
    }
    return computeDesignerCursorState(activeScene, localSlideTime, motionPreset);
  }, [previewMode, motionPreset, activeScene, localSlideTime]);

  const kenBurnsStyle = useMemo(() => {
    if (
      previewMode !== 'video' ||
      motionPreset === 'none' ||
      !displayedSlide ||
      animatedSvgMarkup ||
      isPowerPointLayerScene
    ) {
      return undefined;
    }
    const kb = computeKenBurnsTransform(
      localSlideTime,
      activeSlideDuration,
      displayedSlide.index,
      motionPreset
    );
    return {
      transform: `scale(${kb.scale.toFixed(4)}) translate(${kb.txPercent.toFixed(2)}%, ${kb.tyPercent.toFixed(2)}%)`,
      transformOrigin: 'center center',
      willChange: 'transform',
    } as React.CSSProperties;
  }, [previewMode, motionPreset, displayedSlide, animatedSvgMarkup, localSlideTime, activeSlideDuration]);

  const motionPresetLabel =
    MOTION_PRESET_OPTIONS.find((m) => m.id === motionPreset)?.label || 'Mượt mà';

  // Keep selected slide synced while playing video preview
  useEffect(() => {
    if (previewMode === 'video' && activeSegment && activeSegment.slide.index !== selectedIndex) {
      onSelectSlide(activeSegment.slide.index);
    }
  }, [previewMode, activeSegment, selectedIndex, onSelectSlide]);

  // Synchronized master playback clock
  useEffect(() => {
    if (!isPlaying || previewMode !== 'video') {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioRef.current) {
        audioRef.current.pause();
      }
      return;
    }

    playAnchorWallRef.current = performance.now();
    playAnchorTimeRef.current = currentTime >= totalDuration - 0.05 ? 0 : currentTime;
    if (currentTime >= totalDuration - 0.05) {
      onSeekTime(0);
    }

    const tick = (now: number) => {
      const elapsed = (now - playAnchorWallRef.current) / 1000;
      const nextTime = playAnchorTimeRef.current + elapsed;

      if (nextTime >= totalDuration) {
        onSeekTime(totalDuration);
        onPlayPause(false);
        if (audioRef.current) audioRef.current.pause();
        return;
      }

      onSeekTime(nextTime);
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
    // Intentionally re-anchor only when play state or mode changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, previewMode, totalDuration]);

  // Re-anchor clock if user scrubs playhead while playing
  const prevTimeRef = useRef(currentTime);
  useEffect(() => {
    const jump = Math.abs(currentTime - prevTimeRef.current);
    prevTimeRef.current = currentTime;
    if (isPlaying && previewMode === 'video' && jump > 0.25) {
      playAnchorWallRef.current = performance.now();
      playAnchorTimeRef.current = currentTime;
      loadedAudioKeyRef.current = null;
    }
  }, [currentTime, isPlaying, previewMode]);

  // Synchronize slide WAV audio playback during video preview cleanly without AbortError loops
  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return;
    audioEl.muted = isMuted;

    if (!isPlaying || previewMode !== 'video' || !activeSegment) {
      if (!audioEl.paused) audioEl.pause();
      playPendingRef.current = false;
      return;
    }

    const slide = activeSegment.slide;
    const url = getSlideAudioUrl(project.id, slide);
    const inAudioWindow =
      Boolean(url) &&
      currentTime >= activeSegment.audioStart - 0.04 &&
      currentTime < activeSegment.audioEnd - 0.03;

    if (!inAudioWindow || !url) {
      if (!audioEl.paused) audioEl.pause();
      playPendingRef.current = false;
      return;
    }

    const desiredOffset = Math.max(0, currentTime - activeSegment.audioStart);
    const audioKey = `${slide.index}:${url}`;

    if (loadedAudioKeyRef.current !== audioKey) {
      loadedAudioKeyRef.current = audioKey;
      playPendingRef.current = true;
      audioEl.src = url;
      const startPlayback = () => {
        if (loadedAudioKeyRef.current !== audioKey) return;
        try {
          if (Number.isFinite(audioEl.duration) && desiredOffset < audioEl.duration) {
            audioEl.currentTime = desiredOffset;
          }
        } catch {
          // ignore seek before ready
        }
        void audioEl
          .play()
          .catch(() => {})
          .finally(() => {
            playPendingRef.current = false;
          });
      };

      if (audioEl.readyState >= 1) {
        startPlayback();
      } else {
        audioEl.addEventListener('loadedmetadata', startPlayback, { once: true });
        audioEl.load();
      }
      return;
    }

    if (audioEl.readyState >= 2) {
      const drift = Math.abs(audioEl.currentTime - desiredOffset);
      if (drift > 0.45 && Number.isFinite(audioEl.duration) && desiredOffset < audioEl.duration) {
        audioEl.currentTime = desiredOffset;
      }
      if (audioEl.paused && !playPendingRef.current) {
        playPendingRef.current = true;
        void audioEl
          .play()
          .catch(() => {})
          .finally(() => {
            playPendingRef.current = false;
          });
      }
    }
  }, [activeSegment, currentTime, isPlaying, previewMode, isMuted, project.id]);

  // Pause audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  const transitionAnimClass = useMemo(() => {
    if (previewMode !== 'video') return '';
    const t = project.videoSettings.transition;
    if (t === 'fade') return 'animate-s2v-fade';
    if (t === 'slide') return 'animate-s2v-slide';
    if (t === 'dissolve') return 'animate-s2v-dissolve';
    return '';
  }, [previewMode, project.videoSettings.transition]);

  async function handlePdfUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsUploadingAsset(true);
    setAssetMessage('Đang đồng bộ ảnh slide từ PDF...');
    try {
      await onImportPdf(file);
    } finally {
      setIsUploadingAsset(false);
      setAssetMessage(null);
    }
  }

  async function handleSlideImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !displayedSlide) return;
    setIsUploadingAsset(true);
    setAssetMessage(`Đang cập nhật ảnh Slide ${displayedSlide.index}...`);
    try {
      await onReplaceSlideImage(displayedSlide.index, file);
    } finally {
      setIsUploadingAsset(false);
      setAssetMessage(null);
    }
  }

  function jumpToSlideOffset(delta: number) {
    const idx = project.slides.findIndex((s) => s.index === (displayedSlide?.index || 1));
    const nextIdx = Math.min(project.slides.length - 1, Math.max(0, idx + delta));
    const targetSlide = project.slides[nextIdx];
    if (!targetSlide) return;
    onSelectSlide(targetSlide.index);
    const seg = segments.find((s) => s.slide.index === targetSlide.index);
    if (seg) {
      onSeekTime(seg.startTime);
    }
  }

  return (
    <main className="flex-1 min-w-0 flex flex-col bg-slate-100/70 dark:bg-[#0B0F17] min-h-0">
      <audio ref={audioRef} preload="auto" />

      {/* Hidden upload inputs for PDF sync and single slide image replace */}
      <input
        ref={pdfInputRef}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        onChange={handlePdfUpload}
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleSlideImageUpload}
      />

      {/* Stage Sub-header */}
      <div className="h-11 px-4 border-b border-slate-200 dark:border-[#243044] bg-white/80 dark:bg-[#101622] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {/* Mode segmented control */}
          <div className="inline-flex p-0.5 rounded-md bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-[#243044] text-xs">
            <button
              type="button"
              onClick={() => {
                onPlayPause(false);
                onChangeMode('slide');
              }}
              className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                previewMode === 'slide'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Xem Slide
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('video')}
              className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                previewMode === 'video'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Xem trước Video
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular truncate hidden sm:flex items-center gap-1.5">
            <span>
              Slide {String(displayedSlide?.index || 1).padStart(2, '0')}/
              {String(project.slides.length).padStart(2, '0')}
            </span>
            <span>·</span>
            <span>
              {project.slideWidth}×{project.slideHeight}
            </span>
            <span>·</span>
            <span>
              {project.renderEngine === 'powerpoint'
                ? 'PowerPoint HD'
                : project.renderEngine === 'libreoffice'
                  ? 'LibreOffice'
                  : project.renderEngine === 'pdf'
                    ? 'PDF HD'
                    : 'OOXML'}
            </span>
          </div>
        </div>

        {/* Visual override actions (PDF / Single Slide Image) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isUploadingAsset && (
            <span className="inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 mr-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{assetMessage}</span>
            </span>
          )}
          <button
            type="button"
            disabled={isUploadingAsset}
            onClick={() => pdfInputRef.current?.click()}
            title="Nếu slide có đồ họa phức tạp, bạn có thể xuất PDF từ PowerPoint rồi nhập tại đây để đồng bộ 100% ảnh gốc"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#161E2E] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-[#344663] transition-colors whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5" />
            <span>Nhập PDF ảnh slide</span>
          </button>
          <button
            type="button"
            disabled={isUploadingAsset || !displayedSlide}
            onClick={() => imgInputRef.current?.click()}
            title="Thay thế hình ảnh riêng cho slide đang hiển thị"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium border border-slate-200 dark:border-[#243044] bg-white dark:bg-[#161E2E] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-[#344663] transition-colors whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            <span>Đổi ảnh slide</span>
          </button>
        </div>
      </div>

      {/* Center Canvas Viewport */}
      <div className="flex-1 min-h-0 flex items-center justify-center p-5 overflow-hidden">
        {displayedSlide ? (
          <div
            className="relative max-w-full max-h-full rounded-lg overflow-hidden border border-slate-300 dark:border-[#243044] bg-black shadow-2xl flex items-center justify-center"
            style={{
              aspectRatio: `${project.slideWidth} / ${project.slideHeight}`,
              width: '100%',
              maxWidth: '960px',
            }}
          >
            {isPowerPointLayerScene && activeScene && activeScene.backgroundImageFile ? (
              <svg
                key={`ppt-layers-${displayedSlide.id}-${previewMode}`}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${activeScene.width} ${activeScene.height}`}
                preserveAspectRatio="xMidYMid meet"
                className={`w-full h-full select-none ${transitionAnimClass}`}
              >
                <image
                  href={getSlideAssetUrl(
                    project.id,
                    activeScene.backgroundImageFile,
                    displayedSlide.imageUpdatedAt
                  )}
                  x="0"
                  y="0"
                  width={activeScene.width}
                  height={activeScene.height}
                  preserveAspectRatio="none"
                />
                {activeScene.elements.map((el) => {
                  if (!el.imageFile) return null;
                  const frame = computeElementMotionFrame(
                    el,
                    localSlideTime,
                    activeSlideDuration,
                    motionPreset
                  );
                  if (frame.opacity <= 0.001) return null;
                  const parts: string[] = [];
                  if (frame.tx !== 0 || frame.ty !== 0) {
                    parts.push(`translate(${frame.tx} ${frame.ty})`);
                  }
                  if (Math.abs(frame.scale - 1) > 0.0001) {
                    parts.push(
                      `translate(${frame.originX} ${frame.originY}) scale(${frame.scale}) translate(${-frame.originX} ${-frame.originY})`
                    );
                  }
                  return (
                    <g
                      key={el.id}
                      opacity={frame.opacity}
                      transform={parts.length > 0 ? parts.join(' ') : undefined}
                    >
                      <image
                        href={getSlideAssetUrl(
                          project.id,
                          el.imageFile,
                          displayedSlide.imageUpdatedAt
                        )}
                        x={el.bbox.x}
                        y={el.bbox.y}
                        width={el.bbox.w}
                        height={el.bbox.h}
                        preserveAspectRatio="xMidYMid meet"
                      />
                    </g>
                  );
                })}
              </svg>
            ) : animatedSvgMarkup && activeScene ? (
              <svg
                key={`svg-${displayedSlide.id}-${previewMode}`}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${activeScene.width} ${activeScene.height}`}
                className={`w-full h-full select-none ${transitionAnimClass}`}
                dangerouslySetInnerHTML={{ __html: animatedSvgMarkup }}
              />
            ) : (
              <img
                key={`${displayedSlide.id}-${displayedSlide.imageUpdatedAt}-${previewMode}`}
                src={getSlideImageUrl(project.id, displayedSlide)}
                alt={`Slide ${displayedSlide.index}`}
                referrerPolicy="no-referrer"
                style={kenBurnsStyle}
                className={`w-full h-full object-contain select-none ${transitionAnimClass}`}
              />
            )}

            {/* Figma / UI Designer Cursor & Selection Box Overlay */}
            {designerCursor && designerCursor.visible && activeScene && (
              <svg
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${activeScene.width} ${activeScene.height}`}
                className="absolute inset-0 w-full h-full pointer-events-none select-none z-10"
              >
                {designerCursor.selectedBox && (
                  <g opacity={designerCursor.selectedBox.opacity}>
                    <rect
                      x={designerCursor.selectedBox.x}
                      y={designerCursor.selectedBox.y}
                      width={designerCursor.selectedBox.w}
                      height={designerCursor.selectedBox.h}
                      fill="rgba(37, 99, 235, 0.05)"
                      stroke="#2563EB"
                      strokeWidth="3"
                    />
                    {/* 4 Figma corner resize handles */}
                    {[
                      [designerCursor.selectedBox.x, designerCursor.selectedBox.y],
                      [
                        designerCursor.selectedBox.x + designerCursor.selectedBox.w,
                        designerCursor.selectedBox.y,
                      ],
                      [
                        designerCursor.selectedBox.x,
                        designerCursor.selectedBox.y + designerCursor.selectedBox.h,
                      ],
                      [
                        designerCursor.selectedBox.x + designerCursor.selectedBox.w,
                        designerCursor.selectedBox.y + designerCursor.selectedBox.h,
                      ],
                    ].map(([hx, hy], idx) => (
                      <rect
                        key={idx}
                        x={hx - 6}
                        y={hy - 6}
                        width="12"
                        height="12"
                        rx="2"
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth="2.5"
                      />
                    ))}
                    {/* Dimension badge pill */}
                    <g
                      transform={`translate(${
                        designerCursor.selectedBox.x + designerCursor.selectedBox.w / 2
                      }, ${designerCursor.selectedBox.y + designerCursor.selectedBox.h + 18})`}
                    >
                      <rect x="-56" y="-14" width="112" height="28" rx="6" fill="#2563EB" />
                      <text
                        x="0"
                        y="5"
                        textAnchor="middle"
                        fontFamily="Segoe UI, Arial, sans-serif"
                        fontSize="16"
                        fontWeight="600"
                        fill="#FFFFFF"
                      >
                        {designerCursor.selectedBox.label}
                      </text>
                    </g>
                  </g>
                )}

                {/* Click ripple */}
                {designerCursor.clickRipple > 0 && designerCursor.clickRipple < 1 && (
                  <circle
                    cx={designerCursor.x}
                    cy={designerCursor.y}
                    r={10 + designerCursor.clickRipple * 34}
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="3.5"
                    opacity={1 - designerCursor.clickRipple}
                  />
                )}

                {/* Figma-style Designer Pointer Cursor + Name Tag */}
                <g
                  opacity={designerCursor.opacity}
                  transform={`translate(${designerCursor.x}, ${designerCursor.y}) scale(${
                    designerCursor.clicking ? 0.9 : 1
                  })`}
                >
                  <path
                    d="M0 0 L0 36 L10 27 L18 42 L25 38 L17 23 L29 22 Z"
                    fill="#1D4ED8"
                    stroke="#FFFFFF"
                    strokeWidth="3"
                    strokeLinejoin="round"
                  />
                  <g transform="translate(24, 30)">
                    <rect x="0" y="0" width="96" height="28" rx="6" fill="#2563EB" />
                    <text
                      x="48"
                      y="19"
                      textAnchor="middle"
                      fontFamily="Segoe UI, Arial, sans-serif"
                      fontSize="15"
                      fontWeight="700"
                      fill="#FFFFFF"
                    >
                      Designer
                    </text>
                  </g>
                </g>
              </svg>
            )}

            {/* Active Motion Badge in Video Preview */}
            {previewMode === 'video' && motionPreset !== 'none' && (
              <div className="absolute top-3 left-3 pointer-events-none">
                <div className="px-2.5 py-1 rounded-md bg-black/65 border border-white/15 text-[11px] text-slate-100 backdrop-blur-xs flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{motionPresetLabel}</span>
                  {activeScene && activeScene.elements.length > 0 && (
                    <span className="text-slate-300 font-mono-tabular">
                      · {activeScene.elements.length} thực thể
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Notice when previewing a slide that doesn't have AI audio generated yet */}
            {previewMode === 'video' && !displayedSlide.audioFile && (
              <div className="absolute top-3 left-3 right-3 flex items-center justify-center pointer-events-none">
                <div className="px-3 py-1.5 rounded-md bg-black/75 border border-white/15 text-xs text-amber-200 backdrop-blur-xs">
                  Slide {displayedSlide.index} chưa tạo giọng đọc AI — hãy nhấn &quot;Tạo Audio&quot; hoặc &quot;Tạo tất cả Audio&quot; trên thanh công cụ để nghe tiếng.
                </div>
              </div>
            )}

            {/* Subtle caption bar during Video Preview if playing */}
            {previewMode === 'video' && displayedSlide.notes.trim() && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-5 pt-8 pb-3 pointer-events-none">
                <p className="text-xs sm:text-sm text-white/95 line-clamp-2 leading-relaxed">
                  {displayedSlide.notes}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="text-sm text-slate-500">Không có slide để hiển thị.</div>
        )}
      </div>

      {/* Transport Controls Footer */}
      <div className="h-12 px-4 border-t border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToSlideOffset(-1)}
            disabled={!displayedSlide || displayedSlide.index <= 1}
            title="Slide trước"
            className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232] disabled:opacity-40"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (previewMode !== 'video') {
                onChangeMode('video');
                onPlayPause(true);
              } else {
                onPlayPause(!isPlaying);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors"
          >
            {isPlaying && previewMode === 'video' ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Tạm dừng</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Phát thử</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => jumpToSlideOffset(1)}
            disabled={!displayedSlide || displayedSlide.index >= project.slides.length}
            title="Slide tiếp theo"
            className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232] disabled:opacity-40"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              onSeekTime(0);
              if (project.slides[0]) onSelectSlide(project.slides[0].index);
            }}
            title="Về đầu video"
            className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Interactive progress scrubber */}
        <div className="flex-1 max-w-md flex items-center gap-2.5">
          <span className="font-mono-tabular text-[11px] text-slate-600 dark:text-slate-300 w-12 text-right">
            {formatTimecode(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={Math.max(0.1, totalDuration)}
            step={0.05}
            value={Math.min(currentTime, totalDuration)}
            onChange={(e) => {
              const nextT = parseFloat(e.target.value);
              onSeekTime(nextT);
            }}
            aria-label="Thanh tua xem trước video"
            className="flex-1 h-1.5 accent-blue-600 cursor-pointer"
          />
          <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 w-12">
            {formatTimecode(totalDuration)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsMuted((m) => !m)}
          title={isMuted ? 'Bật âm thanh' : 'Tắt âm thanh'}
          className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>
    </main>
  );
}
