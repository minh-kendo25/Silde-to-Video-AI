import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { SHORT_LABEL_LAYOUT_SCRIPT } from '../server/powerPointTextLayout.ts';

test('PowerPoint fits a wrapped badge without shrinking its font or changing intentional breaks', { skip: process.platform !== 'win32' }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2v-badge-'));
  try {
    const script = String.raw`
$ErrorActionPreference = 'Stop'
${SHORT_LABEL_LAYOUT_SCRIPT}
$ppt = New-Object -ComObject PowerPoint.Application
$pres = $null
try {
  $pres = $ppt.Presentations.Add(0)
  $slide = $pres.Slides.Add(1, 12)
  $circle = $slide.Shapes.AddShape(9, 70, 60, 140, 220)
  $label = $slide.Shapes.AddTextbox(1, 100, 110, 70, 49)
  $label.TextFrame.AutoSize = 1
  $label.TextFrame.WordWrap = -1
  $label.TextFrame.MarginLeft = 0
  $label.TextFrame.MarginRight = 0
  $label.TextFrame.TextRange.Text = 'N' + [char]0x110 + 'T'
  $label.TextFrame.TextRange.Font.Name = 'Arial'
  $label.TextFrame.TextRange.Font.Size = 37
  $label.TextFrame.TextRange.Font.Bold = -1
  $label.TextFrame.TextRange.ParagraphFormat.Alignment = 2
  $label.TextFrame.AutoSize = 1
  $before = $label.TextFrame.TextRange.Lines().Count
  $center = $label.Left + $label.Width / 2
  $standalone = $slide.Shapes.AddTextbox(1, 400, 110, 40, 90)
  $standalone.TextFrame.TextRange.Text = 'Database'
  $standalone.TextFrame.TextRange.Font.Size = 30
  $standaloneWidth = $standalone.Width
  $explicit = $slide.Shapes.AddTextbox(1, 100, 250, 70, 100)
  $explicit.TextFrame.TextRange.Text = 'A' + [char]13 + 'B'
  $explicitText = $explicit.TextFrame.TextRange.Text
  Repair-ShortSlideLabels $slide
  [pscustomobject]@{
    beforeLines = $before
    afterLines = $label.TextFrame.TextRange.Lines().Count
    fontSize = $label.TextFrame.TextRange.Font.Size
    fontName = $label.TextFrame.TextRange.Font.Name
    centerDelta = ($label.Left + $label.Width / 2) - $center
    inside = ($label.TextFrame.TextRange.BoundLeft -ge $circle.Left) -and (($label.TextFrame.TextRange.BoundLeft + $label.TextFrame.TextRange.BoundWidth) -le ($circle.Left + $circle.Width))
    explicitPreserved = $explicit.TextFrame.TextRange.Text -eq $explicitText
    standalonePreserved = $standalone.Width -eq $standaloneWidth
  } | ConvertTo-Json -Compress
} finally {
  if ($pres -ne $null) { $pres.Saved = -1; $pres.Close(); [void][System.Runtime.Interopservices.Marshal]::ReleaseComObject($pres) }
  if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() }
  [void][System.Runtime.Interopservices.Marshal]::ReleaseComObject($ppt)
}
`;
    const file = path.join(dir, 'test.ps1');
    fs.writeFileSync(file, '\uFEFF' + script);
    const output = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], { encoding: 'utf8', timeout: 30000 });
    const result = JSON.parse(output.trim());
    assert.ok(result.beforeLines > 1);
    assert.equal(result.afterLines, 1);
    assert.equal(result.fontSize, 37);
    assert.equal(result.fontName, 'Arial');
    assert.ok(Math.abs(result.centerDelta) < 0.01);
    assert.equal(result.inside, true);
    assert.equal(result.explicitPreserved, true);
    assert.equal(result.standalonePreserved, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
