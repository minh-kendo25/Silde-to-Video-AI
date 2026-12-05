import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const renderScript = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfDocument, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Data.Pdf.PdfPageRenderOptions, Windows.Data.Pdf, ContentType=WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapEncoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]

$methods = [System.WindowsRuntimeSystemExtensions].GetMethods()
$asTask = $methods | Where-Object {
  $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*'
} | Select-Object -First 1
$actionTask = $methods | Where-Object {
  $_.Name -eq 'AsTask' -and -not $_.IsGenericMethod -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction'
} | Select-Object -First 1
function Wait-Operation($operation, [Type]$resultType) {
  $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
  return $task.GetAwaiter().GetResult()
}

$storage = Wait-Operation ([Windows.Storage.StorageFile]::GetFileFromPathAsync($args[0])) ([Windows.Storage.StorageFile])
$pdf = Wait-Operation ([Windows.Data.Pdf.PdfDocument]::LoadFromFileAsync($storage)) ([Windows.Data.Pdf.PdfDocument])
$count = [Math]::Min([int]$pdf.PageCount, [int]$args[2])
for ($i = 0; $i -lt $count; $i++) {
  $page = $pdf.GetPage([uint32]$i)
  $memory = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
  try {
    $size = $page.Size
    $scale = 1920.0 / [Math]::Max($size.Width, $size.Height)
    $options = [Windows.Data.Pdf.PdfPageRenderOptions]::new()
    $options.DestinationWidth = [uint32][Math]::Max(1, [Math]::Round($size.Width * $scale))
    $options.DestinationHeight = [uint32][Math]::Max(1, [Math]::Round($size.Height * $scale))
    $options.BitmapEncoderId = [Windows.Graphics.Imaging.BitmapEncoder]::PngEncoderId
    $options.IsIgnoringHighContrast = $true
    $action = $page.RenderToStreamAsync($memory, $options)
    $actionTask.Invoke($null, @($action)).GetAwaiter().GetResult()
    $memory.Seek(0)
    $reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($memory.GetInputStreamAt(0))
    try {
      $output = [IO.File]::Create((Join-Path $args[1] ('page_{0:D4}.png' -f ($i + 1))))
      try { $reader.CopyTo($output) } finally { $output.Dispose() }
    } finally { $reader.Dispose() }
  } finally {
    $memory.Dispose()
    $page.Dispose()
  }
}
`;

export async function renderWindowsPdf(pdfPath: string, directory: string, maxPages: number) {
  const script = path.join(directory, 'render-pdf.ps1');
  fs.writeFileSync(script, renderScript);
  await promisify(execFile)('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
    path.resolve(pdfPath), directory, String(maxPages),
  ], { windowsHide: true, timeout: 120_000 });
}
