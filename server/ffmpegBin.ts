import fs from 'fs';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);

let resolvedBin: string | null = null;

/**
 * Resolves the bundled ffmpeg-static binary if installed, falling back to 'ffmpeg' in system PATH.
 */
export function getFfmpegBin(): string {
  if (resolvedBin) return resolvedBin;
  try {
    const staticPath = require('ffmpeg-static') as string | null;
    if (staticPath && fs.existsSync(staticPath)) {
      resolvedBin = staticPath;
      return resolvedBin;
    }
  } catch {
    // fallback to system PATH
  }
  resolvedBin = 'ffmpeg';
  return resolvedBin;
}

export function hasBundledFfmpeg(): boolean {
  const bin = getFfmpegBin();
  return bin !== 'ffmpeg' && fs.existsSync(bin);
}
