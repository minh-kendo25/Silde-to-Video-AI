import type { MotionPreset, SlideScene, SlideSceneElement } from '../types/project';
export interface ComputedMotionFrame {
  opacity: number;
  tx: number;
  ty: number;
  scale: number;
  originX: number;
  originY: number;
}

export interface DesignerCursorState {
  visible: boolean;
  x: number;
  y: number;
  opacity: number;
  clicking: boolean;
  clickRipple: number; // 0..1
  selectedBox: {
    x: number;
    y: number;
    w: number;
    h: number;
    opacity: number;
    label: string;
  } | null;
}
export function computeElementMotionFrame(el: SlideSceneElement, localTime: number, slideDuration: number, preset?: MotionPreset, canvas?: { width: number; height: number }): ComputedMotionFrame;
export function buildSvgElementTransformAttr(frame: ComputedMotionFrame): string;
export function computeDesignerCursorState(scene: SlideScene, localTime: number, preset: MotionPreset): DesignerCursorState;
export function computeKenBurnsTransform(localTime: number, slideDuration: number, slideIndex: number, preset?: MotionPreset): { scale: number; txPercent: number; tyPercent: number };
