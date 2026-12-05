import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import JSZip from 'jszip';
import { XMLParser } from 'fast-xml-parser';
import { Resvg } from '@resvg/resvg-js';
import {
  DEFAULT_VIDEO_SETTINGS,
  DEFAULT_VOICE_CONFIG,
  padSlideNumber,
  type MotionPreset,
  type ProjectData,
  type RenderEngine,
  type SceneElementKind,
  type SlideItem,
  type SlideScene,
  type SlideSceneElement,
} from '../src/types/project.ts';
import { autoChoreographElements } from '../src/utils/slideMotion.ts';
import { hasBundledFfmpeg } from './ffmpegBin.ts';
import { ensurePptxFontsInstalled } from './fontService.ts';
import { NATIVE_RENDER_VERSION, measureNativeSceneDifference, preserveNativeSlide } from './sceneQuality.ts';
import { renderWindowsPdf } from './windowsPdf.ts';
import {
  ensureProjectDirs,
  getProjectDir,
  getSlidesDir,
  loadProject,
  resolveSafePath,
  saveProject,
} from './storage.ts';

const execFileAsync = promisify(execFile);

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: false,
  parseTagValue: false,
});

const orderedXmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  trimValues: false,
  parseTagValue: false,
  preserveOrder: true,
});

function toArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function safeNum(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

function resolveZipTarget(basePath: string, relativeTarget: string): string {
  const cleanTarget = relativeTarget.replace(/^\/+/, '');
  if (relativeTarget.startsWith('/')) {
    return cleanTarget;
  }
  const baseDir = path.posix.dirname(basePath);
  return path.posix.normalize(path.posix.join(baseDir, cleanTarget));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

async function detectCommand(candidates: string[]): Promise<string | null> {
  const lookupBin = process.platform === 'win32' ? 'where' : 'which';
  for (const cmd of candidates) {
    try {
      await execFileAsync(lookupBin, [cmd], { timeout: 3000 });
      return cmd;
    } catch {
      // try next
    }
  }
  return null;
}

const GHOSTSCRIPT_CANDIDATES = ['gs', 'gswin64c', 'gswin32c'];

export function findWindowsPowerPointExe(): string | null {
  if (process.platform !== 'win32') return null;
  const candidates = [
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft Office', 'root', 'Office16', 'POWERPNT.EXE'),
    path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Microsoft Office', 'root', 'Office16', 'POWERPNT.EXE'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft Office', 'Office16', 'POWERPNT.EXE'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Microsoft Office', 'Office15', 'POWERPNT.EXE'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export async function getSystemCapabilities(): Promise<{
  powerPoint: boolean;
  libreOffice: boolean;
  ghostscript: boolean;
  ffmpeg: boolean;
}> {
  const [lo, gs, ff] = await Promise.all([
    detectCommand(['soffice', 'libreoffice']),
    detectCommand(GHOSTSCRIPT_CANDIDATES),
    detectCommand(['ffmpeg']),
  ]);
  return {
    powerPoint: Boolean(findWindowsPowerPointExe()),
    libreOffice: Boolean(lo),
    ghostscript: Boolean(gs),
    ffmpeg: hasBundledFfmpeg() || Boolean(ff),
  };
}

interface RelMap {
  [id: string]: { target: string; type: string };
}

async function readRels(zip: JSZip, partPath: string): Promise<RelMap> {
  const dir = path.posix.dirname(partPath);
  const file = path.posix.basename(partPath);
  const relsPath = path.posix.join(dir, '_rels', `${file}.rels`);
  const relsEntry = zip.file(relsPath);
  if (!relsEntry) return {};
  try {
    const xml = await relsEntry.async('string');
    const parsed = xmlParser.parse(xml);
    const rels = toArray(parsed?.Relationships?.Relationship);
    const map: RelMap = {};
    for (const r of rels) {
      if (r?.['@_TargetMode'] === 'External') continue;
      if (r?.['@_Id'] && r?.['@_Target']) {
        map[r['@_Id']] = {
          target: r['@_Target'],
          type: r['@_Type'] || '',
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

// Helpers for preserveOrder XML nodes: each node is { [tagName]: childrenArray, ':@'?: attrs }
type OrderedNode = Record<string, any>;

function getTagName(node: OrderedNode): string | null {
  for (const k of Object.keys(node)) {
    if (k !== ':@' && k !== '#text') return k;
  }
  return null;
}

function getChildren(node: OrderedNode | undefined, tagName?: string): OrderedNode[] {
  if (!node || typeof node !== 'object') return [];
  const ownTag = tagName || getTagName(node);
  if (!ownTag) return [];
  const val = node[ownTag];
  return Array.isArray(val) ? val : [];
}

function getAttrs(node: OrderedNode | undefined): Record<string, string> {
  return (node && node[':@']) || {};
}

function findChild(children: OrderedNode[], tagName: string): OrderedNode | undefined {
  return children.find((c) => Object.prototype.hasOwnProperty.call(c, tagName));
}

function findChildren(children: OrderedNode[], tagName: string): OrderedNode[] {
  return children.filter((c) => Object.prototype.hasOwnProperty.call(c, tagName));
}

function getNodeText(node: OrderedNode): string {
  const kids = getChildren(node);
  let out = '';
  for (const k of kids) {
    if (typeof k['#text'] === 'string') out += k['#text'];
  }
  return out;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractParagraphsFromRawXml(txBodyXml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = txBodyXml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];
  for (const pXml of pMatches) {
    let line = '';
    const tokenRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/>|<a:tab\b[^>]*\/>/g;
    let m: RegExpExecArray | null;
    while ((m = tokenRe.exec(pXml)) !== null) {
      if (m[1] !== undefined) {
        line += decodeXmlEntities(m[1]);
      } else if (m[0].startsWith('<a:br')) {
        line += '\n';
      } else if (m[0].startsWith('<a:tab')) {
        line += ' ';
      }
    }
    paragraphs.push(line);
  }
  return paragraphs;
}

function extractSpeakerNotesFromNotesXml(notesXml: string): string {
  const spMatches = notesXml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) || [];
  const bodyBlocks: string[] = [];
  const fallbackBlocks: string[] = [];

  for (const spXml of spMatches) {
    const phMatch = spXml.match(/<p:ph\b([^>]*)\/?>/);
    const phAttrs = phMatch ? phMatch[1] : '';
    const typeMatch = phAttrs.match(/\btype="([^"]+)"/);
    const phType = typeMatch ? typeMatch[1] : '';

    if (
      phType === 'sldNum' ||
      phType === 'hdr' ||
      phType === 'ftr' ||
      phType === 'dt' ||
      phType === 'sldImg'
    ) {
      continue;
    }

    const txBodyMatch = spXml.match(/<p:txBody\b[\s\S]*?<\/p:txBody>/);
    if (!txBodyMatch) continue;

    const paragraphs = extractParagraphsFromRawXml(txBodyMatch[0]);
    const text = paragraphs.join('\n').trim();
    if (!text) continue;

    if (phType === 'body') {
      bodyBlocks.push(text);
    } else {
      fallbackBlocks.push(text);
    }
  }

  if (bodyBlocks.length > 0) {
    return bodyBlocks.join('\n\n').trim();
  }
  return fallbackBlocks.join('\n\n').trim();
}

function extractSlideTitle(slideXml: string): string {
  const spMatches = slideXml.match(/<p:sp\b[\s\S]*?<\/p:sp>/g) || [];
  let firstNonEmpty = '';

  for (const spXml of spMatches) {
    const phMatch = spXml.match(/<p:ph\b([^>]*)\/?>/);
    const phAttrs = phMatch ? phMatch[1] : '';
    const typeMatch = phAttrs.match(/\btype="([^"]+)"/);
    const phType = typeMatch ? typeMatch[1] : '';
    if (phType === 'sldNum' || phType === 'ftr' || phType === 'dt') continue;

    const txBodyMatch = spXml.match(/<p:txBody\b[\s\S]*?<\/p:txBody>/);
    if (!txBodyMatch) continue;
    const text = extractParagraphsFromRawXml(txBodyMatch[0])
      .map((l) => l.trim())
      .filter(Boolean)
      .join(' ')
      .trim();
    if (!text) continue;

    if (!firstNonEmpty) firstNonEmpty = text;
    if (phType === 'title' || phType === 'ctrTitle') {
      return text.slice(0, 120);
    }
  }
  return firstNonEmpty.slice(0, 120);
}

interface ThemeColors {
  [key: string]: string;
}

const DEFAULT_THEME_COLORS: ThemeColors = {
  dk1: '#1E293B',
  lt1: '#FFFFFF',
  dk2: '#334155',
  lt2: '#F1F5F9',
  accent1: '#2563EB',
  accent2: '#EA580C',
  accent3: '#64748B',
  accent4: '#D97706',
  accent5: '#0284C7',
  accent6: '#16A34A',
  hlink: '#2563EB',
  folHlink: '#7C3AED',
  tx1: '#1E293B',
  tx2: '#334155',
  bg1: '#FFFFFF',
  bg2: '#F1F5F9',
};

function resolveThemeColors(themeXml: string | null): ThemeColors {
  const colors: ThemeColors = { ...DEFAULT_THEME_COLORS };
  if (!themeXml) return colors;
  try {
    const parsed = xmlParser.parse(themeXml);
    const clrScheme = parsed?.['a:theme']?.['a:themeElements']?.['a:clrScheme'];
    if (!clrScheme) return colors;

    const keys = [
      'dk1',
      'lt1',
      'dk2',
      'lt2',
      'accent1',
      'accent2',
      'accent3',
      'accent4',
      'accent5',
      'accent6',
      'hlink',
      'folHlink',
    ];
    for (const key of keys) {
      const node = clrScheme[`a:${key}`];
      if (!node) continue;
      const srgb = node?.['a:srgbClr']?.['@_val'];
      const sys = node?.['a:sysClr']?.['@_lastClr'];
      const val = srgb || sys;
      if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
        colors[key] = `#${val}`;
      }
    }
    colors.tx1 = colors.dk1;
    colors.tx2 = colors.dk2;
    colors.bg1 = colors.lt1;
    colors.bg2 = colors.lt2;
  } catch {
    // use defaults
  }
  return colors;
}

function adjustColorLum(hex: string, lumMod?: number, lumOff?: number, tint?: number, shade?: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  let r = parseInt(clean.slice(0, 2), 16) / 255;
  let g = parseInt(clean.slice(2, 4), 16) / 255;
  let b = parseInt(clean.slice(4, 6), 16) / 255;

  if (tint !== undefined) {
    const t = tint / 100000;
    r = r * t + (1 - t);
    g = g * t + (1 - t);
    b = b * t + (1 - t);
  }
  if (shade !== undefined) {
    const s = shade / 100000;
    r = r * s;
    g = g * s;
    b = b * s;
  }
  if (lumMod !== undefined || lumOff !== undefined) {
    const mod = lumMod !== undefined ? lumMod / 100000 : 1;
    const off = lumOff !== undefined ? lumOff / 100000 : 0;
    r = r * mod + off;
    g = g * mod + off;
    b = b * mod + off;
  }

  r = Math.min(1, Math.max(0, r));
  g = Math.min(1, Math.max(0, g));
  b = Math.min(1, Math.max(0, b));

  const toHex = (n: number) => Math.round(n * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function extractColorFromOrderedChildren(
  children: OrderedNode[],
  theme: ThemeColors
): { color: string; alpha: number } | null {
  let baseColor: string | null = null;
  let colorNode: OrderedNode | undefined;

  const srgb = findChild(children, 'a:srgbClr');
  const scheme = findChild(children, 'a:schemeClr');
  const sys = findChild(children, 'a:sysClr');

  if (srgb) {
    colorNode = srgb;
    const val = getAttrs(srgb)['@_val'];
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) baseColor = `#${val}`;
  } else if (scheme) {
    colorNode = scheme;
    const val = getAttrs(scheme)['@_val'];
    if (val && theme[val]) baseColor = theme[val];
  } else if (sys) {
    colorNode = sys;
    const val = getAttrs(sys)['@_lastClr'];
    if (val && /^[0-9A-Fa-f]{6}$/.test(val)) baseColor = `#${val}`;
  }

  if (!baseColor || !colorNode) return null;

  const mods = getChildren(colorNode);
  const lumModNode = findChild(mods, 'a:lumMod');
  const lumOffNode = findChild(mods, 'a:lumOff');
  const tintNode = findChild(mods, 'a:tint');
  const shadeNode = findChild(mods, 'a:shade');
  const alphaNode = findChild(mods, 'a:alpha');

  const lumMod = lumModNode ? safeNum(getAttrs(lumModNode)['@_val'], 100000) : undefined;
  const lumOff = lumOffNode ? safeNum(getAttrs(lumOffNode)['@_val'], 0) : undefined;
  const tint = tintNode ? safeNum(getAttrs(tintNode)['@_val'], 100000) : undefined;
  const shade = shadeNode ? safeNum(getAttrs(shadeNode)['@_val'], 100000) : undefined;

  if (lumMod !== undefined || lumOff !== undefined || tint !== undefined || shade !== undefined) {
    baseColor = adjustColorLum(baseColor, lumMod, lumOff, tint, shade);
  }

  let alpha = 1;
  if (alphaNode) {
    alpha = Math.min(1, Math.max(0, safeNum(getAttrs(alphaNode)['@_val'], 100000) / 100000));
  }
  return { color: baseColor, alpha };
}

function detectSafeImageDataUri(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return `data:image/png;base64,${buf.toString('base64')}`;
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return `data:image/jpeg;base64,${buf.toString('base64')}`;
  }
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    return `data:image/gif;base64,${buf.toString('base64')}`;
  }
  return null;
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
}

interface PlaceholderRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function collectLayoutPlaceholders(layoutXml: string | null): Map<string, PlaceholderRect> {
  const map = new Map<string, PlaceholderRect>();
  if (!layoutXml) return map;
  try {
    const parsed = xmlParser.parse(layoutXml);
    const spTree = parsed?.['p:sldLayout']?.['p:cSld']?.['p:spTree'];
    if (!spTree) return map;

    for (const sp of toArray(spTree['p:sp'])) {
      const ph = sp?.['p:nvSpPr']?.['p:nvPr']?.['p:ph'];
      const xfrm = sp?.['p:spPr']?.['a:xfrm'];
      if (!ph || !xfrm?.['a:off'] || !xfrm?.['a:ext']) continue;
      const rect: PlaceholderRect = {
        x: safeNum(xfrm['a:off']['@_x']),
        y: safeNum(xfrm['a:off']['@_y']),
        w: safeNum(xfrm['a:ext']['@_cx']),
        h: safeNum(xfrm['a:ext']['@_cy']),
      };
      const type = ph['@_type'] || '';
      const idx = ph['@_idx'] || '';
      if (type && idx) map.set(`${type}:${idx}`, rect);
      if (type && !map.has(`type:${type}`)) map.set(`type:${type}`, rect);
      if (idx && !map.has(`idx:${idx}`)) map.set(`idx:${idx}`, rect);
    }
  } catch {
    // ignore layout parse issues
  }
  return map;
}

function buildCustomGeomSvgPath(
  custGeomNode: OrderedNode,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): string | null {
  const pathLst = findChild(getChildren(custGeomNode), 'a:pathLst');
  if (!pathLst) return null;

  const paths = findChildren(getChildren(pathLst), 'a:path');
  const dParts: string[] = [];

  for (const pNode of paths) {
    const pAttrs = getAttrs(pNode);
    const pw = safeNum(pAttrs['@_w'], 0);
    const ph = safeNum(pAttrs['@_h'], 0);
    const sx = pw > 0 ? boxW / pw : 1;
    const sy = ph > 0 ? boxH / ph : 1;

    const mapPt = (ptNode: OrderedNode | undefined): [number, number] => {
      const a = getAttrs(ptNode);
      const px = boxX + safeNum(a['@_x']) * sx;
      const py = boxY + safeNum(a['@_y']) * sy;
      return [px, py];
    };

    for (const cmd of getChildren(pNode)) {
      const tag = getTagName(cmd);
      if (!tag) continue;
      if (tag === 'a:moveTo') {
        const pt = findChild(getChildren(cmd), 'a:pt');
        if (pt) {
          const [mx, my] = mapPt(pt);
          dParts.push(`M ${mx.toFixed(1)} ${my.toFixed(1)}`);
        }
      } else if (tag === 'a:lnTo') {
        const pt = findChild(getChildren(cmd), 'a:pt');
        if (pt) {
          const [lx, ly] = mapPt(pt);
          dParts.push(`L ${lx.toFixed(1)} ${ly.toFixed(1)}`);
        }
      } else if (tag === 'a:cubicBezTo') {
        const pts = findChildren(getChildren(cmd), 'a:pt');
        if (pts.length >= 3) {
          const [x1, y1] = mapPt(pts[0]);
          const [x2, y2] = mapPt(pts[1]);
          const [x3, y3] = mapPt(pts[2]);
          dParts.push(
            `C ${x1.toFixed(1)} ${y1.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)} ${x3.toFixed(1)} ${y3.toFixed(1)}`
          );
        }
      } else if (tag === 'a:quadBezTo') {
        const pts = findChildren(getChildren(cmd), 'a:pt');
        if (pts.length >= 2) {
          const [x1, y1] = mapPt(pts[0]);
          const [x2, y2] = mapPt(pts[1]);
          dParts.push(`Q ${x1.toFixed(1)} ${y1.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
        }
      } else if (tag === 'a:close') {
        dParts.push('Z');
      }
    }
  }

  return dParts.length > 0 ? dParts.join(' ') : null;
}

function buildXfrmSvgTransform(
  xfrmNode: OrderedNode | undefined,
  x: number,
  y: number,
  w: number,
  h: number
): string {
  if (!xfrmNode) return '';
  const attrs = getAttrs(xfrmNode);
  const rotRaw = safeNum(attrs['@_rot'], 0);
  const flipH = attrs['@_flipH'] === '1' || attrs['@_flipH'] === 'true';
  const flipV = attrs['@_flipV'] === '1' || attrs['@_flipV'] === 'true';

  const cx = x + w / 2;
  const cy = y + h / 2;
  const parts: string[] = [];

  if (rotRaw !== 0) {
    const deg = rotRaw / 60000;
    parts.push(`rotate(${deg.toFixed(2)} ${cx.toFixed(1)} ${cy.toFixed(1)})`);
  }
  if (flipH || flipV) {
    const sx = flipH ? -1 : 1;
    const sy = flipV ? -1 : 1;
    parts.push(
      `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${sx} ${sy}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})`
    );
  }
  return parts.length > 0 ? ` transform="${parts.join(' ')}"` : '';
}

function buildGradientDef(
  gradNode: OrderedNode,
  theme: ThemeColors,
  defs: string[]
): { url: string; firstColor: string } | null {
  const gradChildren = getChildren(gradNode);
  const gsLst = findChild(gradChildren, 'a:gsLst');
  if (!gsLst) return null;
  const stopsNodes = findChildren(getChildren(gsLst), 'a:gs');
  if (stopsNodes.length < 2) return null;

  const linNode = findChild(gradChildren, 'a:lin');
  const angDeg = linNode ? safeNum(getAttrs(linNode)['@_ang'], 0) / 60000 : 90;
  const rad = (angDeg * Math.PI) / 180;
  const x1 = 50 - Math.cos(rad) * 50;
  const y1 = 50 - Math.sin(rad) * 50;
  const x2 = 50 + Math.cos(rad) * 50;
  const y2 = 50 + Math.sin(rad) * 50;

  const gradId = `grad_${defs.length}`;
  const stops: string[] = [];
  let firstColor = '#FFFFFF';

  const sortedStops = [...stopsNodes].sort(
    (a, b) => safeNum(getAttrs(a)['@_pos']) - safeNum(getAttrs(b)['@_pos'])
  );

  for (const gs of sortedStops) {
    const pos = Math.min(100, Math.max(0, safeNum(getAttrs(gs)['@_pos']) / 1000));
    const col = extractColorFromOrderedChildren(getChildren(gs), theme);
    if (col) {
      if (stops.length === 0) firstColor = col.color;
      stops.push(`<stop offset="${pos}%" stop-color="${col.color}" stop-opacity="${col.alpha}" />`);
    }
  }
  if (stops.length < 2) return null;

  defs.push(
    `<linearGradient id="${gradId}" x1="${x1.toFixed(1)}%" y1="${y1.toFixed(1)}%" x2="${x2.toFixed(1)}%" y2="${y2.toFixed(1)}%">${stops.join('')}</linearGradient>`
  );
  return { url: `url(#${gradId})`, firstColor };
}

function wrapTextLines(text: string, maxWidthPx: number, fontSizePx: number): string[] {
  // Noto Sans average width ratio ~0.52 for mixed Latin/Vietnamese text
  const avgCharW = fontSizePx * 0.52;
  const maxChars = Math.max(4, Math.floor((maxWidthPx + fontSizePx * 0.4) / Math.max(4, avgCharW)));
  const out: string[] = [];

  for (const rawLine of text.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      out.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (candidate.length <= maxChars) {
        current = candidate;
      } else {
        if (current) out.push(current);
        if (word.length > maxChars && maxChars >= 4) {
          let rest = word;
          while (rest.length > maxChars) {
            out.push(rest.slice(0, maxChars));
            rest = rest.slice(maxChars);
          }
          current = rest;
        } else {
          current = word;
        }
      }
    }
    if (current) out.push(current);
  }
  return out;
}

async function resolveBgFromOrderedCSld(
  zip: JSZip,
  cSldNode: OrderedNode | undefined,
  partPath: string,
  rels: RelMap,
  theme: ThemeColors,
  width: number,
  height: number,
  defs: string[]
): Promise<{ svg: string; isDarkBg: boolean } | null> {
  if (!cSldNode) return null;
  const bgNode = findChild(getChildren(cSldNode), 'p:bg');
  if (!bgNode) return null;
  const bgChildren = getChildren(bgNode);
  const bgPr = findChild(bgChildren, 'p:bgPr');
  const bgRef = findChild(bgChildren, 'p:bgRef');

  if (bgPr) {
    const prKids = getChildren(bgPr);
    const solid = findChild(prKids, 'a:solidFill');
    if (solid) {
      const col = extractColorFromOrderedChildren(getChildren(solid), theme);
      if (col) {
        return {
          svg: `<rect x="0" y="0" width="${width}" height="${height}" fill="${col.color}" fill-opacity="${col.alpha}" />`,
          isDarkBg: isDarkHex(col.color),
        };
      }
    }
    const grad = findChild(prKids, 'a:gradFill');
    if (grad) {
      const g = buildGradientDef(grad, theme, defs);
      if (g) {
        return {
          svg: `<rect x="0" y="0" width="${width}" height="${height}" fill="${g.url}" />`,
          isDarkBg: isDarkHex(g.firstColor),
        };
      }
    }
    const blipFill = findChild(prKids, 'a:blipFill');
    if (blipFill) {
      const blip = findChild(getChildren(blipFill), 'a:blip');
      const rId = blip ? getAttrs(blip)['@_r:embed'] : undefined;
      const rel = rId ? rels[rId] : undefined;
      if (rel) {
        const mediaPath = resolveZipTarget(partPath, rel.target);
        const mediaFile = zip.file(mediaPath);
        if (mediaFile) {
          const dataUri = detectSafeImageDataUri(await mediaFile.async('nodebuffer'));
          if (dataUri) {
            return {
              svg: `<image href="${dataUri}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid slice" />`,
              isDarkBg: false,
            };
          }
        }
      }
    }
  }

  if (bgRef) {
    const col = extractColorFromOrderedChildren(getChildren(bgRef), theme);
    if (col) {
      return {
        svg: `<rect x="0" y="0" width="${width}" height="${height}" fill="${col.color}" fill-opacity="${col.alpha}" />`,
        isDarkBg: isDarkHex(col.color),
      };
    }
  }

  return null;
}

async function renderSlideOoxmlToPng(params: {
  zip: JSZip;
  slidePath: string;
  slideXml: string;
  slideRels: RelMap;
  slideEmuW: number;
  slideEmuH: number;
  canvasW: number;
  canvasH: number;
  theme: ThemeColors;
  slideIndex: number;
  outputPath: string;
  sceneOutputPath?: string;
  skipPngRender?: boolean;
  motionPreset?: MotionPreset;
  estimatedDuration?: number;
}): Promise<SlideScene | null> {
  const {
    zip,
    slidePath,
    slideXml,
    slideRels,
    slideEmuW,
    slideEmuH,
    canvasW,
    canvasH,
    theme,
    outputPath,
  } = params;

  const orderedDoc = orderedXmlParser.parse(slideXml) as OrderedNode[];
  const sldNode = findChild(orderedDoc, 'p:sld');
  const cSldNode = sldNode ? findChild(getChildren(sldNode), 'p:cSld') : undefined;

  // Load slideLayout & slideMaster for inherited background & placeholder positions
  let layoutXml: string | null = null;
  let layoutCSld: OrderedNode | undefined;
  let layoutPath = '';
  let layoutRels: RelMap = {};
  let masterCSld: OrderedNode | undefined;
  let masterPath = '';
  let masterRels: RelMap = {};

  for (const rel of Object.values(slideRels)) {
    if (rel.type.endsWith('/slideLayout')) {
      layoutPath = resolveZipTarget(slidePath, rel.target);
      const lf = zip.file(layoutPath);
      if (lf) {
        layoutXml = await lf.async('string');
        try {
          const loDoc = orderedXmlParser.parse(layoutXml) as OrderedNode[];
          const loRoot = findChild(loDoc, 'p:sldLayout');
          layoutCSld = loRoot ? findChild(getChildren(loRoot), 'p:cSld') : undefined;
        } catch {
          // ignore
        }
        layoutRels = await readRels(zip, layoutPath);
        for (const lrel of Object.values(layoutRels)) {
          if (lrel.type.endsWith('/slideMaster')) {
            masterPath = resolveZipTarget(layoutPath, lrel.target);
            const mf = zip.file(masterPath);
            if (mf) {
              try {
                const mDoc = orderedXmlParser.parse(await mf.async('string')) as OrderedNode[];
                const mRoot = findChild(mDoc, 'p:sldMaster');
                masterCSld = mRoot ? findChild(getChildren(mRoot), 'p:cSld') : undefined;
              } catch {
                // ignore
              }
              masterRels = await readRels(zip, masterPath);
            }
          }
        }
      }
      break;
    }
  }

  const placeholders = collectLayoutPlaceholders(layoutXml);
  const defs: string[] = [];
  const elements: string[] = [];
  const mediaCache = new Map<string, string | null>();

  async function loadMediaDataUri(partPath: string, rels: RelMap, rId: string): Promise<string | null> {
    const rel = rels[rId];
    if (!rel) return null;
    const mediaPath = resolveZipTarget(partPath, rel.target);
    if (mediaCache.has(mediaPath)) return mediaCache.get(mediaPath) || null;
    const mf = zip.file(mediaPath);
    if (!mf) {
      mediaCache.set(mediaPath, null);
      return null;
    }
    const uri = detectSafeImageDataUri(await mf.async('nodebuffer'));
    mediaCache.set(mediaPath, uri);
    return uri;
  }

  // Background cascade: slide -> layout -> master -> theme bg1
  const bgResult =
    (await resolveBgFromOrderedCSld(zip, cSldNode, slidePath, slideRels, theme, canvasW, canvasH, defs)) ||
    (await resolveBgFromOrderedCSld(zip, layoutCSld, layoutPath, layoutRels, theme, canvasW, canvasH, defs)) ||
    (await resolveBgFromOrderedCSld(zip, masterCSld, masterPath, masterRels, theme, canvasW, canvasH, defs));

  let slideBgDark = false;
  if (bgResult) {
    elements.push(bgResult.svg);
    slideBgDark = bgResult.isDarkBg;
  } else {
    const bgHex = theme.bg1 || '#FFFFFF';
    slideBgDark = isDarkHex(bgHex);
    elements.push(`<rect x="0" y="0" width="${canvasW}" height="${canvasH}" fill="${bgHex}" />`);
  }

  const scaleX = canvasW / Math.max(1, slideEmuW);
  const scaleY = canvasH / Math.max(1, slideEmuH);
  // Exact point-to-pixel ratio for this slide's coordinate space (1 pt = 12700 EMU)
  const ptToPx = canvasW / Math.max(1, slideEmuW / 12700);

  function computeImageRectWithStretch(
    blipFillNode: OrderedNode,
    x: number,
    y: number,
    w: number,
    h: number
  ): { ix: number; iy: number; iw: number; ih: number } {
    const kids = getChildren(blipFillNode);
    const stretch = findChild(kids, 'a:stretch');
    const fillRect = stretch ? findChild(getChildren(stretch), 'a:fillRect') : undefined;
    const srcRect = findChild(kids, 'a:srcRect');

    let ix = x;
    let iy = y;
    let iw = w;
    let ih = h;

    if (fillRect) {
      const a = getAttrs(fillRect);
      const l = safeNum(a['@_l']) / 100000;
      const t = safeNum(a['@_t']) / 100000;
      const r = safeNum(a['@_r']) / 100000;
      const b = safeNum(a['@_b']) / 100000;
      ix = x + l * w;
      iy = y + t * h;
      iw = w * (1 - l - r);
      ih = h * (1 - t - b);
    } else if (srcRect) {
      const a = getAttrs(srcRect);
      const l = safeNum(a['@_l']) / 100000;
      const t = safeNum(a['@_t']) / 100000;
      const r = safeNum(a['@_r']) / 100000;
      const b = safeNum(a['@_b']) / 100000;
      const visW = Math.max(0.05, 1 - l - r);
      const visH = Math.max(0.05, 1 - t - b);
      iw = w / visW;
      ih = h / visH;
      ix = x - l * iw;
      iy = y - t * ih;
    }

    return { ix, iy, iw: Math.max(1, iw), ih: Math.max(1, ih) };
  }

  async function renderOrderedTree(
    containerChildren: OrderedNode[],
    partPath: string,
    rels: RelMap,
    offsetX = 0,
    offsetY = 0,
    groupScaleX = 1,
    groupScaleY = 1
  ): Promise<void> {
    for (const node of containerChildren) {
      const tag = getTagName(node);
      if (!tag) continue;

      if (tag === 'p:pic') {
        const kids = getChildren(node);
        const blipFill = findChild(kids, 'p:blipFill');
        const spPr = findChild(kids, 'p:spPr');
        const blip = blipFill ? findChild(getChildren(blipFill), 'a:blip') : undefined;
        const rId = blip ? getAttrs(blip)['@_r:embed'] : undefined;
        const xfrm = spPr ? findChild(getChildren(spPr), 'a:xfrm') : undefined;
        const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
        const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;
        if (!rId || !off || !ext) continue;

        const x = (offsetX + safeNum(getAttrs(off)['@_x']) * groupScaleX) * scaleX;
        const y = (offsetY + safeNum(getAttrs(off)['@_y']) * groupScaleY) * scaleY;
        const w = safeNum(getAttrs(ext)['@_cx']) * groupScaleX * scaleX;
        const h = safeNum(getAttrs(ext)['@_cy']) * groupScaleY * scaleY;
        if (w <= 1 || h <= 1) continue;

        const dataUri = await loadMediaDataUri(partPath, rels, rId);
        if (!dataUri) continue;

        const transformAttr = buildXfrmSvgTransform(xfrm, x, y, w, h);
        const clipId = `clip_${defs.length}`;
        const spPrKids = spPr ? getChildren(spPr) : [];
        const custGeom = findChild(spPrKids, 'a:custGeom');
        const prstGeom = findChild(spPrKids, 'a:prstGeom');
        const prst = prstGeom ? getAttrs(prstGeom)['@_prst'] : 'rect';

        let clipShape = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" />`;
        if (custGeom) {
          const d = buildCustomGeomSvgPath(custGeom, x, y, w, h);
          if (d) clipShape = `<path d="${d}" />`;
        } else if (prst === 'ellipse') {
          clipShape = `<ellipse cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" />`;
        } else if (prst === 'roundRect') {
          const rx = Math.min(28, w * 0.1, h * 0.15);
          clipShape = `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${rx.toFixed(1)}" />`;
        }

        defs.push(`<clipPath id="${clipId}">${clipShape}</clipPath>`);
        const { ix, iy, iw, ih } = computeImageRectWithStretch(blipFill!, x, y, w, h);
        elements.push(
          `<g${transformAttr} clip-path="url(#${clipId})"><image href="${dataUri}" x="${ix.toFixed(1)}" y="${iy.toFixed(1)}" width="${iw.toFixed(1)}" height="${ih.toFixed(1)}" preserveAspectRatio="xMidYMid meet" /></g>`
        );
      } else if (tag === 'p:sp') {
        const kids = getChildren(node);
        const nvSpPr = findChild(kids, 'p:nvSpPr');
        const nvPr = nvSpPr ? findChild(getChildren(nvSpPr), 'p:nvPr') : undefined;
        const ph = nvPr ? findChild(getChildren(nvPr), 'p:ph') : undefined;
        const phType = ph ? getAttrs(ph)['@_type'] || '' : '';
        const phIdx = ph ? getAttrs(ph)['@_idx'] || '' : '';
        if (phType === 'sldNum' || phType === 'ftr' || phType === 'dt') continue;

        const spPr = findChild(kids, 'p:spPr');
        const spPrKids = spPr ? getChildren(spPr) : [];
        const xfrm = findChild(spPrKids, 'a:xfrm');
        const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
        const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;

        let rawX = 0;
        let rawY = 0;
        let rawW = 0;
        let rawH = 0;

        if (off && ext) {
          rawX = safeNum(getAttrs(off)['@_x']);
          rawY = safeNum(getAttrs(off)['@_y']);
          rawW = safeNum(getAttrs(ext)['@_cx']);
          rawH = safeNum(getAttrs(ext)['@_cy']);
        } else if (ph) {
          const inherited =
            (phType && phIdx ? placeholders.get(`${phType}:${phIdx}`) : undefined) ||
            (phType ? placeholders.get(`type:${phType}`) : undefined) ||
            (phIdx ? placeholders.get(`idx:${phIdx}`) : undefined);
          if (inherited) {
            rawX = inherited.x;
            rawY = inherited.y;
            rawW = inherited.w;
            rawH = inherited.h;
          } else if (phType === 'title' || phType === 'ctrTitle') {
            rawX = slideEmuW * 0.07;
            rawY = phType === 'ctrTitle' ? slideEmuH * 0.28 : slideEmuH * 0.07;
            rawW = slideEmuW * 0.86;
            rawH = slideEmuH * 0.18;
          } else if (phType === 'subTitle') {
            rawX = slideEmuW * 0.1;
            rawY = slideEmuH * 0.52;
            rawW = slideEmuW * 0.8;
            rawH = slideEmuH * 0.22;
          } else {
            rawX = slideEmuW * 0.07;
            rawY = slideEmuH * 0.26;
            rawW = slideEmuW * 0.86;
            rawH = slideEmuH * 0.64;
          }
        } else {
          continue;
        }

        const x = (offsetX + rawX * groupScaleX) * scaleX;
        const y = (offsetY + rawY * groupScaleY) * scaleY;
        const w = rawW * groupScaleX * scaleX;
        const h = rawH * groupScaleY * scaleY;
        if (w <= 1 || h <= 1) continue;

        const transformAttr = buildXfrmSvgTransform(xfrm, x, y, w, h);
        const custGeom = findChild(spPrKids, 'a:custGeom');
        const prstGeom = findChild(spPrKids, 'a:prstGeom');
        const prst = prstGeom ? getAttrs(prstGeom)['@_prst'] : 'rect';
        const customPathD = custGeom ? buildCustomGeomSvgPath(custGeom, x, y, w, h) : null;

        // Check shape geometry helper
        const makeShapeElement = (fill: string, fillOp: number, stroke: string, sw: number) => {
          if (customPathD) {
            return `<path d="${customPathD}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" />`;
          }
          if (prst === 'ellipse') {
            return `<ellipse cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" />`;
          }
          let rx = 0;
          if (prst === 'roundRect') {
            const avLst = prstGeom ? findChild(getChildren(prstGeom), 'a:avLst') : undefined;
            const gd = avLst ? findChild(getChildren(avLst), 'a:gd') : undefined;
            const fmla = gd ? getAttrs(gd)['@_fmla'] || '' : '';
            const m = fmla.match(/val\s+(\d+)/);
            const adj = m ? safeNum(m[1], 16667) / 100000 : 0.1667;
            rx = Math.min(w, h) * Math.min(0.5, Math.max(0, adj));
          }
          return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${rx.toFixed(1)}" fill="${fill}" fill-opacity="${fillOp}" stroke="${stroke}" stroke-width="${sw.toFixed(1)}" />`;
        };

        // 2a. Image-filled shape (<a:blipFill> inside <p:spPr> — heavily used by Canva / Google Slides!)
        const blipFill = findChild(spPrKids, 'a:blipFill');
        let renderedBlip = false;
        if (blipFill) {
          const blip = findChild(getChildren(blipFill), 'a:blip');
          const rId = blip ? getAttrs(blip)['@_r:embed'] : undefined;
          if (rId) {
            const dataUri = await loadMediaDataUri(partPath, rels, rId);
            if (dataUri) {
              const clipId = `spClip_${defs.length}`;
              const clipGeom = customPathD
                ? `<path d="${customPathD}" />`
                : prst === 'ellipse'
                  ? `<ellipse cx="${(x + w / 2).toFixed(1)}" cy="${(y + h / 2).toFixed(1)}" rx="${(w / 2).toFixed(1)}" ry="${(h / 2).toFixed(1)}" />`
                  : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" />`;
              defs.push(`<clipPath id="${clipId}">${clipGeom}</clipPath>`);

              const { ix, iy, iw, ih } = computeImageRectWithStretch(blipFill, x, y, w, h);
              elements.push(
                `<g${transformAttr} clip-path="url(#${clipId})"><image href="${dataUri}" x="${ix.toFixed(1)}" y="${iy.toFixed(1)}" width="${iw.toFixed(1)}" height="${ih.toFixed(1)}" preserveAspectRatio="none" /></g>`
              );
              renderedBlip = true;
            }
          }
        }

        // 2b. Solid / Gradient fill & Stroke
        let fillAttr = 'none';
        let fillOpacity = 1;
        let shapeIsDark = slideBgDark;

        if (!renderedBlip) {
          const solidFill = findChild(spPrKids, 'a:solidFill');
          const gradFill = findChild(spPrKids, 'a:gradFill');
          const noFill = findChild(spPrKids, 'a:noFill');

          if (solidFill) {
            const c = extractColorFromOrderedChildren(getChildren(solidFill), theme);
            if (c) {
              fillAttr = c.color;
              fillOpacity = c.alpha;
              shapeIsDark = isDarkHex(c.color);
            }
          } else if (gradFill) {
            const g = buildGradientDef(gradFill, theme, defs);
            if (g) {
              fillAttr = g.url;
              shapeIsDark = isDarkHex(g.firstColor);
            }
          } else if (!noFill) {
            // Check p:style fillRef as fallback when shape uses style fill
            const styleNode = findChild(kids, 'p:style');
            const fillRef = styleNode ? findChild(getChildren(styleNode), 'a:fillRef') : undefined;
            if (fillRef && safeNum(getAttrs(fillRef)['@_idx']) > 0) {
              const c = extractColorFromOrderedChildren(getChildren(fillRef), theme);
              if (c) {
                fillAttr = c.color;
                fillOpacity = c.alpha;
                shapeIsDark = isDarkHex(c.color);
              }
            }
          }
        }

        let strokeAttr = 'none';
        let strokeWidth = 0;
        const lnNode = findChild(spPrKids, 'a:ln');
        if (lnNode) {
          const lnKids = getChildren(lnNode);
          if (!findChild(lnKids, 'a:noFill')) {
            const lnSolid = findChild(lnKids, 'a:solidFill');
            if (lnSolid) {
              const sc = extractColorFromOrderedChildren(getChildren(lnSolid), theme);
              if (sc) {
                strokeAttr = sc.color;
                strokeWidth = Math.max(1, (safeNum(getAttrs(lnNode)['@_w'], 12700) / 12700) * ptToPx);
              }
            }
          }
        }

        if (fillAttr !== 'none' || strokeAttr !== 'none') {
          elements.push(
            `<g${transformAttr}>${makeShapeElement(fillAttr, fillOpacity, strokeAttr, strokeWidth)}</g>`
          );
        }

        // 2c. Text body rendering with exact ptToPx scaling & insets
        const txBody = findChild(kids, 'p:txBody');
        if (txBody) {
          const txKids = getChildren(txBody);
          const bodyPr = findChild(txKids, 'a:bodyPr');
          const bodyAttrs = getAttrs(bodyPr);

          const lIns = bodyAttrs['@_lIns'] !== undefined ? safeNum(bodyAttrs['@_lIns']) * scaleX : Math.min(12, w * 0.03);
          const rIns = bodyAttrs['@_rIns'] !== undefined ? safeNum(bodyAttrs['@_rIns']) * scaleX : Math.min(12, w * 0.03);
          const tIns = bodyAttrs['@_tIns'] !== undefined ? safeNum(bodyAttrs['@_tIns']) * scaleY : Math.min(8, h * 0.03);
          const bIns = bodyAttrs['@_bIns'] !== undefined ? safeNum(bodyAttrs['@_bIns']) * scaleY : Math.min(8, h * 0.03);
          const anchor = bodyAttrs['@_anchor'] || 't';

          const innerW = Math.max(20, w - lIns - rIns);
          const isTitle = phType === 'title' || phType === 'ctrTitle';
          const isSubTitle = phType === 'subTitle';
          const defaultFontSizePx = (isTitle ? 42 : isSubTitle ? 26 : 18) * ptToPx;
          const defaultColor = shapeIsDark ? '#F8FAFC' : theme.tx1 || '#0F172A';

          const paras = findChildren(txKids, 'a:p');
          interface RenderedLine {
            text: string;
            fontSizePx: number;
            fontFamily: string;
            opacity: number;
            lineHeightPx: number;
            isBold: boolean;
            isItalic: boolean;
            color: string;
            textAnchor: string;
            textX: number;
          }
          const linesToDraw: RenderedLine[] = [];

          for (const pNode of paras) {
            const pKids = getChildren(pNode);
            const pPr = findChild(pKids, 'a:pPr');
            const pPrAttrs = getAttrs(pPr);
            const pPrKids = pPr ? getChildren(pPr) : [];

            let paraText = '';
            let firstRPr: OrderedNode | undefined;
            for (const pk of pKids) {
              const pTag = getTagName(pk);
              if (pTag === 'a:r' || pTag === 'a:fld') {
                const rKids = getChildren(pk);
                if (!firstRPr) firstRPr = findChild(rKids, 'a:rPr');
                const tNode = findChild(rKids, 'a:t');
                if (tNode) paraText += getNodeText(tNode);
              } else if (pTag === 'a:br') {
                paraText += '\n';
              } else if (pTag === 'a:tab') {
                paraText += ' ';
              }
            }

            const firstRPrAttrs = getAttrs(firstRPr);
            const defRPr = findChild(pPrKids, 'a:defRPr');
            const defRPrAttrs = getAttrs(defRPr);

            let fontSizePx = defaultFontSizePx;
            if (firstRPrAttrs['@_sz']) {
              fontSizePx = (safeNum(firstRPrAttrs['@_sz'], 1800) / 100) * ptToPx;
            } else if (defRPrAttrs['@_sz']) {
              fontSizePx = (safeNum(defRPrAttrs['@_sz'], 1800) / 100) * ptToPx;
            }
            fontSizePx = Math.max(1, Math.min(1000, fontSizePx));

            // Line spacing from a:lnSpc if present
            let lineHeightPx = fontSizePx * 1.24;
            const lnSpc = findChild(pPrKids, 'a:lnSpc');
            if (lnSpc) {
              const lnKids = getChildren(lnSpc);
              const spcPts = findChild(lnKids, 'a:spcPts');
              const spcPct = findChild(lnKids, 'a:spcPct');
              if (spcPts) {
                lineHeightPx = Math.max(fontSizePx * 1.02, (safeNum(getAttrs(spcPts)['@_val'], 1800) / 100) * ptToPx);
              } else if (spcPct) {
                lineHeightPx = fontSizePx * (safeNum(getAttrs(spcPct)['@_val'], 120000) / 100000);
              }
            }

            if (!paraText.trim()) {
              if (linesToDraw.length > 0) {
                linesToDraw.push({
                  text: '',
                  fontSizePx,
                  fontFamily: 'Arial',
                  opacity: 1,
                  lineHeightPx: fontSizePx * 0.5,
                  isBold: false,
                  isItalic: false,
                  color: defaultColor,
                  textAnchor: 'start',
                  textX: x + lIns,
                });
              }
              continue;
            }

            const isBold =
              firstRPrAttrs['@_b'] === '1' ||
              firstRPrAttrs['@_b'] === 'true' ||
              (isTitle && firstRPrAttrs['@_b'] !== '0');
            const isItalic = firstRPrAttrs['@_i'] === '1' || firstRPrAttrs['@_i'] === 'true';

            const fontFamily = getAttrs(findChild(firstRPr ? getChildren(firstRPr) : [], 'a:latin'))['@_typeface'] || getAttrs(findChild(defRPr ? getChildren(defRPr) : [], 'a:latin'))['@_typeface'] || 'Arial';
            let textOpacity = 1;
            let textColor = defaultColor;
            if (firstRPr) {
              const rSolid = findChild(getChildren(firstRPr), 'a:solidFill');
              if (rSolid) {
                const rc = extractColorFromOrderedChildren(getChildren(rSolid), theme);
                if (rc) { textColor = rc.color; textOpacity = rc.alpha; }
              }
            }

            const algn =
              pPrAttrs['@_algn'] ||
              (phType === 'ctrTitle' || phType === 'subTitle' ? 'ctr' : 'l');
            const hasBullet =
              Boolean(findChild(pPrKids, 'a:buChar') || findChild(pPrKids, 'a:buAutoNum')) ||
              (!isTitle &&
                !isSubTitle &&
                pPrAttrs['@_lvl'] !== undefined &&
                !findChild(pPrKids, 'a:buNone'));

            const indentPx = safeNum(pPrAttrs['@_lvl']) * 24;
            const prefix = hasBullet ? '• ' : '';
            const wrapped = bodyAttrs['@_wrap'] === 'none' ? `${prefix}${paraText}`.split('\n') : wrapTextLines(
              `${prefix}${paraText}`,
              Math.max(30, innerW - indentPx),
              fontSizePx
            );

            let textAnchor = 'start';
            let textX = x + lIns + indentPx;
            if (algn === 'ctr') {
              textAnchor = 'middle';
              textX = x + lIns + innerW / 2;
            } else if (algn === 'r') {
              textAnchor = 'end';
              textX = x + w - rIns;
            }

            for (const line of wrapped) {
              linesToDraw.push({
                text: line,
                fontSizePx,
                fontFamily,
                opacity: textOpacity,
                lineHeightPx,
                isBold,
                isItalic,
                color: textColor,
                textAnchor,
                textX,
              });
            }
          }

          if (linesToDraw.length > 0) {
            const totalTextH = linesToDraw.reduce((acc, l) => acc + l.lineHeightPx, 0);
            const availH = Math.max(0, h - tIns - bIns);
            let startY = y + tIns;
            if (anchor === 'ctr') {
              startY = y + tIns + Math.max(0, (availH - totalTextH) / 2);
            } else if (anchor === 'b') {
              startY = y + h - bIns - totalTextH;
            }

            const textEls: string[] = [];
            let curY = startY;
            for (const l of linesToDraw) {
              const baselineY = curY + l.fontSizePx * 0.86;
              curY += l.lineHeightPx;
              if (!l.text) continue;
              textEls.push(
                `<text x="${l.textX.toFixed(1)}" y="${baselineY.toFixed(1)}" text-anchor="${l.textAnchor}" font-family="${escapeXml(l.fontFamily)}, Arial, sans-serif" opacity="${l.opacity}" font-size="${l.fontSizePx.toFixed(1)}" font-weight="${l.isBold ? '700' : '400'}" font-style="${l.isItalic ? 'italic' : 'normal'}" fill="${l.color}">${escapeXml(l.text)}</text>`
              );
            }
            if (textEls.length > 0) {
              elements.push(`<g${transformAttr}>${textEls.join('')}</g>`);
            }
          }
        }
      } else if (tag === 'p:cxnSp') {
        // Connector / Line
        const kids = getChildren(node);
        const spPr = findChild(kids, 'p:spPr');
        const spPrKids = spPr ? getChildren(spPr) : [];
        const xfrm = findChild(spPrKids, 'a:xfrm');
        const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
        const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;
        const lnNode = findChild(spPrKids, 'a:ln');
        if (!off || !ext || !lnNode) continue;

        const lnSolid = findChild(getChildren(lnNode), 'a:solidFill');
        const sc = lnSolid ? extractColorFromOrderedChildren(getChildren(lnSolid), theme) : null;
        if (!sc) continue;

        const x = (offsetX + safeNum(getAttrs(off)['@_x']) * groupScaleX) * scaleX;
        const y = (offsetY + safeNum(getAttrs(off)['@_y']) * groupScaleY) * scaleY;
        const w = safeNum(getAttrs(ext)['@_cx']) * groupScaleX * scaleX;
        const h = safeNum(getAttrs(ext)['@_cy']) * groupScaleY * scaleY;
        const sw = Math.max(1.5, (safeNum(getAttrs(lnNode)['@_w'], 12700) / 12700) * ptToPx);
        const transformAttr = buildXfrmSvgTransform(xfrm, x, y, w, h);

        elements.push(
          `<line${transformAttr} x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(x + w).toFixed(1)}" y2="${(y + h).toFixed(1)}" stroke="${sc.color}" stroke-opacity="${sc.alpha}" stroke-width="${sw.toFixed(1)}" />`
        );
      } else if (tag === 'p:graphicFrame') {
        // Table inside graphicFrame
        const kids = getChildren(node);
        const xfrm = findChild(kids, 'p:xfrm');
        const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
        const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;
        const graphic = findChild(kids, 'a:graphic');
        const graphicData = graphic ? findChild(getChildren(graphic), 'a:graphicData') : undefined;
        const tbl = graphicData ? findChild(getChildren(graphicData), 'a:tbl') : undefined;
        if (!tbl || !off || !ext) continue;

        const tx = (offsetX + safeNum(getAttrs(off)['@_x']) * groupScaleX) * scaleX;
        const ty = (offsetY + safeNum(getAttrs(off)['@_y']) * groupScaleY) * scaleY;
        const tw = safeNum(getAttrs(ext)['@_cx']) * groupScaleX * scaleX;
        const th = safeNum(getAttrs(ext)['@_cy']) * groupScaleY * scaleY;

        const rows = findChildren(getChildren(tbl), 'a:tr');
        if (rows.length === 0) continue;
        const rowH = th / rows.length;

        rows.forEach((tr, rIdx) => {
          const cells = findChildren(getChildren(tr), 'a:tc');
          if (cells.length === 0) return;
          const colW = tw / cells.length;
          cells.forEach((tc, cIdx) => {
            const cx = tx + cIdx * colW;
            const cy = ty + rIdx * rowH;
            const tcKids = getChildren(tc);
            const tcPr = findChild(tcKids, 'a:tcPr');
            const tcSolid = tcPr ? findChild(getChildren(tcPr), 'a:solidFill') : undefined;
            const cellBg =
              (tcSolid && extractColorFromOrderedChildren(getChildren(tcSolid), theme)?.color) ||
              (rIdx === 0 ? theme.accent1 || '#2563EB' : rIdx % 2 === 0 ? '#F8FAFC' : '#FFFFFF');
            const cellDark = isDarkHex(cellBg);

            elements.push(
              `<rect x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" width="${colW.toFixed(1)}" height="${rowH.toFixed(1)}" fill="${cellBg}" stroke="#CBD5E1" stroke-width="1.5" />`
            );

            const txBody = findChild(tcKids, 'a:txBody');
            if (txBody) {
              const paras = findChildren(getChildren(txBody), 'a:p');
              const cellText = paras
                .map((p) =>
                  findChildren(getChildren(p), 'a:r')
                    .map((r) => {
                      const t = findChild(getChildren(r), 'a:t');
                      return t ? getNodeText(t) : '';
                    })
                    .join('')
                )
                .join(' ')
                .trim();

              if (cellText) {
                const fs = Math.max(14, Math.min(22, rowH * 0.36));
                const lines = wrapTextLines(cellText, Math.max(30, colW - 16), fs).slice(0, 3);
                lines.forEach((line, lIdx) => {
                  elements.push(
                    `<text x="${(cx + 10).toFixed(1)}" y="${(cy + fs * 1.2 + lIdx * fs * 1.25).toFixed(1)}" font-family="Noto Sans, sans-serif" font-size="${fs.toFixed(1)}" font-weight="${rIdx === 0 ? '700' : '400'}" fill="${cellDark ? '#FFFFFF' : '#0F172A'}">${escapeXml(line)}</text>`
                  );
                });
              }
            }
          });
        });
      } else if (tag === 'p:grpSp') {
        const kids = getChildren(node);
        const grpSpPr = findChild(kids, 'p:grpSpPr');
        const xfrm = grpSpPr ? findChild(getChildren(grpSpPr), 'a:xfrm') : undefined;
        const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
        const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;
        const chOff = xfrm ? findChild(getChildren(xfrm), 'a:chOff') : undefined;
        const chExt = xfrm ? findChild(getChildren(xfrm), 'a:chExt') : undefined;

        if (off && ext && chOff && chExt) {
          const gOffX = safeNum(getAttrs(off)['@_x']);
          const gOffY = safeNum(getAttrs(off)['@_y']);
          const gExtX = safeNum(getAttrs(ext)['@_cx'], 1);
          const gExtY = safeNum(getAttrs(ext)['@_cy'], 1);
          const cOffX = safeNum(getAttrs(chOff)['@_x']);
          const cOffY = safeNum(getAttrs(chOff)['@_y']);
          const cExtX = safeNum(getAttrs(chExt)['@_cx'], 1) || 1;
          const cExtY = safeNum(getAttrs(chExt)['@_cy'], 1) || 1;

          const sx = (gExtX / cExtX) * groupScaleX;
          const sy = (gExtY / cExtY) * groupScaleY;
          const nextOffX = offsetX + (gOffX - cOffX * (gExtX / cExtX)) * groupScaleX;
          const nextOffY = offsetY + (gOffY - cOffY * (gExtY / cExtY)) * groupScaleY;

          await renderOrderedTree(kids, partPath, rels, nextOffX, nextOffY, sx, sy);
        } else {
          await renderOrderedTree(kids, partPath, rels, offsetX, offsetY, groupScaleX, groupScaleY);
        }
      }
    }
  }

  // Render layout decorative background elements first if any (skipping empty placeholders)
  if (layoutCSld) {
    const loTree = findChild(getChildren(layoutCSld), 'p:spTree');
    if (loTree) {
      const nonPlaceholderKids = getChildren(loTree).filter((n) => {
        if (getTagName(n) !== 'p:sp') return true;
        const nv = findChild(getChildren(n), 'p:nvSpPr');
        const nvPr = nv ? findChild(getChildren(nv), 'p:nvPr') : undefined;
        return !findChild(getChildren(nvPr), 'p:ph');
      });
      await renderOrderedTree(nonPlaceholderKids, layoutPath, layoutRels);
    }
  }

  // Capture static background (slide bg + layout decorative background) before slide entities
  const backgroundSvg = elements.join('\n');

  const extractNodeTextPreview = (n: OrderedNode): string => {
    const out: string[] = [];
    const walk = (cur: OrderedNode) => {
      const tag = getTagName(cur);
      if (tag === 'a:t') {
        const txt = getNodeText(cur).trim();
        if (txt) out.push(txt);
        return;
      }
      for (const ch of getChildren(cur)) walk(ch);
    };
    walk(n);
    return out.join(' ').replace(/\s+/g, ' ').trim();
  };

  const extractNodeBbox = (
    n: OrderedNode
  ): { x: number; y: number; w: number; h: number } => {
    const tag = getTagName(n);
    const kids = getChildren(n);
    let xfrm: OrderedNode | undefined;
    if (tag === 'p:sp' || tag === 'p:pic') {
      const spPr = findChild(kids, 'p:spPr');
      xfrm = spPr ? findChild(getChildren(spPr), 'a:xfrm') : undefined;
    } else if (tag === 'p:graphicFrame') {
      xfrm = findChild(kids, 'p:xfrm');
    } else if (tag === 'p:grpSp') {
      const grpSpPr = findChild(kids, 'p:grpSpPr');
      xfrm = grpSpPr ? findChild(getChildren(grpSpPr), 'a:xfrm') : undefined;
    }
    const off = xfrm ? findChild(getChildren(xfrm), 'a:off') : undefined;
    const ext = xfrm ? findChild(getChildren(xfrm), 'a:ext') : undefined;
    if (off && ext) {
      return {
        x: Math.round(safeNum(getAttrs(off)['@_x']) * scaleX),
        y: Math.round(safeNum(getAttrs(off)['@_y']) * scaleY),
        w: Math.max(10, Math.round(safeNum(getAttrs(ext)['@_cx']) * scaleX)),
        h: Math.max(10, Math.round(safeNum(getAttrs(ext)['@_cy']) * scaleY)),
      };
    }
    // Check placeholder layout box fallback for p:sp
    if (tag === 'p:sp') {
      const nvSpPr = findChild(kids, 'p:nvSpPr');
      const nvPr = nvSpPr ? findChild(getChildren(nvSpPr), 'p:nvPr') : undefined;
      const ph = nvPr ? findChild(getChildren(nvPr), 'p:ph') : undefined;
      const phType = ph ? getAttrs(ph)['@_type'] || '' : '';
      const phIdx = ph ? getAttrs(ph)['@_idx'] || '' : '';
      const box =
        (phIdx ? placeholders.get(`idx:${phIdx}`) : undefined) ||
        (phType ? placeholders.get(`type:${phType}`) : undefined);
      if (box) {
        return {
          x: Math.round(box.x * scaleX),
          y: Math.round(box.y * scaleY),
          w: Math.max(10, Math.round(box.w * scaleX)),
          h: Math.max(10, Math.round(box.h * scaleY)),
        };
      }
    }
    return { x: 0, y: 0, w: canvasW, h: canvasH };
  };

  const classifyNode = (
    n: OrderedNode,
    textPreview: string,
    idx: number
  ): { kind: SceneElementKind; label: string } => {
    const tag = getTagName(n);
    const shortText = textPreview.length > 48 ? `${textPreview.slice(0, 48)}…` : textPreview;
    if (tag === 'p:pic') {
      return { kind: 'image', label: shortText || `Hình ảnh ${idx + 1}` };
    }
    if (tag === 'p:graphicFrame') {
      return { kind: 'table', label: shortText || `Bảng dữ liệu ${idx + 1}` };
    }
    if (tag === 'p:grpSp') {
      return { kind: 'group', label: shortText || `Nhóm đối tượng ${idx + 1}` };
    }
    if (tag === 'p:sp') {
      const kids = getChildren(n);
      const nvSpPr = findChild(kids, 'p:nvSpPr');
      const nvPr = nvSpPr ? findChild(getChildren(nvSpPr), 'p:nvPr') : undefined;
      const ph = nvPr ? findChild(getChildren(nvPr), 'p:ph') : undefined;
      const phType = ph ? getAttrs(ph)['@_type'] || '' : '';
      if (phType === 'title' || phType === 'ctrTitle') {
        return { kind: 'title', label: shortText || 'Tiêu đề' };
      }
      if (phType === 'subTitle') {
        return { kind: 'subtitle', label: shortText || 'Tiêu đề phụ' };
      }
      if (textPreview.length > 0) {
        return { kind: 'text', label: shortText };
      }
      return { kind: 'shape', label: `Khối đồ họa ${idx + 1}` };
    }
    return { kind: 'shape', label: shortText || `Thực thể ${idx + 1}` };
  };

  // Render all slide elements in exact z-order, capturing each top-level entity for animation
  const rawSceneElements: SlideSceneElement[] = [];
  const spTree = cSldNode ? findChild(getChildren(cSldNode), 'p:spTree') : undefined;
  if (spTree) {
    const treeKids = getChildren(spTree);
    for (let k = 0; k < treeKids.length; k++) {
      const node = treeKids[k];
      const tag = getTagName(node);
      if (!tag || (tag !== 'p:sp' && tag !== 'p:pic' && tag !== 'p:graphicFrame' && tag !== 'p:grpSp')) {
        continue;
      }
      const startIdx = elements.length;
      await renderOrderedTree([node], slidePath, slideRels);
      const nodeSvgs = elements.slice(startIdx);
      if (nodeSvgs.length === 0) continue;

      const textPreview = extractNodeTextPreview(node);
      const bbox = extractNodeBbox(node);
      const { kind, label } = classifyNode(node, textPreview, rawSceneElements.length);

      rawSceneElements.push({
        id: `el_${rawSceneElements.length + 1}`,
        kind,
        label,
        bbox,
        svgMarkup: nodeSvgs.join('\n'),
        animation: {
          entrance: 'fadeUp',
          delay: 0,
          duration: 0.6,
          idleMotion: 'none',
        },
      });
    }
  }

  const choreographedElements = autoChoreographElements(
    rawSceneElements,
    params.estimatedDuration ?? 5,
    params.motionPreset ?? 'smooth',
    canvasW
  );

  const scene: SlideScene = {
    width: canvasW,
    height: canvasH,
    defsSvg: defs.join(''),
    backgroundSvg,
    elements: choreographedElements,
    choreographedBy: 'auto',
  };

  if (params.sceneOutputPath) {
    fs.writeFileSync(params.sceneOutputPath, JSON.stringify(scene), 'utf8');
  }

  if (params.skipPngRender) {
    return scene;
  }

  const svgString = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">
    <defs>${defs.join('')}</defs>
    ${elements.join('\n')}
  </svg>`;

  const renderSvgToFile = (svg: string) => {
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: canvasW },
      font: {
        loadSystemFonts: true,
        defaultFontFamily: 'Noto Sans',
      },
    });
    fs.writeFileSync(outputPath, resvg.render().asPng());
  };

  try {
    renderSvgToFile(svgString);
  } catch (firstErr) {
    console.warn(`Resvg failed on slide ${params.slideIndex}, retrying without embedded images:`, firstErr);
    try {
      const noImagesSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">
        <defs>${defs.join('')}</defs>
        ${elements.filter((el) => !el.includes('<image ')).join('\n')}
      </svg>`;
      renderSvgToFile(noImagesSvg);
    } catch (secondErr) {
      console.warn(`Resvg fallback card used on slide ${params.slideIndex}:`, secondErr);
      const fallbackTitle = escapeXml(extractSlideTitle(slideXml) || `Slide ${params.slideIndex}`);
      const fallbackSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasW}" height="${canvasH}" viewBox="0 0 ${canvasW} ${canvasH}">
        <rect x="0" y="0" width="${canvasW}" height="${canvasH}" fill="#0F172A" />
        <text x="${canvasW / 2}" y="${canvasH / 2 - 20}" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="64" font-weight="700" fill="#F8FAFC">Slide ${params.slideIndex}</text>
        <text x="${canvasW / 2}" y="${canvasH / 2 + 52}" text-anchor="middle" font-family="Noto Sans, sans-serif" font-size="34" fill="#94A3B8">${fallbackTitle}</text>
      </svg>`;
      renderSvgToFile(fallbackSvg);
    }
  }

  return scene;
}

export async function renderPdfToPngs(
  pdfPath: string,
  outputDir: string,
  maxPages: number,
  filePrefix = 'slide'
): Promise<string[]> {
  const tempDir = fs.mkdtempSync(path.join(outputDir, '_pdf_tmp_'));
  try {
    let renderedDir = tempDir;
    let renderedOnWindows = false;
    if (process.platform === 'win32') {
      const nativeDir = path.join(tempDir, 'windows');
      fs.mkdirSync(nativeDir);
      try {
        await renderWindowsPdf(pdfPath, nativeDir, maxPages);
        renderedDir = nativeDir;
        renderedOnWindows = true;
      } catch (err) {
        console.warn('Windows PDF engine failed:', err instanceof Error ? err.message : err);
      }
    }
    try {
      if (!renderedOnWindows) {
        const poppler = await detectCommand(['pdftoppm']);
        const gsCmd = poppler ? null : await detectCommand(GHOSTSCRIPT_CANDIDATES);
        if (poppler) {
          await execFileAsync(poppler, ['-png', '-scale-to', '1920', '-l', String(maxPages), pdfPath, path.join(tempDir, 'page')], { timeout: 120000 });
        } else if (gsCmd) {
          await execFileAsync(gsCmd, [
            '-dSAFER', '-dBATCH', '-dNOPAUSE', `-dLastPage=${maxPages}`, '-sDEVICE=png16m', '-r180',
            '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', `-sOutputFile=${path.join(tempDir, 'page_%04d.png')}`, pdfPath,
          ], { timeout: 120000 });
        } else if (process.platform === 'win32') {
          throw new Error('Windows không mở được PDF này.');
        } else {
          throw new Error('Cần cài Poppler (pdftoppm) hoặc Ghostscript trên máy chạy app để đọc PDF.');
        }
      }
    } catch (err) {
      console.warn('PDF render failed:', err instanceof Error ? err.message : err);
      if (err instanceof Error && err.message.startsWith('Cần cài')) throw err;
      throw new Error('Không đọc được PDF. Hãy chọn PDF hợp lệ, không đặt mật khẩu.');
    }

    const files = fs
      .readdirSync(renderedDir)
      .filter((f) => /^page[-_]\d+\.png$/i.test(f))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (!files.length) throw new Error('Không tìm thấy trang nào trong PDF.');

    const savedNames: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const destName = `${filePrefix}_${padSlideNumber(i + 1)}.png`;
      const destPath = resolveSafePath(outputDir, destName);
      fs.copyFileSync(path.resolve(renderedDir, files[i]), destPath);
      savedNames.push(destName);
    }

    return savedNames;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

interface PptLayerManifestSlide {
  index: number;
  bgFile: string;
  missingFonts?: string[];
  elements: Array<{
    file: string;
    buildFile?: string;
    kind: SceneElementKind;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }>;
}

export async function tryRenderWithPowerPoint(
  pptxPath: string,
  slidesDir: string,
  expectedCount: number,
  width = 1920,
  height = 1080,
  motionPreset: MotionPreset = 'designer',
  slideIndices?: number[]
): Promise<{
  ok: boolean;
  sceneMetaMap: Map<number, { sceneFile: string; elementCount: number }>;
}> {
  const sceneMetaMap = new Map<number, { sceneFile: string; elementCount: number }>();
  const requestedSlides = [...new Set(slideIndices || Array.from({ length: expectedCount }, (_, i) => i + 1))].sort((a, b) => a - b);
  if (!requestedSlides.length || requestedSlides.some((index) => !Number.isInteger(index) || index < 1 || index > expectedCount)) {
    throw new Error('Danh sách slide cần render không hợp lệ.');
  }
  if (process.platform !== 'win32' || !findWindowsPowerPointExe()) {
    return { ok: false, sceneMetaMap };
  }

  const tmpDir = path.resolve(slidesDir, `_ppt_tmp_${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  const scriptPath = path.resolve(tmpDir, 'export_slides.ps1');
  const manifestPath = path.resolve(tmpDir, 'layers_manifest.json');

  const psScript = `
$ErrorActionPreference = 'Stop'
$pptxPath = $args[0]
$outDir = $args[1]
$w = [int]$args[2]
$h = [int]$args[3]
$manifestPath = $args[4]
$selectedSlides = @($args[5].Split(',') | ForEach-Object { [int]$_ })
$extractLayers = $args[6] -eq 'layers'
Add-Type -AssemblyName System.Drawing
$ppt = $null
$pres = $null
$manifest = @()
try {
  $ppt = New-Object -ComObject PowerPoint.Application
  # Open(FileName, ReadOnly=msoTrue(-1), Untitled=msoFalse(0), WithWindow=msoFalse(0))
  $pres = $ppt.Presentations.Open($pptxPath, -1, 0, 0)
  $sw = [double]$pres.PageSetup.SlideWidth
  $sh = [double]$pres.PageSetup.SlideHeight
  if ($sw -le 0) { $sw = 960 }
  if ($sh -le 0) { $sh = 540 }
  $sx = $w / $sw
  $sy = $h / $sh

  $installedFonts = New-Object System.Drawing.Text.InstalledFontCollection
  $fontNames = @($installedFonts.Families | ForEach-Object { $_.Name })
  $missingFonts = @()
  $presentationFonts = @($pres.Fonts | ForEach-Object { [string]$_.Name })
  foreach ($family in $presentationFonts) {
    if (-not $family -or ($fontNames -contains $family) -or $family.StartsWith('+')) { continue }
    # Canva may use face names ("Inter Bold", "Inter Semi-Bold Italics") rather
    # than family names. Recognize installed faces for diagnostics only: replacing
    # their names can change glyph metrics and wrapping even within the same family.
    $familyKey = (($family -replace '(?i)\\s+italics?$', '') -replace '[-\\s]', '').ToLowerInvariant()
    $resolved = $fontNames | Where-Object { ($_ -replace '[-\\s]', '').ToLowerInvariant() -eq $familyKey } | Select-Object -First 1
    if (-not $resolved -and $familyKey.EndsWith('bold')) {
      $baseKey = $familyKey.Substring(0, $familyKey.Length - 4)
      $resolved = $fontNames | Where-Object { ($_ -replace '[-\\s]', '').ToLowerInvariant() -eq $baseKey } | Select-Object -First 1
    }
    if (-not $resolved) { $missingFonts += $family }
  }
  $installedFonts.Dispose()
  $missingFonts = @($missingFonts | Select-Object -Unique)
  $idx = 0
  foreach ($slide in $pres.Slides) {
    $idx++
    if ($selectedSlides -notcontains $idx) { continue }
    $num = $idx.ToString("D3")

    $fullFile = Join-Path $outDir ("slide_" + $num + ".png")
    $slide.Export($fullFile, "PNG", $w, $h)
    if (-not $extractLayers) {
      $manifest += [PSCustomObject]@{ index = $idx; bgFile = [IO.Path]::GetFileName($fullFile); missingFonts = $missingFonts; elements = @() }
      continue
    }

    # Measure PowerPoint's native Shape.Export DPI scale once using a known reference rect if needed,
    # or derive exact bounds from the shape/range coordinates + actual exported PNG aspect!
    $rawItems = @()
    $hiddenShapes = @()
    $sCount = $slide.Shapes.Count

    for ($si = 1; $si -le $sCount; $si++) {
      try {
        $shape = $slide.Shapes.Item($si)
        if ($shape.Visible -eq 0) { continue }
        $left = [double]$shape.Left
        $top = [double]$shape.Top
        $sWidth = [double]$shape.Width
        $sHeight = [double]$shape.Height
        if ($sWidth -lt 2 -or $sHeight -lt 2) { continue }

        $txt = ""
        try {
          if ($shape.HasTextFrame -eq -1 -and $shape.TextFrame.HasText -eq -1) {
            $txt = ($shape.TextFrame.TextRange.Text -replace '[\\r\\n\\s]+', ' ').Trim()
          }
        } catch {}

        # Keep full-bleed background shapes OR edge/corner decorative blobs on static background
        $areaRatio = ($sWidth * $sHeight) / ($sw * $sh)
        $isContentGroup = $shape.Type -eq 6
        $touchesSlideEdge = ($left -le 1.5) -or ($top -le 1.5) -or (($left + $sWidth) -ge ($sw - 1.5)) -or (($top + $sHeight) -ge ($sh - 1.5))
        $isEdgeDecor = (-not $isContentGroup) -and ($txt.Length -eq 0) -and $touchesSlideEdge -and ($areaRatio -ge 0.03)
        if ((-not $isContentGroup) -and ((($areaRatio -ge 0.45) -and ($txt.Length -eq 0)) -or $isEdgeDecor)) {
          continue
        }

        $phType = 0
        try {
          if ($shape.Type -eq 14) { $phType = [int]$shape.PlaceholderFormat.Type }
        } catch {}
        if ($phType -eq 13 -or $phType -eq 15 -or $phType -eq 16) { continue }

        $kind = "shape"
        if ($phType -eq 1 -or $phType -eq 3) { $kind = "title" }
        elseif ($phType -eq 4) { $kind = "subtitle" }
        elseif ($shape.Type -eq 13 -or $shape.Type -eq 11) { $kind = "image" }
        elseif ($shape.Type -eq 19 -or $shape.HasTable -eq -1) { $kind = "table" }
        elseif ($shape.Type -eq 6) { $kind = "group" }
        elseif ($txt.Length -gt 0) { $kind = "text" }

        $rawItems += [PSCustomObject]@{
          shapeIdx = [int]$si
          shapeRef = $shape
          kind     = $kind
          txt      = $txt
          x1       = $left
          y1       = $top
          x2       = $left + $sWidth
          y2       = $top + $sHeight
        }
      } catch {}
    }

    # Spatially cluster overlapping / contained shapes (e.g. 50 micro-shapes inside a laptop mockup
    # or circle + label inside a card) into clean cohesive units so nothing ever "tears" apart!
    # Large container frames (>45% of slide area with no text, like a big outer border box) stay on background
    # so they don't swallow all inner diagram nodes into 1 giant cluster!
    $animCandidates = @()
    foreach ($it in $rawItems) {
      $wPt = $it.x2 - $it.x1
      $hPt = $it.y2 - $it.y1
      if (($it.kind -ne 'group') -and ($it.txt.Length -eq 0) -and (($wPt * $hPt) -ge ($sw * $sh * 0.38))) {
        # Leave large outer card frames on the static background!
        continue
      }
      $animCandidates += $it
    }

    $clusters = @()
    foreach ($it in $animCandidates) {
      $clusters += [PSCustomObject]@{
        indices = @([int]$it.shapeIdx)
        shapes  = @($it.shapeRef)
        kinds   = @($it.kind)
        texts   = $(if ($it.txt.Length -gt 0) { @($it.txt) } else { @() })
        x1      = [double]$it.x1
        y1      = [double]$it.y1
        x2      = [double]$it.x2
        y2      = [double]$it.y2
      }
    }

    # Merge related artwork and its labels; keep separate text columns independent.
    $merged = $true
    while ($merged -and $clusters.Count -gt 1) {
      $merged = $false
      for ($i = 0; $i -lt $clusters.Count; $i++) {
        for ($j = $i + 1; $j -lt $clusters.Count; $j++) {
          $a = $clusters[$i]
          $b = $clusters[$j]
          # A group authored in PowerPoint already defines a complete unit.
          if ($a.kinds -contains 'group' -or $b.kinds -contains 'group') { continue }
          $pad = 6.0
          $overlapX = ($a.x1 - $pad -le $b.x2) -and ($a.x2 + $pad -ge $b.x1)
          $overlapY = ($a.y1 - $pad -le $b.y2) -and ($a.y2 + $pad -ge $b.y1)
          if ($overlapX -and $overlapY) {
            # Do not merge two large separate text blocks unless one contains most of the other
            $interW = [Math]::Max(0.0, [Math]::Min($a.x2, $b.x2) - [Math]::Max($a.x1, $b.x1))
            $interH = [Math]::Max(0.0, [Math]::Min($a.y2, $b.y2) - [Math]::Max($a.y1, $b.y1))
            $interArea = $interW * $interH
            $areaA = [Math]::Max(1.0, ($a.x2 - $a.x1) * ($a.y2 - $a.y1))
            $areaB = [Math]::Max(1.0, ($b.x2 - $b.x1) * ($b.y2 - $b.y1))
            $minRatio = $interArea / [Math]::Min($areaA, $areaB)
            $bothPureText = ($a.texts.Count -gt 0 -and $b.texts.Count -gt 0 -and ($a.kinds -notcontains 'image') -and ($b.kinds -notcontains 'image') -and ($a.kinds -notcontains 'shape') -and ($b.kinds -notcontains 'shape'))
            if ($bothPureText -and $minRatio -lt 0.35) { continue }

            # A contained icon/label belongs to its illustration. Mere bbox overlap does not.
            $smallDetail = [Math]::Min($areaA, $areaB) -lt ($sw * $sh * 0.025)
            if ($minRatio -lt 0.60 -and -not ($smallDetail -and $minRatio -ge 0.15)) { continue }

            # Allow an illustration to remain cohesive without swallowing the whole slide.
            $mergedW = [Math]::Max($a.x2, $b.x2) - [Math]::Min($a.x1, $b.x1)
            $mergedH = [Math]::Max($a.y2, $b.y2) - [Math]::Min($a.y1, $b.y1)
            if (($mergedW * $mergedH) -gt ($sw * $sh * 0.65)) { continue }

            $a.indices = $a.indices + $b.indices
            $a.shapes  = $a.shapes + $b.shapes
            $a.kinds   = $a.kinds + $b.kinds
            $a.texts   = $a.texts + $b.texts
            $a.x1      = [Math]::Min($a.x1, $b.x1)
            $a.y1      = [Math]::Min($a.y1, $b.y1)
            $a.x2      = [Math]::Max($a.x2, $b.x2)
            $a.y2      = [Math]::Max($a.y2, $b.y2)

            $nextList = @()
            for ($k = 0; $k -lt $clusters.Count; $k++) {
              if ($k -ne $j) { $nextList += $clusters[$k] }
            }
            $clusters = $nextList
            $merged = $true
            break
          }
        }
        if ($merged) { break }
      }
    }

    $exportedShapes = @()
    $elIdx = 0

    # A transparent slide-sized anchor retains native pixel coordinates, including text overhang.
    # Export dimensions are points at 96 DPI; 0.75 converts the desired pixel dimensions.
    $anchor = $slide.Shapes.AddShape(1, 0, 0, $sw, $sh)
    $anchor.Fill.Visible = 0
    $anchor.Line.Visible = 0
    # ZOrderPosition can include nested group members and is not a Shapes.Range index.
    $anchorIdx = [int]$slide.Shapes.Count
    $exportW = [int][Math]::Round($w * 0.75)
    $exportH = [int][Math]::Round($h * 0.75)

    foreach ($c in ($clusters | Sort-Object { ($_.indices | Measure-Object -Minimum).Minimum })) {
      try {
        $elIdx++
        $elName = "slide_" + $num + "_el_" + $elIdx.ToString("D2") + ".png"
        $elPath = Join-Path $outDir $elName

        $rangeIndices = [int[]](@($c.indices) + @($anchorIdx))
        $slide.Shapes.Range($rangeIndices).Export($elPath, 2, $exportW, $exportH, 1)

        if (Test-Path $elPath) {
          $canvasElX = [int][Math]::Round($c.x1 * $sx)
          $canvasElY = [int][Math]::Round($c.y1 * $sy)
          $canvasElW = [int][Math]::Max(1, [Math]::Round(($c.x2 - $c.x1) * $sx))
          $canvasElH = [int][Math]::Max(1, [Math]::Round(($c.y2 - $c.y1) * $sy))

          $joinedTxt = ($c.texts -join " ").Trim()
          $cKind = "shape"
          if ($c.kinds -contains "title") { $cKind = "title" }
          elseif ($c.kinds -contains "subtitle") { $cKind = "subtitle" }
          elseif ($c.kinds -contains "image") { $cKind = "image" }
          elseif ($c.kinds -contains "table") { $cKind = "table" }
          elseif ($joinedTxt.Length -gt 0) { $cKind = "text" }

          $shortLabel = if ($joinedTxt.Length -gt 48) { $joinedTxt.Substring(0, 48) + "..." } elseif ($joinedTxt.Length -gt 0) { $joinedTxt } else { $cKind + " " + $elIdx }

          $exportedShapes += [PSCustomObject]@{
            file  = $elName
            indices = $c.indices
            kind  = $cKind
            label = $shortLabel
            x     = $canvasElX
            y     = $canvasElY
            w     = $canvasElW
            h     = $canvasElH
          }

          foreach ($shRef in $c.shapes) {
            try { $shRef.Visible = 0; $hiddenShapes += $shRef } catch {}
          }
        }
      } catch {}
    }

    $anchor.Delete()

    $bgName = "slide_" + $num + "_bg.png"
    $bgPath = Join-Path $outDir $bgName
    $slide.Export($bgPath, "PNG", $w, $h)

    # Native cumulative frames retain exact z-order and font rasterization for complex artwork.
    # They provide a faithful reveal animation if independent transparent layers differ.
    $buildIdx = 0
    foreach ($item in $exportedShapes) {
      $buildIdx++
      foreach ($shapeIndex in $item.indices) {
        $slide.Shapes.Item([int]$shapeIndex).Visible = -1
      }
      $buildFile = "slide_" + $num + "_build_" + $buildIdx.ToString("D2") + ".png"
      $slide.Export((Join-Path $outDir $buildFile), "PNG", $w, $h)
      $item | Add-Member -NotePropertyName buildFile -NotePropertyValue $buildFile
    }

    foreach ($hs in $hiddenShapes) {
      try { $hs.Visible = -1 } catch {}
    }

    $manifest += [PSCustomObject]@{
      index    = $idx
      bgFile   = $bgName
      missingFonts = $missingFonts
      elements = $exportedShapes
    }
  }

  $manifest | ConvertTo-Json -Depth 6 | Set-Content -Path $manifestPath -Encoding UTF8
} finally {
  if ($pres -ne $null) {
    try { $pres.Saved = -1 } catch {}
    try { $pres.Close() } catch {}
    [System.Runtime.Interopservices.Marshal]::ReleaseComObject($pres) | Out-Null
  }
  if ($ppt -ne $null) {
    try {
      if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
    } catch {}
    [System.Runtime.Interopservices.Marshal]::ReleaseComObject($ppt) | Out-Null
  }
  [GC]::Collect()
  [GC]::WaitForPendingFinalizers()
}
`;

  try {
    fs.writeFileSync(scriptPath, psScript, 'utf8');
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        path.resolve(pptxPath),
        tmpDir,
        String(width),
        String(height),
        manifestPath,
        requestedSlides.join(','),
        motionPreset === 'none' ? 'flat' : 'layers',
      ],
      { timeout: 240000 }
    );

    const exported = fs
      .readdirSync(tmpDir)
      .filter((f) => /^slide_\d+\.png$/i.test(f))
      .sort();

    if (exported.length < requestedSlides.length) {
      return { ok: false, sceneMetaMap };
    }

    for (const index of requestedSlides) {
      const destName = `slide_${padSlideNumber(index)}.png`;
      fs.copyFileSync(path.resolve(tmpDir, destName), resolveSafePath(slidesDir, destName));
    }

    // Copy per-shape transparent PNG layers & generate SlideScene JSONs
    if (fs.existsSync(manifestPath)) {
      const rawJson = fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, '');
      const parsed = JSON.parse(rawJson);
      const manifestSlides: PptLayerManifestSlide[] = Array.isArray(parsed) ? parsed : [parsed];

      for (const ms of manifestSlides) {
        if (!ms || !ms.index) continue;
        const bgSrc = path.resolve(tmpDir, ms.bgFile);
        if (fs.existsSync(bgSrc)) {
          fs.copyFileSync(bgSrc, resolveSafePath(slidesDir, ms.bgFile));
        }

        const rawEls = Array.isArray(ms.elements) ? ms.elements : ms.elements ? [ms.elements] : [];
        const sceneElements: SlideSceneElement[] = [];

        for (let k = 0; k < rawEls.length; k++) {
          const item = rawEls[k];
          if (!item?.file) continue;
          const elSrc = path.resolve(tmpDir, item.file);
          if (!fs.existsSync(elSrc)) continue;
          fs.copyFileSync(elSrc, resolveSafePath(slidesDir, item.file));

          sceneElements.push({
            id: `el_${k + 1}`,
            kind: item.kind || 'shape',
            label: item.label || `Thực thể ${k + 1}`,
            bbox: { x: item.x, y: item.y, w: item.w, h: item.h },
            svgMarkup: '',
            imageFile: item.file,
            imageBounds: { x: 0, y: 0, w: width, h: height },
            animation: {
              entrance: 'fadeUp',
              delay: 0,
              duration: 0.55,
              idleMotion: 'none',
            },
          });
        }

        const choreographed = autoChoreographElements(
          sceneElements,
          5.0,
          motionPreset,
          width
        );

        const sceneFile = `slide_${padSlideNumber(ms.index)}.scene.json`;
        let scene: SlideScene = {
          width,
          height,
          defsSvg: '',
          backgroundSvg: '',
          backgroundImageFile: ms.bgFile,
          renderSource: 'powerpoint-layers',
          renderVersion: motionPreset === 'none' ? undefined : NATIVE_RENDER_VERSION,
          missingFonts: ms.missingFonts || [],
          elements: choreographed,
          choreographedBy: 'auto',
        };
        const difference = measureNativeSceneDifference(scene, slidesDir, `slide_${padSlideNumber(ms.index)}.png`);
        if (!difference.accepted) {
          console.warn(`[PowerPoint Layers] Slide ${ms.index}: layer mismatch`, difference);
          const builds = rawEls.flatMap((item) => {
            const sourceElement = sceneElements.find((el) => el.imageFile === item.file);
            if (!sourceElement) return [];
            if (!item.buildFile || !fs.existsSync(path.resolve(tmpDir, item.buildFile))) return [];
            fs.copyFileSync(path.resolve(tmpDir, item.buildFile), resolveSafePath(slidesDir, item.buildFile));
            return [{
              ...sourceElement,
              imageFile: item.buildFile,
              nativeBuild: true,
            }];
          });
          scene.elements = autoChoreographElements(builds, 5.0, motionPreset, width);
          if (!builds.length || !measureNativeSceneDifference(scene, slidesDir, `slide_${padSlideNumber(ms.index)}.png`).accepted) {
            scene = preserveNativeSlide(scene, `slide_${padSlideNumber(ms.index)}.png`);
          }
        }
        fs.writeFileSync(resolveSafePath(slidesDir, sceneFile), JSON.stringify(scene), 'utf8');
        sceneMetaMap.set(ms.index, { sceneFile, elementCount: scene.elements.length });
      }
    }

    return { ok: true, sceneMetaMap };
  } catch (err) {
    console.warn('PowerPoint COM render fallback triggered:', err);
    return { ok: false, sceneMetaMap };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function tryRenderWithLibreOffice(
  pptxPath: string,
  slidesDir: string,
  expectedCount: number
): Promise<boolean> {
  const loCmd = await detectCommand(['soffice', 'libreoffice']);
  if (!loCmd) return false;

  const tmpDir = path.resolve(slidesDir, `_lo_tmp_${Date.now()}`);
  fs.mkdirSync(tmpDir, { recursive: true });
  try {
    await execFileAsync(
      loCmd,
      ['--headless', '--nologo', '--nofirststartwizard', '--convert-to', 'pdf', '--outdir', tmpDir, pptxPath],
      { timeout: 120000 }
    );

    const pdfs = fs.readdirSync(tmpDir).filter((f) => f.toLowerCase().endsWith('.pdf'));
    if (pdfs.length === 0) return false;

    const pdfPath = path.resolve(tmpDir, pdfs[0]);
    const rendered = await renderPdfToPngs(pdfPath, slidesDir, expectedCount);
    return rendered.length >= expectedCount;
  } catch (err) {
    console.warn('LibreOffice render fallback triggered:', err);
    return false;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function reRenderExistingProjectSlides(projectId: string): Promise<ProjectData | null> {
  const project = loadProject(projectId);
  if (!project) return null;
  const projectDir = getProjectDir(projectId);
  const slidesDir = getSlidesDir(projectId);
  const pptxPath = resolveSafePath(projectDir, project.editedSourceFile || 'source.pptx');
  if (!fs.existsSync(pptxPath)) return project;

  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const presEntry = zip.file('ppt/presentation.xml');
  if (!presEntry) return project;

  const presParsed = xmlParser.parse(await presEntry.async('string'));
  const presRels = await readRels(zip, 'ppt/presentation.xml');
  const sldSz = presParsed?.['p:presentation']?.['p:sldSz'];
  const slideEmuW = safeNum(sldSz?.['@_cx'], 12192000);
  const slideEmuH = safeNum(sldSz?.['@_cy'], 6858000);

  const sldIds = toArray(presParsed?.['p:presentation']?.['p:sldIdLst']?.['p:sldId']);
  const slidePaths: string[] = [];
  for (const sldId of sldIds) {
    const rId = sldId?.['@_r:id'];
    if (!rId || !presRels[rId]) continue;
    const target = resolveZipTarget('ppt/presentation.xml', presRels[rId].target);
    if (zip.file(target)) slidePaths.push(target);
  }

  const themeEntry = zip.file('ppt/theme/theme1.xml');
  const theme = resolveThemeColors(themeEntry ? await themeEntry.async('string') : null);
  const now = Date.now();

  for (const slide of project.slides) {
    const slidePath = slidePaths[slide.index - 1];
    if (!slidePath || slide.visualOverride) continue;
    const slideXml = await zip.file(slidePath)!.async('string');
    const slideRels = await readRels(zip, slidePath);
    const outName = `slide_${padSlideNumber(slide.index)}.png`;
    await renderSlideOoxmlToPng({
      zip,
      slidePath,
      slideXml,
      slideRels,
      slideEmuW,
      slideEmuH,
      canvasW: project.slideWidth,
      canvasH: project.slideHeight,
      theme,
      slideIndex: slide.index,
      outputPath: resolveSafePath(slidesDir, outName),
    });
    slide.imageFile = outName;
    slide.imageUpdatedAt = now;
  }

  saveProject(project);
  return project;
}

export async function importPptxFile(
  pptxBuffer: Buffer,
  originalFileName: string,
  onProgress?: (percent: number, message: string) => void,
  motionPreset: MotionPreset = 'none'
): Promise<ProjectData> {
  onProgress?.(5, 'Đang giải nén cấu trúc file PPTX...');
  const zip = await JSZip.loadAsync(pptxBuffer);

  const presEntry = zip.file('ppt/presentation.xml');
  if (!presEntry) {
    throw new Error('File tải lên không phải là file PowerPoint (.pptx) hợp lệ.');
  }

  const presXml = await presEntry.async('string');
  const presParsed = xmlParser.parse(presXml);
  const presRels = await readRels(zip, 'ppt/presentation.xml');

  const sldSz = presParsed?.['p:presentation']?.['p:sldSz'];
  const slideEmuW = safeNum(sldSz?.['@_cx'], 12192000);
  const slideEmuH = safeNum(sldSz?.['@_cy'], 6858000);
  const aspect = slideEmuW / Math.max(1, slideEmuH);

  const canvasW = 1920;
  const canvasH = Math.max(360, Math.round(canvasW / aspect / 2) * 2);

  const sldIds = toArray(presParsed?.['p:presentation']?.['p:sldIdLst']?.['p:sldId']);
  const slidePaths: string[] = [];

  for (const sldId of sldIds) {
    const rId = sldId?.['@_r:id'];
    if (!rId || !presRels[rId]) continue;
    const target = resolveZipTarget('ppt/presentation.xml', presRels[rId].target);
    if (zip.file(target)) {
      slidePaths.push(target);
    }
  }

  if (slidePaths.length === 0) {
    throw new Error('Không tìm thấy slide nào trong file PowerPoint này.');
  }

  const themeEntry = zip.file('ppt/theme/theme1.xml');
  const themeXml = themeEntry ? await themeEntry.async('string') : null;
  const theme = resolveThemeColors(themeXml);

  const projectId = `proj_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  ensureProjectDirs(projectId);
  const projectDir = getProjectDir(projectId);
  const slidesDir = getSlidesDir(projectId);

  const savedPptxPath = resolveSafePath(projectDir, 'source.pptx');
  fs.writeFileSync(savedPptxPath, pptxBuffer);

  onProgress?.(20, `Đã tìm thấy ${slidePaths.length} slide. Đang trích xuất Speaker Notes...`);

  const slidesMeta: {
    index: number;
    slidePath: string;
    slideXml: string;
    slideRels: RelMap;
    title: string;
    notes: string;
  }[] = [];

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideXml = await zip.file(slidePath)!.async('string');
    const slideRels = await readRels(zip, slidePath);

    let notes = '';
    for (const rel of Object.values(slideRels)) {
      if (rel.type.endsWith('/notesSlide')) {
        const notesPath = resolveZipTarget(slidePath, rel.target);
        const notesFile = zip.file(notesPath);
        if (notesFile) {
          const notesXml = await notesFile.async('string');
          notes = extractSpeakerNotesFromNotesXml(notesXml);
        }
        break;
      }
    }

    const title = extractSlideTitle(slideXml) || `Slide ${i + 1}`;
    slidesMeta.push({
      index: i + 1,
      slidePath,
      slideXml,
      slideRels,
      title,
      notes,
    });
  }

  onProgress?.(32, 'Đang kiểm tra & tự động cài đặt font chữ còn thiếu...');
  await ensurePptxFontsInstalled(zip);

  onProgress?.(38, 'Đang kết xuất hình ảnh độ phân giải cao cho từng slide...');

  let renderEngine: RenderEngine = 'ooxml';
  let sceneMetaMap = new Map<number, { sceneFile: string; elementCount: number }>();

  const pptResult = await tryRenderWithPowerPoint(
    savedPptxPath,
    slidesDir,
    slidesMeta.length,
    canvasW,
    canvasH,
    motionPreset
  );

  if (pptResult.ok) {
    renderEngine = 'powerpoint';
    sceneMetaMap = pptResult.sceneMetaMap;
    onProgress?.(94, 'Đã kết xuất slide bằng PowerPoint.');
  } else {
    const libreOfficeWorked = await tryRenderWithLibreOffice(savedPptxPath, slidesDir, slidesMeta.length);

    if (libreOfficeWorked) {
      renderEngine = 'libreoffice';
      onProgress?.(94, 'Đã kết xuất toàn bộ slide bằng LibreOffice.');
    } else {
      for (let i = 0; i < slidesMeta.length; i++) {
        const sm = slidesMeta[i];
        const imageFile = `slide_${padSlideNumber(sm.index)}.png`;
        const sceneFile = `slide_${padSlideNumber(sm.index)}.scene.json`;
        const outPath = resolveSafePath(slidesDir, imageFile);
        const sceneOutPath = resolveSafePath(slidesDir, sceneFile);
        const scene = await renderSlideOoxmlToPng({
          zip,
          slidePath: sm.slidePath,
          slideXml: sm.slideXml,
          slideRels: sm.slideRels,
          slideEmuW,
          slideEmuH,
          canvasW,
          canvasH,
          theme,
          slideIndex: sm.index,
          outputPath: outPath,
          sceneOutputPath: sceneOutPath,
          motionPreset,
          estimatedDuration: DEFAULT_VIDEO_SETTINGS.silentSlideDuration,
        });
        if (scene) {
          sceneMetaMap.set(sm.index, { sceneFile, elementCount: scene.elements.length });
        }
        const pct = 35 + Math.round(((i + 1) / slidesMeta.length) * 58);
        onProgress?.(pct, `Đang kết xuất slide ${i + 1}/${slidesMeta.length}...`);
      }
    }
  }

  const now = Date.now();
  const slides: SlideItem[] = slidesMeta.map((sm) => {
    const sMeta = sceneMetaMap.get(sm.index);
    return {
      id: `slide_${padSlideNumber(sm.index)}`,
      index: sm.index,
      title: sm.title,
      imageFile: `slide_${padSlideNumber(sm.index)}.png`,
      imageUpdatedAt: now,
      hasPowerPointAnimation: /<p:timing(?:\s|>)/.test(sm.slideXml) && /<p:spTgt(?:\s|>)/.test(sm.slideXml),
      sceneFile: sMeta?.sceneFile,
      sceneElementCount: sMeta?.elementCount,
      motionChoreographedBy: sMeta ? 'auto' : undefined,
      originalNotes: sm.notes,
      notes: sm.notes,
      useCustomVoice: false,
      audioStatus: 'idle',
    };
  });

  const cleanName = originalFileName.replace(/\.pptx$/i, '').trim() || 'Bài thuyết trình';
  const project: ProjectData = {
    id: projectId,
    name: cleanName,
    originalFileName,
    createdAt: now,
    updatedAt: now,
    slideWidth: canvasW,
    slideHeight: canvasH,
    renderEngine,
    globalVoice: { ...DEFAULT_VOICE_CONFIG },
    videoSettings: { ...DEFAULT_VIDEO_SETTINGS, motionPreset },
    slides,
  };

  saveProject(project);
  onProgress?.(100, 'Hoàn tất phân tích file PowerPoint.');
  return project;
}

/**
 * Backfills per-element `.scene.json` files from `source.pptx` for projects
 * that were imported before element-level animation support was added.
 */
/** Render a changed slide from a separate PPTX copy; original project assets stay available. */
export async function renderEditedSlide(project: ProjectData, pptxPath: string, outputDir: string, slideIndex: number): Promise<{ engine: RenderEngine; scene: SlideScene | null }> {
  const native = await tryRenderWithPowerPoint(pptxPath, outputDir, Math.max(...project.slides.map(slide => slide.index)), project.slideWidth, project.slideHeight, project.videoSettings.motionPreset || 'smooth', [slideIndex]);
  const prefix = 'slide_' + padSlideNumber(slideIndex);
  if (native.ok) {
    const scenePath = resolveSafePath(outputDir, prefix + '.scene.json');
    return { engine: 'powerpoint', scene: fs.existsSync(scenePath) ? JSON.parse(fs.readFileSync(scenePath, 'utf8')) : null };
  }
  const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath));
  const entry = zip.file('ppt/presentation.xml');
  if (!entry) throw new Error('PPTX không hợp lệ.');
  const parsed = xmlParser.parse(await entry.async('string'));
  const relationships = await readRels(zip, 'ppt/presentation.xml');
  const slideIds = toArray(parsed?.['p:presentation']?.['p:sldIdLst']?.['p:sldId']);
  const relation = relationships[slideIds[slideIndex - 1]?.['@_r:id']];
  if (!relation) throw new Error('Không tìm thấy slide.');
  const slidePath = resolveZipTarget('ppt/presentation.xml', relation.target);
  const slideEntry = zip.file(slidePath);
  if (!slideEntry) throw new Error('Thiếu dữ liệu slide.');
  const size = parsed?.['p:presentation']?.['p:sldSz'];
  const theme = await zip.file('ppt/theme/theme1.xml')?.async('string');
  const scene = await renderSlideOoxmlToPng({ zip, slidePath, slideXml: await slideEntry.async('string'), slideRels: await readRels(zip, slidePath), slideEmuW: safeNum(size?.['@_cx'], 12192000), slideEmuH: safeNum(size?.['@_cy'], 6858000), canvasW: project.slideWidth, canvasH: project.slideHeight, theme: resolveThemeColors(theme || null), slideIndex, outputPath: resolveSafePath(outputDir, prefix + '.png'), sceneOutputPath: resolveSafePath(outputDir, prefix + '.scene.json'), motionPreset: project.videoSettings.motionPreset });
  return { engine: 'ooxml', scene };
}

export async function ensureProjectScenes(project: ProjectData, preset = project.videoSettings.motionPreset || 'smooth'): Promise<ProjectData> {
  if (preset === 'none') return project;
  // Live text is stored as exact browser-rendered layers. Never replace those layers
  // with a native render of the older PPTX copy.
  if (project.slides.some(s => s.textEditor?.snapshotFiles)) return project;
  const slidesDir = getSlidesDir(project.id);
  const sourcePptxPath = resolveSafePath(getProjectDir(project.id), project.editedSourceFile || 'source.pptx');

  // Auto-upgrade OOXML or flat-PowerPoint projects to PowerPoint transparent per-shape PNG layers
  const nativeCandidates = project.slides.filter(s => !s.visualOverride);
  const hasPptLayers = nativeCandidates.every((s) => {
    if (!s.sceneFile) return false;
    const p = resolveSafePath(slidesDir, s.sceneFile);
    if (!fs.existsSync(p)) return false;
    try {
      const parsed = JSON.parse(fs.readFileSync(p, 'utf8')) as SlideScene;
      return parsed.renderSource === 'powerpoint-layers' && parsed.renderVersion === NATIVE_RENDER_VERSION;
    } catch {
      return false;
    }
  });

  if (
    nativeCandidates.length > 0 && !hasPptLayers &&
    (project.renderEngine === 'ooxml' || project.renderEngine === 'powerpoint') &&
    findWindowsPowerPointExe() &&
    fs.existsSync(sourcePptxPath)
  ) {
    const pptResult = await tryRenderWithPowerPoint(
      sourcePptxPath,
      slidesDir,
      Math.max(...project.slides.map(slide => slide.index)),
      project.slideWidth || 1920,
      project.slideHeight || 1080,
      preset,
      nativeCandidates.map(s => s.index)
    );
    if (pptResult.ok) {
      const now = Date.now();
      project.renderEngine = 'powerpoint';
      for (const slide of nativeCandidates) {
        const sMeta = pptResult.sceneMetaMap.get(slide.index);
        slide.imageUpdatedAt = now;
        slide.sceneFile = sMeta?.sceneFile;
        slide.sceneElementCount = sMeta?.elementCount;
        slide.motionChoreographedBy = sMeta ? 'auto' : undefined;
      }
      saveProject(project);
      console.log(
        `[PowerPoint Layers] Auto-upgraded ${project.slides.length} slides with transparent per-shape PNG layers for ${project.id}.`
      );
      return project;
    }
  }

  if (project.renderEngine !== 'ooxml') {
    return project;
  }

  const needsExtraction = project.slides.some(
    (s) => !s.visualOverride && (!s.sceneFile || !fs.existsSync(resolveSafePath(slidesDir, s.sceneFile)))
  );
  if (!needsExtraction) return project;
  if (!fs.existsSync(sourcePptxPath)) return project;

  const zip = await JSZip.loadAsync(fs.readFileSync(sourcePptxPath));
  const presEntry = zip.file('ppt/presentation.xml');
  if (!presEntry) return project;

  const presXml = await presEntry.async('string');
  const presParsed = xmlParser.parse(presXml);
  const presRels = await readRels(zip, 'ppt/presentation.xml');

  const sldSz = presParsed?.['p:presentation']?.['p:sldSz'];
  const slideEmuW = safeNum(sldSz?.['@_cx'], 12192000);
  const slideEmuH = safeNum(sldSz?.['@_cy'], 6858000);

  const sldIds = toArray(presParsed?.['p:presentation']?.['p:sldIdLst']?.['p:sldId']);
  const slidePaths: string[] = [];
  for (const sldId of sldIds) {
    const rId = sldId?.['@_r:id'];
    if (!rId || !presRels[rId]) continue;
    const target = resolveZipTarget('ppt/presentation.xml', presRels[rId].target);
    if (zip.file(target)) slidePaths.push(target);
  }

  const themeEntry = zip.file('ppt/theme/theme1.xml');
  const themeXml = themeEntry ? await themeEntry.async('string') : null;
  const theme = resolveThemeColors(themeXml);
  let updated = false;
  for (const slide of project.slides) {
    const slidePath = slidePaths[slide.index - 1];
    if (!slidePath || slide.visualOverride) continue;
    const sceneFile = `slide_${padSlideNumber(slide.index)}.scene.json`;
    const sceneOutPath = resolveSafePath(slidesDir, sceneFile);
    if (slide.sceneFile && fs.existsSync(sceneOutPath)) continue;

    const slideXml = await zip.file(slidePath)!.async('string');
    const slideRels = await readRels(zip, slidePath);
    const outPath = resolveSafePath(slidesDir, slide.imageFile);

    try {
      const scene = await renderSlideOoxmlToPng({
        zip,
        slidePath,
        slideXml,
        slideRels,
        slideEmuW,
        slideEmuH,
        canvasW: project.slideWidth,
        canvasH: project.slideHeight,
        theme,
        slideIndex: slide.index,
        outputPath: outPath,
        sceneOutputPath: sceneOutPath,
        skipPngRender: true,
        motionPreset: preset,
        estimatedDuration: slide.audioDuration
          ? project.videoSettings.preDelay + slide.audioDuration + project.videoSettings.postDelay
          : project.videoSettings.silentSlideDuration,
      });
      if (scene) {
        slide.sceneFile = sceneFile;
        slide.sceneElementCount = scene.elements.length;
        slide.motionChoreographedBy = 'auto';
        updated = true;
      }
    } catch (err) {
      console.warn(`ensureProjectScenes failed for slide ${slide.index}:`, err);
    }
  }

  if (updated) {
    saveProject(project);
  }
  return project;
}
