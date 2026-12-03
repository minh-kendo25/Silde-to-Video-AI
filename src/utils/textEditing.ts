import type { EditableTextBox, TextBoxEdit } from '../types/project';

export function applyTextEdit(box: EditableTextBox, edit: TextBoxEdit): EditableTextBox {
  const { text, width, height, x, y, ...style } = edit;
  return { ...box, text: text ?? box.text, bbox: {
    x: x ?? (box.bbox.x + (box.bbox.w - (width ?? box.bbox.w)) / 2), y: y ?? box.bbox.y,
    w: width ?? box.bbox.w, h: height ?? box.bbox.h,
  }, style: { ...box.style, ...style }, rasterFile: undefined, edited: true };
}

export function textBoxSignature(box: EditableTextBox): string {
  return JSON.stringify([box.id, box.text, box.bbox, box.style]);
}

export type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw' | 'move';
export function resizeTextBox(rect: EditableTextBox['bbox'], handle: ResizeHandle, dx: number, dy: number, canvas: { width: number; height: number }): TextBoxEdit {
  let { x, y, w, h } = rect;
  if (handle === 'move') { x = Math.max(0, Math.min(canvas.width - w, x + dx)); y = Math.max(0, Math.min(canvas.height - h, y + dy)); }
  else {
    if (handle.includes('e')) w = Math.max(8, Math.min(canvas.width - x, w + dx));
    if (handle.includes('s')) h = Math.max(8, Math.min(canvas.height - y, h + dy));
    if (handle.includes('w')) { const right = x + w; x = Math.max(0, Math.min(right - 8, x + dx)); w = right - x; }
    if (handle.includes('n')) { const bottom = y + h; y = Math.max(0, Math.min(bottom - 8, y + dy)); h = bottom - y; }
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return { x: round(x), y: round(y), width: round(w), height: round(h) };
}

const xml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
export function browserFontFamily(family: string): string {
  // Windows exposes font families separately from face names used in Canva files.
  return family.replace(/\s+italics?$/i, '').replace(/semi-bold/i, 'SemiBold').replace(/\s+bold$/i, '');
}
export function textBoxSvg(box: EditableTextBox, measure: (text: string, font: string) => { width: number; ascent: number; descent: number }): string {
  const style = box.style, scale = box.pointScale || 4 / 3;
  const size = style.fontSize * scale;
  const family = browserFontFamily(style.fontFamily);
  const font = `${style.italic ? 'italic ' : ''}${style.bold ? '700' : '400'} ${size}px "${family.replace(/"/g, '')}"`;
  const inset = box.insets || { left: 0, right: 0, top: 0, bottom: 0 };
  const available = Math.max(1, box.bbox.w - inset.left - inset.right);
  const lines: string[] = [];
  for (const paragraph of box.text.split(/\r\n|\r|\n/)) {
    if (!style.wordWrap || !paragraph.trim()) { lines.push(paragraph); continue; }
    let current = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? current + ' ' + word : word;
      if (current && measure(candidate, font).width > available) { lines.push(current); current = word; }
      else current = candidate;
    }
    lines.push(current);
  }
  const metrics = measure('HgÁĐ', font);
  const lineHeight = box.lineHeight ? box.lineHeight * size : size * 1.2;
  const totalHeight = lines.length * lineHeight;
  const innerHeight = box.bbox.h - inset.top - inset.bottom;
  const offset = box.verticalAnchor === 'middle' ? Math.max(0, (innerHeight - totalHeight) / 2) : box.verticalAnchor === 'bottom' ? innerHeight - totalHeight : 0;
  const baseline = box.bbox.y + inset.top + offset + (lineHeight - metrics.ascent - metrics.descent) / 2 + metrics.ascent;
  const anchor = style.alignment === 'center' ? 'middle' : style.alignment === 'right' ? 'end' : 'start';
  const x = box.bbox.x + inset.left + (anchor === 'middle' ? available / 2 : anchor === 'end' ? available : 0);
  return lines.map((line, index) => `<text xml:space="preserve" x="${x}" y="${baseline + index * lineHeight}" font-family="${xml(family)}, Arial, sans-serif" font-size="${size}" font-weight="${style.bold ? 700 : 400}" font-style="${style.italic ? 'italic' : 'normal'}" fill="${xml(style.color)}" opacity="${style.opacity}" text-anchor="${anchor}">${xml(line)}</text>`).join('');
}
