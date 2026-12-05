import { useTranslation } from '../i18n';
import { TimelineNarration } from './TimelineNarration';
import { TimelineVideo } from './TimelineVideo';
import { useEffect, useMemo, useRef, useState } from 'react';
import { LiveTextStage } from './LiveTextStage';
import type { TextBoxEdit } from '../types/project';
import {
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
  buildProjectTimeline,
  getSlidePresentationDuration,
  getSlideVideoStart,
  type MotionPreset,
  type ProjectData,
  type SlideItem,
  type SlideScene,
  type EditableTextBox,
} from '../types/project';
import {
  getSlideVideoUrl,
  getSlideAssetUrl,
  getSlideAudioUrl,
  getSlideImageUrl,
  getSlideSceneApi,
} from '../services/api';
import {
  buildSvgElementTransformAttr,
  computeDesignerCursorState,
  computeElementMotionFrame,
} from '../utils/slideMotion';

export function buildTimelineSegments(project: ProjectData) {
  return buildProjectTimeline(project.slides, project.videoSettings);
}

interface PreviewStageProps {
  advanced?: boolean;
  textEditing: boolean;
  textBoxes: EditableTextBox[];
  selectedTextId: string | null;
  textBackgroundFile?: string;
  onChangeText: (id: string, patch: TextBoxEdit) => void;
  onToggleTextEditing: () => void;
  onSelectText: (id: string | null) => void;
  project: ProjectData;
  selectedIndex: number;
  previewMode: 'slide' | 'video';
  isPlaying: boolean;
  currentTime: number;
  onChangeMode: (mode: 'slide' | 'video') => void;
  onSelectSlide: (index: number) => void;
  onPlayPause: (playing: boolean) => void;
  onSeekTime: (time: number) => void;
}

export function PreviewStage({
  advanced = true,
  textEditing,
  textBoxes,
  selectedTextId,
  textBackgroundFile,
  onChangeText,
  onToggleTextEditing,
  onSelectText,
  project,
  selectedIndex,
  previewMode,
  isPlaying,
  currentTime,
  onChangeMode,
  onSelectSlide,
  onPlayPause,
  onSeekTime,
}: PreviewStageProps) {
  const t = useTranslation();
  const rafRef = useRef<number | null>(null);
  const playAnchorWallRef = useRef<number>(0);
  const playAnchorTimeRef = useRef<number>(0);

  const [isMuted, setIsMuted] = useState(false);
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
      !activeSceneKey
    ) {
      return;
    }
    if (Object.prototype.hasOwnProperty.call(sceneCache, activeSceneKey)) return;

    let cancelled = false;
    void getSlideSceneApi(project.id, displayedSlide.index).then((scene) => {
      if (cancelled) return;
      setSceneCache((prev) => ({ ...prev, [activeSceneKey]: scene }));
    });

    const nextSlide = project.slides[project.slides.findIndex(slide => slide.id === displayedSlide.id) + 1];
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

  const activeSlideDuration = displayedSlide ? getSlidePresentationDuration(displayedSlide, project.videoSettings) : 4;
  const clipOffset = displayedSlide ? localSlideTime - getSlideVideoStart(displayedSlide, project.videoSettings) : -1;
  const showingClip = previewMode === 'video' && displayedSlide?.videoClip && clipOffset >= -0.001 ? displayedSlide.videoClip : null;
  const clipUrl = displayedSlide ? getSlideVideoUrl(project.id, displayedSlide) : null;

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
        motionPreset,
        activeScene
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

  const motionPresetLabel =
    t(MOTION_PRESET_OPTIONS.find(m => m.id === motionPreset)?.label || 'Mượt mà');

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
    }
  }, [currentTime, isPlaying, previewMode]);

  // Drive transitions from timeline time, including when paused or scrubbing.
  const previousSegment = activeSegment ? segments[segments.indexOf(activeSegment) - 1] : undefined;
  const overlap = activeSegment && previousSegment ? Math.max(0, previousSegment.endTime - activeSegment.startTime) : 0;
  const transitioning = previewMode === 'video' && overlap > 0 && localSlideTime < overlap;
  const transitionProgress = transitioning ? Math.min(1, localSlideTime / overlap) : 1;
  const sliding = project.videoSettings.transition === 'slide';
  const incomingStyle = transitioning ? {
    opacity: sliding ? 1 : transitionProgress,
    transform: sliding ? `translateX(${(1 - transitionProgress) * 100}%)` : undefined,
  } : undefined;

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
      {previewMode === 'video' && isPlaying && segments.flatMap(segment => segment.audioClips)
        .filter(clip => currentTime >= clip.timelineStart - 0.5 && currentTime < clip.endTime)
        .map(clip => <TimelineNarration key={`${project.id}:${clip.id}:${clip.slide.audioGeneratedAt}`} src={getSlideAudioUrl(project.id, clip.slide)!} start={clip.timelineStart} end={clip.endTime} sourceStart={clip.trimStart} time={currentTime} playing muted={isMuted} label={`Voice slide ${clip.slide.index}`} />)}

      {/* Stage Sub-header */}
      <div className="min-h-11 px-4 py-2 border-b border-slate-200 dark:border-[#243044] bg-white/80 dark:bg-[#101622] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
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
              {t('Xem Slide')}
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('video')}
              className={`px-2.5 py-1 rounded font-medium transition-colors whitespace-nowrap ${
                previewMode === 'video'
                  ? 'bg-white dark:bg-[#1E293B] text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >{t("Xem trước Video")}</button>
          </div>

          <button type="button" aria-pressed={textEditing} onClick={onToggleTextEditing} className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${textEditing ? 'bg-blue-600 text-white' : 'text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30'}`}>{t("Chỉnh chữ")}</button>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular truncate hidden sm:flex items-center gap-1.5">
            <span>
              Slide {String(project.slides.findIndex(slide => slide.id === displayedSlide?.id) + 1).padStart(2, '0')}/
              {String(project.slides.length).padStart(2, '0')}
            </span>
            {advanced && <>
              <span>·</span><span>{project.slideWidth}×{project.slideHeight}</span><span>·</span>
              <span>{project.renderEngine === 'powerpoint' ? 'PowerPoint HD' : project.renderEngine === 'libreoffice' ? 'LibreOffice' : project.renderEngine === 'pdf' ? 'PDF HD' : 'OOXML'}</span>
            </>}
          </div>
        </div>


      </div>

      {activeScene?.missingFonts?.length ? (
        <div className="px-5 py-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30">{t("Thiếu font gốc: {0}. Cài đúng font rồi nhập lại PPTX để giữ nguyên kiểu chữ.", activeScene.missingFonts.join(', '))}</div>
      ) : null}
      {activeScene?.renderWarning ? (
        <div className="px-5 py-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30">{t(activeScene.renderWarning)}</div>
      ) : null}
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
            {transitioning && previousSegment && (
              <div className="absolute inset-0" style={sliding ? { transform: `translateX(${-transitionProgress * 100}%)` } : undefined}>
                {previousSegment.slide.videoClip && currentTime >= previousSegment.clipStart ? <TimelineVideo src={getSlideVideoUrl(project.id, previousSegment.slide)!} clip={previousSegment.slide.videoClip} time={currentTime - previousSegment.clipStart} playing={isPlaying} muted={isMuted || previousSegment.slide.videoClip.muted} /> : <img src={getSlideImageUrl(project.id, previousSegment.slide)} alt="" className="w-full h-full object-contain" />}
              </div>
            )}
            <div className="relative w-full h-full" style={incomingStyle}>
            {showingClip && clipUrl ? <TimelineVideo key={clipUrl} src={clipUrl} clip={showingClip} time={clipOffset} playing={isPlaying} muted={isMuted || showingClip.muted} /> : textBackgroundFile && displayedSlide.index === selectedIndex && textBoxes.length ? (
              <LiveTextStage projectId={project.id} width={project.slideWidth} height={project.slideHeight} backgroundFile={textBackgroundFile} boxes={textBoxes} selectedId={selectedTextId} onSelect={onSelectText} onChange={onChangeText} interactive={textEditing && previewMode === 'slide'} localTime={localSlideTime} duration={activeSlideDuration} preset={previewMode === 'video' ? motionPreset : 'none'} />
            ) : isPowerPointLayerScene && activeScene && activeScene.backgroundImageFile ? (
              <svg
                key={`ppt-layers-${displayedSlide.id}-${previewMode}`}
                xmlns="http://www.w3.org/2000/svg"
                viewBox={`0 0 ${activeScene.width} ${activeScene.height}`}
                preserveAspectRatio="xMidYMid meet"
                className="w-full h-full select-none"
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
                    motionPreset,
                    activeScene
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
                        x={(el.imageBounds || el.bbox).x}
                        y={(el.imageBounds || el.bbox).y}
                        width={(el.imageBounds || el.bbox).w}
                        height={(el.imageBounds || el.bbox).h}
                        preserveAspectRatio="none"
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
                className="w-full h-full select-none"
                dangerouslySetInnerHTML={{ __html: animatedSvgMarkup }}
              />
            ) : (
              <img
                key={`${displayedSlide.id}-${displayedSlide.imageUpdatedAt}-${previewMode}`}
                src={getSlideImageUrl(project.id, displayedSlide)}
                alt={`Slide ${displayedSlide.index}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain select-none"
              />
            )}

            {/* Figma / UI Designer Cursor & Selection Box Overlay */}
            {!showingClip && designerCursor && designerCursor.visible && activeScene && (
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

            </div>
            {/* Active Motion Badge in Video Preview */}
            {advanced && previewMode === 'video' && !showingClip && motionPreset !== 'none' && (
              <div className="absolute top-3 left-3 pointer-events-none">
                <div className="px-2.5 py-1 rounded-md bg-black/65 border border-white/15 text-[11px] text-slate-100 backdrop-blur-xs flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{motionPresetLabel}</span>
                  {activeScene && activeScene.elements.length > 0 && (
                    <span className="text-slate-300 font-mono-tabular">{t("· {0} thực thể", activeScene.elements.length)}</span>
                  )}
                </div>
              </div>
            )}

            {/* Notice when previewing a slide that doesn't have AI audio generated yet */}
            {previewMode === 'video' && !showingClip && !displayedSlide.audioFile && (
              <div className="absolute top-3 left-3 right-3 flex items-center justify-center pointer-events-none">
                <div className="px-3 py-1.5 rounded-md bg-black/75 border border-white/15 text-xs text-amber-200 backdrop-blur-xs">{t("Slide {0} chưa tạo giọng đọc AI — hãy nhấn \"Tạo Audio\" hoặc \"Tạo tất cả Audio\" trên thanh công cụ để nghe tiếng.", displayedSlide.index)}</div>
              </div>
            )}

            {/* Subtle caption bar during Video Preview if playing */}
            {advanced && previewMode === 'video' && !showingClip && displayedSlide.notes.trim() && (
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-5 pt-8 pb-3 pointer-events-none">
                <p className="text-xs sm:text-sm text-white/95 line-clamp-2 leading-relaxed" title={displayedSlide.notes}>
                  {displayedSlide.notes}
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="text-sm text-slate-500">{t("Không có slide để hiển thị.")}</div>
        )}
      </div>

      {/* Transport Controls Footer */}
      <div className="h-12 px-4 border-t border-slate-200 dark:border-[#243044] bg-white dark:bg-[#121824] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => jumpToSlideOffset(-1)}
            disabled={!displayedSlide || displayedSlide.index <= 1}
            title={t("Slide trước")}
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
                <span>{t("Tạm dừng")}</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>{t("Phát thử")}</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => jumpToSlideOffset(1)}
            disabled={!displayedSlide || displayedSlide.index >= project.slides.length}
            title={t("Slide tiếp theo")}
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
            title={t("Về đầu video")}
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
            aria-label={t("Thanh tua xem trước video")}
            className="flex-1 h-1.5 accent-blue-600 cursor-pointer"
          />
          <span className="font-mono-tabular text-[11px] text-slate-500 dark:text-slate-400 w-12">
            {formatTimecode(totalDuration)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setIsMuted((m) => !m)}
          title={isMuted ? t("Bật âm thanh") : t("Tắt âm thanh")}
          className="p-1.5 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1A2232]"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>
    </main>
  );
}
