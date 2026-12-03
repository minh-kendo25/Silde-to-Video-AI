import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { XMLValidator } from 'fast-xml-parser';
import { applyPptxTextEdits, extractEditableTextBoxes, validateTextBoxEdit } from '../server/pptxText.ts';

async function fixture() {
  const zip = new JSZip();
  zip.file('ppt/presentation.xml', '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="999" r:id="r9"/></p:sldIdLst><p:sldSz cx="10000000" cy="5000000"/></p:presentation>');
  zip.file('ppt/_rels/presentation.xml.rels', '<Relationships><Relationship Id="r9" Type="test/slide" Target="/ppt/slides/slide9.xml"/></Relationships>');
  zip.file('ppt/slides/slide9.xml', `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:grpSp><p:grpSpPr><a:xfrm><a:off x="1000000" y="500000"/><a:ext cx="4000000" cy="2000000"/><a:chOff x="0" y="0"/><a:chExt cx="2000000" cy="1000000"/></a:xfrm></p:grpSpPr><p:sp><p:nvSpPr><p:cNvPr id="42" name="Grouped label"/></p:nvSpPr><p:spPr><a:xfrm><a:off x="100000" y="200000"/><a:ext cx="500000" cy="300000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr wrap="square"><a:spAutoFit/></a:bodyPr><a:p><a:pPr algn="ctr"/><a:r><a:rPr sz="2000" b="1"><a:solidFill><a:srgbClr val="112233"><a:alpha val="65000"/></a:srgbClr></a:solidFill><a:latin typeface="Inter"/></a:rPr><a:t>A &amp; B</a:t></a:r><a:r><a:rPr sz="1600" b="0"/><a:t> &lt;label&gt;</a:t></a:r></a:p></p:txBody></p:sp></p:grpSp></p:spTree></p:cSld></p:sld>`);
  zip.file('ppt/notesSlides/notesSlide9.xml', '<notes>Keep this narration unchanged.</notes>');
  zip.file('ppt/media/image1.png', Buffer.from([1, 3, 5, 7]));
  return zip.generateAsync({ type: 'nodebuffer' });
}

test('finds slide by relationship and resolves nested-group coordinates', async () => {
  const boxes = await extractEditableTextBoxes(await fixture(), 1, 1000, 500);
  assert.equal(boxes.length, 1);
  assert.equal(boxes[0].id, '42');
  assert.equal(boxes[0].text, 'A & B <label>');
  assert.deepEqual(boxes[0].bbox, { x: 120, y: 90, w: 100, h: 60 });
  assert.equal(boxes[0].style.fontSize, 20);
  assert.equal(boxes[0].style.opacity, 0.65);
  assert.equal(boxes[0].mixedStyle, true);
});

test('edits typography and centered width while preserving notes, media and rich text', async () => {
  const input = await fixture();
  const output = await applyPptxTextEdits(input, { 1: { '42': { fontFamily: 'Arial', fontSize: 18, color: '#AA00BB', bold: false, italic: true, opacity: 0.4, wordWrap: false, width: 200 } } }, 1000, 500);
  const [box] = await extractEditableTextBoxes(output, 1, 1000, 500);
  assert.equal(box.text, 'A & B <label>');
  assert.deepEqual(box.style, { fontFamily: 'Arial', fontSize: 18, color: '#AA00BB', bold: false, italic: true, opacity: 0.4, wordWrap: false, alignment: 'center' });
  assert.deepEqual(box.bbox, { x: 70, y: 90, w: 200, h: 60 });
  const original = await JSZip.loadAsync(input), changed = await JSZip.loadAsync(output);
  assert.deepEqual(await original.file('ppt/media/image1.png')!.async('nodebuffer'), await changed.file('ppt/media/image1.png')!.async('nodebuffer'));
  assert.equal(await original.file('ppt/notesSlides/notesSlide9.xml')!.async('string'), await changed.file('ppt/notesSlides/notesSlide9.xml')!.async('string'));
  assert.equal(XMLValidator.validate(await changed.file('ppt/slides/slide9.xml')!.async('string')), true);
});

test('a color-only edit preserves opacity and text changes escape XML correctly', async () => {
  const colored = await applyPptxTextEdits(await fixture(), { 1: { '42': { color: '#00AA11' } } }, 1000, 500);
  assert.equal((await extractEditableTextBoxes(colored, 1, 1000, 500))[0].style.opacity, 0.65);
  const output = await applyPptxTextEdits(colored, { 1: { '42': { text: 'Bùi Lê Sơn & <team>\nDòng hai' } } }, 1000, 500);
  assert.equal((await extractEditableTextBoxes(output, 1, 1000, 500))[0].text, 'Bùi Lê Sơn & <team>\nDòng hai');
  const zip = await JSZip.loadAsync(output);
  assert.equal(XMLValidator.validate(await zip.file('ppt/slides/slide9.xml')!.async('string')), true);
});

test('rejects invalid styles and unknown shapes without returning a modified deck', async () => {
  for (const patch of [{ fontSize: NaN }, { fontSize: -2 }, { color: 'red' }, { bold: 'yes' }, { opacity: 2 }, { fontFamily: '' }, { arbitrary: 'value' }]) assert.throws(() => validateTextBoxEdit(patch));
  await assert.rejects(applyPptxTextEdits(await fixture(), { 1: { '999': { fontSize: 20 } } }, 1000, 500), /Không tìm thấy/);
});

test('reads geometry and typography inherited from a PowerPoint template', async () => {
  const zip = await JSZip.loadAsync(await fixture());
  zip.file('ppt/slides/slide9.xml', '<p:sld><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="42" name="Template title"/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:rPr/><a:t>Template title</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>');
  zip.file('ppt/slides/_rels/slide9.xml.rels', '<Relationships><Relationship Id="layout" Type="test/slideLayout" Target="../slideLayouts/layout1.xml"/></Relationships>');
  zip.file('ppt/slideLayouts/layout1.xml', '<p:sldLayout><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp></p:spTree></p:cSld></p:sldLayout>');
  zip.file('ppt/slideLayouts/_rels/layout1.xml.rels', '<Relationships><Relationship Id="master" Type="test/slideMaster" Target="../slideMasters/master1.xml"/></Relationships>');
  zip.file('ppt/slideMasters/master1.xml', '<p:sldMaster><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="1000000" y="500000"/><a:ext cx="5000000" cy="1000000"/></a:xfrm></p:spPr></p:sp></p:spTree></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400" b="1"><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>');
  zip.file('ppt/theme/theme1.xml', '<a:theme><a:themeElements><a:fontScheme><a:majorFont><a:latin typeface="Georgia"/></a:majorFont></a:fontScheme></a:themeElements></a:theme>');
  const buffer = await zip.generateAsync({ type: 'nodebuffer' });
  const [box] = await extractEditableTextBoxes(buffer, 1, 1000, 500);
  assert.deepEqual(box.bbox, { x: 100, y: 50, w: 500, h: 100 });
  assert.equal(box.style.fontFamily, 'Georgia');
  assert.equal(box.style.fontSize, 44);
  const modified = await applyPptxTextEdits(buffer, { 1: { '42': { width: 600, fontSize: 30 } } }, 1000, 500);
  const [updated] = await extractEditableTextBoxes(modified, 1, 1000, 500);
  assert.equal(updated.style.fontSize, 30);
  assert.deepEqual(updated.bbox, { x: 50, y: 50, w: 600, h: 100 });
});
