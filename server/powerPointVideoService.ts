import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getSlidePresentationDuration } from '../src/types/project.ts';
import { findWindowsPowerPointExe } from './pptxService.ts';
import { attachSlideVideo } from './slideVideoService.ts';
import { getProjectDir, getUploadsDir, loadProject, resolveSafePath } from './storage.ts';

const exportScript = String.raw`
$ErrorActionPreference = 'Stop'
$source = $args[0]
$output = $args[1]
$slideIndex = [int]$args[2]
$seconds = [int]$args[3]
$ppt = New-Object -ComObject PowerPoint.Application
$copy = $null
try {
  # Untitled means this presentation is an in-memory copy of the source.
  $copy = $ppt.Presentations.Open($source, -1, -1, 0)
  for ($i = $copy.Slides.Count; $i -gt 0; $i--) {
    if ($i -ne $slideIndex) { $copy.Slides.Item($i).Delete() }
  }
  $copy.Slides.Item(1).SlideShowTransition.Hidden = 0
  $copy.CreateVideo($output, $true, $seconds, 1080, 30, 85)
  $deadline = [DateTime]::UtcNow.AddMinutes(4)
  do {
    Start-Sleep -Milliseconds 500
    $status = [int]$copy.CreateVideoStatus
    if ($status -eq 4) { throw 'PowerPoint video export failed.' }
    if ([DateTime]::UtcNow -gt $deadline) { throw 'PowerPoint video export timed out.' }
  } until ($status -eq 3)
} finally {
  if ($copy -ne $null) {
    try { $copy.Saved = -1; $copy.Close() } catch {}
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($copy)
  }
  if ($ppt -ne $null) {
    try { if ($ppt.Presentations.Count -eq 0) { $ppt.Quit() } } catch {}
    [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($ppt)
  }
}
`;

let exporting = false;

export async function attachPowerPointSlideVideo(projectId: string, slideIndex: number) {
  if (exporting) throw new Error('PowerPoint đang xuất một slide khác. Hãy thử lại khi xong.');
  if (!findWindowsPowerPointExe()) throw new Error('Cần PowerPoint trên Windows để xuất animation trực tiếp. Bạn cũng có thể nhập MP4 đã xuất từ PowerPoint.');
  const project = loadProject(projectId);
  const slide = project?.slides.find(item => item.index === slideIndex);
  if (!project || !slide || project.renderEngine === 'pdf') throw new Error('Không tìm thấy slide PowerPoint.');
  if (slide.videoClip) throw new Error('Hãy gỡ video đang gắn trước khi dùng animation PowerPoint.');
  const source = resolveSafePath(getProjectDir(projectId), 'source.pptx');
  if (!fs.existsSync(source)) throw new Error('Dự án không còn tệp PowerPoint gốc.');

  const temp = fs.mkdtempSync(path.join(getUploadsDir(), 'ppt-video-'));
  const output = path.join(temp, 'slide.mp4');
  const script = path.join(temp, 'export.ps1');
  exporting = true;
  try {
    fs.writeFileSync(script, exportScript);
    const duration = Math.ceil(getSlidePresentationDuration(slide, project.videoSettings));
    try {
      await promisify(execFile)('powershell.exe', [
        '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
        source, output, String(slideIndex), String(duration),
      ], { windowsHide: true, timeout: 270_000 });
    } catch (error) {
      console.warn('PowerPoint video export failed:', error instanceof Error ? error.message : error);
      throw new Error('PowerPoint không xuất được slide này. Hãy thử xuất MP4 trong PowerPoint rồi thêm video vào slide.');
    }
    return await attachSlideVideo(projectId, slideIndex, output, `PowerPoint-Slide-${slideIndex}.mp4`, true);
  } finally {
    exporting = false;
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
