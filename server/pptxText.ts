import path from 'node:path';
import JSZip from 'jszip';
import { XMLParser, XMLBuilder } from 'fast-xml-parser';
import type { EditableTextBox, TextBoxEdit } from '../src/types/project.ts';

type Node = Record<string, any>;
const parser = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '@_', trimValues: false, parseTagValue: false });
const builder = new XMLBuilder({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: '@_', suppressEmptyNode: true });
const tag = (node: Node) => Object.keys(node).find(key => key !== ':@' && key !== '#text') || '';
const kids = (node?: Node): Node[] => node && Array.isArray(node[tag(node)]) ? node[tag(node)] : [];
const child = (node: Node | undefined, key: string) => kids(node).find(n => tag(n) === key);
const attrs = (node?: Node): Record<string, any> => node?.[':@'] || {};
const num = (n: unknown, fallback = 0) => Number.isFinite(Number(n)) ? Number(n) : fallback;
function all(nodes: Node[], key: string): Node[] { return nodes.flatMap(n => [...(tag(n) === key ? [n] : []), ...all(kids(n), key)]); }
function ensure(parent: Node, key: string): Node { let n = child(parent, key); if (!n) { n = { [key]: [] }; kids(parent).push(n); } return n; }
function setAttrs(node: Node, patch: Record<string, any>) { node[':@'] = { ...attrs(node), ...patch }; }
function textContent(body: Node): string {
  return kids(body).filter(n => tag(n) === 'a:p').map(p => kids(p).map(n => {
    if (tag(n) === 'a:br') return '\n';
    if (tag(n) === 'a:r' || tag(n) === 'a:fld') return kids(child(n, 'a:t')).map(t => t['#text'] ?? '').join('');
    return '';
  }).join('')).join('\n');
}
const resolvePart = (base: string, target: string) => target.startsWith('/') ? target.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(base), target));
async function rels(zip: JSZip, part: string) {
  const name = path.posix.join(path.posix.dirname(part), '_rels', path.posix.basename(part) + '.rels');
  const xml = await zip.file(name)?.async('string');
  return xml ? all(parser.parse(xml), 'Relationship').map(n => attrs(n)) : [];
}
async function context(zip: JSZip, slideIndex: number) {
  const xml = await zip.file('ppt/presentation.xml')?.async('string');
  if (!xml) throw new Error('PPTX không có cấu trúc trình chiếu.');
  const presentation = parser.parse(xml) as Node[];
  const id = attrs(all(presentation, 'p:sldId')[slideIndex - 1])['@_r:id'];
  const relation = (await rels(zip, 'ppt/presentation.xml')).find(r => r['@_Id'] === id);
  if (!relation) throw new Error('Không tìm thấy slide trong PPTX.');
  const slidePath = resolvePart('ppt/presentation.xml', relation['@_Target']);
  const slideXml = await zip.file(slidePath)?.async('string');
  if (!slideXml) throw new Error('Thiếu nội dung slide.');
  const related = await rels(zip, slidePath);
  const layout = related.find(r => String(r['@_Type']).endsWith('/slideLayout'));
  const layoutPath = layout ? resolvePart(slidePath, layout['@_Target']) : '';
  const layoutXml = layoutPath ? await zip.file(layoutPath)?.async('string') : undefined;
  const layoutRels = layoutPath ? await rels(zip, layoutPath) : [];
  const master = layoutRels.find(r => String(r['@_Type']).endsWith('/slideMaster'));
  const masterXml = master ? await zip.file(resolvePart(layoutPath, master['@_Target']))?.async('string') : undefined;
  const themeXml = await zip.file('ppt/theme/theme1.xml')?.async('string');
  const size = attrs(all(presentation, 'p:sldSz')[0]);
  return { slidePath, doc: parser.parse(slideXml) as Node[], layout: layoutXml ? parser.parse(layoutXml) as Node[] : [], master: masterXml ? parser.parse(masterXml) as Node[] : [], theme: themeXml ? parser.parse(themeXml) as Node[] : [], w: num(size['@_cx'], 12192000), h: num(size['@_cy'], 6858000) };
}
interface Located { box: EditableTextBox; node: Node; xfrm: Node; sx: number; sy: number }
function locate(ctx: Awaited<ReturnType<typeof context>>, width: number, height: number): Located[] {
  const result: Located[] = [];
  const themedFont = (value: string) => {
    if (!value.startsWith('+')) return value;
    const family = all(ctx.theme, value.startsWith('+mj') ? 'a:majorFont' : 'a:minorFont')[0];
    return attrs(child(family, 'a:latin'))['@_typeface'] || 'Arial';
  };
  const inherited = (shape: Node) => {
    const ph = all([shape], 'p:ph')[0];
    if (!ph) return [];
    return [...all(ctx.layout, 'p:sp'), ...all(ctx.master, 'p:sp')].filter(s => {
      const other = all([s], 'p:ph')[0];
      return other && (attrs(ph)['@_idx'] !== undefined ? attrs(other)['@_idx'] === attrs(ph)['@_idx'] : attrs(other)['@_type'] === attrs(ph)['@_type']);
    });
  };
  function visit(nodes: Node[], matrix: { sx: number; sy: number; tx: number; ty: number }) {
    for (const node of nodes) {
      if (tag(node) === 'p:grpSp') {
        const xf = child(child(node, 'p:grpSpPr'), 'a:xfrm');
        const off = attrs(child(xf, 'a:off')), ext = attrs(child(xf, 'a:ext'));
        const chOff = attrs(child(xf, 'a:chOff')), chExt = attrs(child(xf, 'a:chExt'));
        const sx = num(ext['@_cx'], 1) / Math.max(1, num(chExt['@_cx'], num(ext['@_cx'], 1)));
        const sy = num(ext['@_cy'], 1) / Math.max(1, num(chExt['@_cy'], num(ext['@_cy'], 1)));
        visit(kids(node), { sx: matrix.sx * sx, sy: matrix.sy * sy, tx: matrix.tx + matrix.sx * (num(off['@_x']) - num(chOff['@_x']) * sx), ty: matrix.ty + matrix.sy * (num(off['@_y']) - num(chOff['@_y']) * sy) });
      } else if (tag(node) === 'p:sp') {
        const body = child(node, 'p:txBody');
        if (!body) continue;
        const text = textContent(body);
        if (!text.trim()) continue;
        const fallbacks = inherited(node);
        const xfrm = child(child(node, 'p:spPr'), 'a:xfrm') || fallbacks.map(f => child(child(f, 'p:spPr'), 'a:xfrm')).find(Boolean);
        if (!xfrm) continue;
        const off = attrs(child(xfrm, 'a:off')), ext = attrs(child(xfrm, 'a:ext'));
        const phType = attrs(all([node], 'p:ph')[0])['@_type'];
        const title = phType === 'title' || phType === 'ctrTitle';
        const masterStyle = child(all(ctx.master, 'p:txStyles')[0], title ? 'p:titleStyle' : phType === 'body' ? 'p:bodyStyle' : 'p:otherStyle');
        const props = [...all([body], 'a:rPr'), ...all([body], 'a:defRPr'), ...all([body], 'a:endParaRPr'), ...all(fallbacks, 'a:rPr'), ...all(fallbacks, 'a:defRPr'), ...all(fallbacks, 'a:endParaRPr'), ...all(masterStyle ? [masterStyle] : [], 'a:defRPr')];
        const attr = (key: string, defaultValue: any) => props.map(p => attrs(p)[key]).find(v => v !== undefined) ?? defaultValue;
        const latin = props.flatMap(p => all([p], 'a:latin'))[0];
        const fill = props.flatMap(p => all([p], 'a:solidFill'))[0];
        const rgb = child(fill, 'a:srgbClr'), scheme = child(fill, 'a:schemeClr');
        let color = attrs(rgb)['@_val'];
        if (!color && scheme) { const key = attrs(scheme)['@_val']; const themed = all(ctx.theme, `a:${({ tx1: 'dk1', bg1: 'lt1' } as any)[key] || key}`)[0]; color = attrs(child(themed, 'a:srgbClr'))['@_val'] || attrs(child(themed, 'a:sysClr'))['@_lastClr']; }
        const pPr = all([body], 'a:pPr')[0];
        const name = attrs(all([node], 'p:cNvPr')[0]);
        const bodyAttrs = attrs(child(body, 'a:bodyPr'));
        const spacing = child(pPr, 'a:lnSpc');
        const fontPoints = num(attr('@_sz', 2400)) / 100;
        const w = num(ext['@_cx']) * matrix.sx, h = num(ext['@_cy']) * matrix.sy;
        if (w <= 0 || h <= 0) continue;
        result.push({ node, xfrm, sx: matrix.sx, sy: matrix.sy, box: {
          id: String(name['@_id']), name: String(name['@_name'] || text.slice(0, 40)), text,
          bbox: { x: matrix.tx + num(off['@_x']) * matrix.sx, y: matrix.ty + num(off['@_y']) * matrix.sy, w, h },
          style: { fontFamily: themedFont(attrs(latin)['@_typeface'] || (title ? '+mj-lt' : '+mn-lt')), fontSize: num(attr('@_sz', 2400)) / 100, color: `#${color || '112D4E'}`, bold: ['1', 'true'].includes(String(attr('@_b', '0'))), italic: ['1', 'true'].includes(String(attr('@_i', '0'))), opacity: num(attrs(all(fill ? [fill] : [], 'a:alpha')[0])['@_val'], 100000) / 100000, wordWrap: attrs(child(body, 'a:bodyPr'))['@_wrap'] !== 'none', alignment: ({ ctr: 'center', r: 'right' } as const)[attrs(pPr)['@_algn'] as 'ctr' | 'r'] || 'left' },
          mixedStyle: new Set(all([body], 'a:rPr').map(p => JSON.stringify({ size: attrs(p)['@_sz'], bold: attrs(p)['@_b'], italic: attrs(p)['@_i'], family: attrs(child(p, 'a:latin'))['@_typeface'], fill: child(p, 'a:solidFill') }))).size > 1, edited: false,
          pointScale: 12700 * matrix.sy,
          insets: { left: num(bodyAttrs['@_lIns'], 91440) * matrix.sx, right: num(bodyAttrs['@_rIns'], 91440) * matrix.sx, top: num(bodyAttrs['@_tIns'], 45720) * matrix.sy, bottom: num(bodyAttrs['@_bIns'], 45720) * matrix.sy },
          lineHeight: child(spacing, 'a:spcPts') ? num(attrs(child(spacing, 'a:spcPts'))['@_val']) / 100 / fontPoints : num(attrs(child(spacing, 'a:spcPct'))['@_val'], 120000) / 100000,
          verticalAnchor: bodyAttrs['@_anchor'] === 'ctr' ? 'middle' : bodyAttrs['@_anchor'] === 'b' ? 'bottom' : 'top',
        } });
      } else visit(kids(node), matrix);
    }
  }
  visit(ctx.doc, { sx: width / ctx.w, sy: height / ctx.h, tx: 0, ty: 0 });
  return result;
}

export async function extractEditableTextBoxes(buffer: Buffer, index: number, width: number, height: number): Promise<EditableTextBox[]> {
  const zip = await JSZip.loadAsync(buffer);
  return locate(await context(zip, index), width, height).map(row => row.box);
}

export function validateTextBoxEdit(input: unknown): TextBoxEdit {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Thuộc tính chữ không hợp lệ.');
  const edit: TextBoxEdit = {};
  for (const [key, value] of Object.entries(input)) {
    if (key === 'text') { if (typeof value !== 'string' || value.length > 20000 || /[\u0000-\u0008\u000b\u000c]/.test(value)) throw new Error('Nội dung chữ không hợp lệ.'); edit.text = value; }
    else if (key === 'fontFamily') { if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\u0000-\u001f<>]/.test(value)) throw new Error('Tên font không hợp lệ.'); edit.fontFamily = value.trim(); }
    else if (key === 'color') { if (typeof value !== 'string' || !/^#[\da-f]{6}$/i.test(value)) throw new Error('Màu chữ không hợp lệ.'); edit.color = value.toUpperCase(); }
    else if (['fontSize', 'width', 'height', 'opacity', 'x', 'y'].includes(key)) { if (typeof value !== 'number' || !Number.isFinite(value) || value < (key === 'x' || key === 'y' ? -10000 : key === 'opacity' ? 0 : 1) || value > (key === 'opacity' ? 1 : key === 'fontSize' ? 400 : 10000)) throw new Error('Kích thước hoặc độ mờ không hợp lệ.'); (edit as any)[key] = value; }
    else if (['bold', 'italic', 'wordWrap'].includes(key)) { if (typeof value !== 'boolean') throw new Error('Kiểu chữ không hợp lệ.'); (edit as any)[key] = value; }
    else if (key === 'alignment') { if (!['left', 'center', 'right'].includes(String(value))) throw new Error('Căn lề không hợp lệ.'); edit.alignment = value as TextBoxEdit['alignment']; }
    else throw new Error(`Thuộc tính không được hỗ trợ: ${key}`);
  }
  return edit;
}

/** Patch DrawingML; preserve media, notes, untouched runs, theme and unrelated slides. */
export async function applyPptxTextEdits(buffer: Buffer, edits: Record<number, Record<string, TextBoxEdit>>, width: number, height: number): Promise<Buffer> {
  const zip = await JSZip.loadAsync(buffer);
  for (const [index, changes] of Object.entries(edits)) {
    if (!Object.keys(changes).length) continue;
    const ctx = await context(zip, Number(index));
    const rows = locate(ctx, width, height);
    for (const [id, raw] of Object.entries(changes)) {
      const edit = validateTextBoxEdit(raw);
      const row = rows.find(r => r.box.id === id);
      if (!row) throw new Error(`Không tìm thấy ô chữ ${id}.`);
      const body = child(row.node, 'p:txBody')!;
      if (edit.text !== undefined && edit.text !== row.box.text) {
        const firstP = child(body, 'a:p');
        const pPr = child(firstP, 'a:pPr');
        const rPr = all(kids(body), 'a:rPr')[0];
        body['p:txBody'] = [...kids(body).filter(n => tag(n) !== 'a:p'), ...edit.text.split(/\r\n|\r|\n/).map(line => ({ 'a:p': [ ...(pPr ? [structuredClone(pPr)] : []), { 'a:r': [...(rPr ? [structuredClone(rPr)] : []), { 'a:t': [{ '#text': line }] }] } ] }))];
      }
      for (const paragraph of kids(body).filter(n => tag(n) === 'a:p')) {
        const pPr = ensure(paragraph, 'a:pPr');
        // DrawingML requires paragraph properties before text runs.
        paragraph['a:p'] = [pPr, ...kids(paragraph).filter(n => n !== pPr)];
        if (edit.alignment) setAttrs(pPr, { '@_algn': { left: 'l', center: 'ctr', right: 'r' }[edit.alignment] });
        ensure(pPr, 'a:defRPr');
        for (const run of kids(paragraph).filter(n => ['a:r', 'a:fld', 'a:br'].includes(tag(n)))) {
          const rp = ensure(run, 'a:rPr');
          run[tag(run)] = [rp, ...kids(run).filter(n => n !== rp)];
        }
        for (const prop of [...all([paragraph], 'a:rPr'), ...all([paragraph], 'a:defRPr'), ...all([paragraph], 'a:endParaRPr')]) {
          if (edit.fontSize !== undefined) setAttrs(prop, { '@_sz': Math.round(edit.fontSize * 100) });
          if (edit.bold !== undefined) setAttrs(prop, { '@_b': edit.bold ? '1' : '0' });
          if (edit.italic !== undefined) setAttrs(prop, { '@_i': edit.italic ? '1' : '0' });
          if (edit.color !== undefined || edit.opacity !== undefined) {
            const solid = child(prop, 'a:solidFill');
            const existingColor = kids(solid)[0];
            const colorNode: Node = edit.color !== undefined ? { 'a:srgbClr': [], ':@': { '@_val': edit.color.slice(1) } } : existingColor ? structuredClone(existingColor) : { 'a:srgbClr': [], ':@': { '@_val': row.box.style.color.slice(1) } };
            if (edit.color !== undefined && edit.opacity === undefined && existingColor) for (const alpha of kids(existingColor).filter(n => ['a:alpha', 'a:alphaMod', 'a:alphaOff'].includes(tag(n)))) kids(colorNode).push(structuredClone(alpha));
            if (edit.opacity !== undefined) { colorNode[tag(colorNode)] = kids(colorNode).filter(n => tag(n) !== 'a:alpha'); kids(colorNode).push({ 'a:alpha': [], ':@': { '@_val': Math.round(edit.opacity * 100000) } }); }
            prop[tag(prop)] = kids(prop).filter(n => !['a:solidFill', 'a:gradFill', 'a:noFill', 'a:blipFill', 'a:pattFill', 'a:grpFill'].includes(tag(n)));
            kids(prop).unshift({ 'a:solidFill': [colorNode] });
          }
          if (edit.fontFamily !== undefined) for (const name of ['a:latin', 'a:ea', 'a:cs', 'a:sym']) setAttrs(ensure(prop, name), { '@_typeface': edit.fontFamily });
        }
      }
      const bodyPr = ensure(body, 'a:bodyPr');
      body['p:txBody'] = [bodyPr, ...kids(body).filter(n => n !== bodyPr)];
      if (edit.wordWrap !== undefined) setAttrs(bodyPr, { '@_wrap': edit.wordWrap ? 'square' : 'none' });
      bodyPr['a:bodyPr'] = kids(bodyPr).filter(n => !['a:spAutoFit', 'a:normAutofit', 'a:noAutofit'].includes(tag(n)));
      kids(bodyPr).push({ 'a:noAutofit': [] });
      if (edit.width !== undefined || edit.height !== undefined || edit.x !== undefined || edit.y !== undefined) {
        const spPr = ensure(row.node, 'p:spPr');
        let xf = child(spPr, 'a:xfrm');
        if (!xf) { xf = structuredClone(row.xfrm); kids(spPr).unshift(xf); }
        const ext = ensure(xf, 'a:ext'), off = ensure(xf, 'a:off');
        const oldX = num(attrs(off)['@_x']), oldY = num(attrs(off)['@_y']);
        if (edit.width !== undefined) { const newWidth = Math.round(edit.width / row.sx); if (edit.x === undefined) setAttrs(off, { '@_x': Math.round(oldX + (num(attrs(ext)['@_cx']) - newWidth) / 2) }); setAttrs(ext, { '@_cx': newWidth }); }
        if (edit.height !== undefined) setAttrs(ext, { '@_cy': Math.round(edit.height / row.sy) });
        if (edit.x !== undefined) setAttrs(off, { '@_x': Math.round(oldX + (edit.x - row.box.bbox.x) / row.sx) });
        if (edit.y !== undefined) setAttrs(off, { '@_y': Math.round(oldY + (edit.y - row.box.bbox.y) / row.sy) });
      }
    }
    zip.file(ctx.slidePath, builder.build(ctx.doc));
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 3 } });
}
