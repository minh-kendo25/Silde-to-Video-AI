import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import type JSZip from 'jszip';

const execFileAsync = promisify(execFile);

/**
 * Curated map of popular Canva / Google Slides / Vietnamese Google Fonts
 * -> official variable TTF URLs on github.com/google/fonts.
 */
const GOOGLE_FONT_URLS: Record<string, string[]> = {
  inter: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter%5Bopsz%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/inter/Inter-Italic%5Bopsz%2Cwght%5D.ttf',
  ],
  roboto: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto%5Bwdth%2Cwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/roboto/Roboto-Italic%5Bwdth%2Cwght%5D.ttf',
  ],
  arimo: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/arimo/Arimo%5Bwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/arimo/Arimo-Italic%5Bwght%5D.ttf',
  ],
  montserrat: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/montserrat/Montserrat%5Bwght%5D.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/montserrat/Montserrat-Italic%5Bwght%5D.ttf',
  ],
  'be vietnam pro': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/bevietnampro/BeVietnamPro-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/bevietnampro/BeVietnamPro-Medium.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/bevietnampro/BeVietnamPro-SemiBold.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/bevietnampro/BeVietnamPro-Bold.ttf',
  ],
  poppins: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-Medium.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-SemiBold.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-Bold.ttf',
  ],
  'plus jakarta sans': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/plusjakartasans/PlusJakartaSans%5Bwght%5D.ttf',
  ],
  'open sans': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/opensans/OpenSans%5Bwdth%2Cwght%5D.ttf',
  ],
  lato: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/lato/Lato-Regular.ttf',
    'https://raw.githubusercontent.com/google/fonts/main/ofl/lato/Lato-Bold.ttf',
  ],
  nunito: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/nunito/Nunito%5Bwght%5D.ttf',
  ],
  quicksand: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/quicksand/Quicksand%5Bwght%5D.ttf',
  ],
  lexend: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/lexend/Lexend%5Bwght%5D.ttf',
  ],
  manrope: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/manrope/Manrope%5Bwght%5D.ttf',
  ],
  'dm sans': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/dmsans/DMSans%5Bopsz%2Cwght%5D.ttf',
  ],
  'space grotesk': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/spacegrotesk/SpaceGrotesk%5Bwght%5D.ttf',
  ],
  mulish: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/mulish/Mulish%5Bwght%5D.ttf',
  ],
  outfit: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/outfit/Outfit%5Bwght%5D.ttf',
  ],
  raleway: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/raleway/Raleway%5Bwght%5D.ttf',
  ],
  'work sans': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/worksans/WorkSans%5Bwght%5D.ttf',
  ],
  oswald: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/oswald/Oswald%5Bwght%5D.ttf',
  ],
  merriweather: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/merriweather/Merriweather%5Bopsz%2Cwdth%2Cwght%5D.ttf',
  ],
  'playfair display': [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf',
  ],
  lora: [
    'https://raw.githubusercontent.com/google/fonts/main/ofl/lora/Lora%5Bwght%5D.ttf',
  ],
};

function normalizeFamilyKey(rawTypeface: string): string {
  return rawTypeface
    .replace(/\b(bold|semibold|semi-bold|medium|light|regular|italic|italics|thin|black|extrabold|extra-bold)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getInstalledFontFilesLower(): Map<string, string> {
  const names = new Map<string, string>();
  const dirs = [
    path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts'),
    path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts'),
  ];
  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;
    try {
      for (const f of fs.readdirSync(dir)) {
        names.set(f.toLowerCase(), path.join(dir, f));
      }
    } catch {
      // ignore
    }
  }
  return names;
}

async function registerWindowsFonts(installedFiles: { name: string; filePath: string }[]): Promise<void> {
  if (installedFiles.length === 0 || process.platform !== 'win32') return;
  const regLines = installedFiles
    .map(
      (f) =>
        `Set-ItemProperty -Path $regPath -Name '${f.name.replace(/'/g, "''")}' -Value '${f.filePath.replace(/'/g, "''")}'; [void][FontHelper]::AddFontResourceW('${f.filePath.replace(/'/g, "''")}');`
    )
    .join('\n');

  const ps = `
$ErrorActionPreference = 'Stop'
$regPath = "HKCU:\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts"
if (-not (Test-Path $regPath)) { New-Item -Path $regPath -Force | Out-Null }
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public class FontHelper {
  [DllImport("gdi32.dll", CharSet = CharSet.Unicode)]
  public static extern int AddFontResourceW(string lpFileName);
  [DllImport("user32.dll")]
  public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
}
"@
${regLines}
$res = [UIntPtr]::Zero
[void][FontHelper]::SendMessageTimeout([IntPtr]0xffff, 0x001D, [UIntPtr]::Zero, [IntPtr]::Zero, 2, 1000, [ref]$res)
`;

  try {
    await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')],
      { timeout: 20000 }
    );
  } catch (err) {
    console.warn('[FontAutoInstall] Windows registry refresh warning:', err);
  }
}

/**
 * Scans a PPTX archive for font families used across slides and automatically
 * installs any missing popular Google Fonts on Windows so PowerPoint renders accurately.
 * Never throws — silently skips if offline or font is unavailable.
 */
export async function ensurePptxFontsInstalled(zip: JSZip): Promise<string[]> {
  if (process.platform !== 'win32') return [];
  const userFontsDir = path.join(process.env.LOCALAPPDATA || '', 'Microsoft', 'Windows', 'Fonts');
  if (!userFontsDir) return [];

  const detectedFamilies = new Set<string>();
  for (const [entryName, entry] of Object.entries(zip.files)) {
    if (!/^ppt\/(slides|slideLayouts|slideMasters|theme)\//.test(entryName) || !entryName.endsWith('.xml')) continue;
    try {
      const xml = await entry.async('string');
      for (const m of xml.matchAll(/typeface="([^"]+)"/g)) {
        const raw = m[1];
        if (!raw || raw.startsWith('+')) continue;
        const key = normalizeFamilyKey(raw);
        if (key && GOOGLE_FONT_URLS[key]) {
          detectedFamilies.add(key);
        }
      }
    } catch {
      // ignore
    }
  }

  if (detectedFamilies.size === 0) return [];

  const installedLower = getInstalledFontFilesLower();
  fs.mkdirSync(userFontsDir, { recursive: true });

  const newlyInstalled: { name: string; filePath: string }[] = [];
  const installedFamilyNames: string[] = [];

  for (const family of detectedFamilies) {
    const urls = GOOGLE_FONT_URLS[family];
    if (!urls) continue;
    const compact = family.replace(/\s+/g, '');
    const existingFiles = Array.from(installedLower.entries()).filter(([f]) =>
      f.replace(/[-_\s]/g, '').startsWith(compact)
    );
    if (existingFiles.length) {
      // A downloaded file may never have been registered, or registration may have
      // failed previously. Re-register user fonts instead of treating files as installed.
      for (const [fileName, filePath] of existingFiles) {
        if (path.dirname(filePath) !== userFontsDir) continue;
        newlyInstalled.push({ name: `${fileName.replace(/\.ttf$/i, '').replace(/[-_]/g, ' ')} (TrueType)`, filePath });
      }
      continue;
    }

    let anyOk = false;
    for (let i = 0; i < urls.length; i++) {
      const url = urls[i];
      const rawFileName = decodeURIComponent(url.split('/').pop() || `${compact}_${i}.ttf`)
        .replace(/\[.*?\]/g, '')
        .replace(/[^a-zA-Z0-9._-]/g, '');
      const fileName = rawFileName.endsWith('.ttf') ? rawFileName : `${compact}_${i}.ttf`;
      const dest = path.join(userFontsDir, fileName);

      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 15000) continue;
        fs.writeFileSync(dest, buf);
        const regName = `${fileName.replace(/\.ttf$/i, '').replace(/[-_]/g, ' ')} (TrueType)`;
        newlyInstalled.push({ name: regName, filePath: dest });
        anyOk = true;
      } catch {
        // offline or timeout — skip gracefully
      }
    }
    if (anyOk) {
      installedFamilyNames.push(family);
    }
  }

  if (newlyInstalled.length > 0) {
    await registerWindowsFonts(newlyInstalled);
    console.log(`[FontAutoInstall] Registered ${newlyInstalled.length} font files${installedFamilyNames.length ? ` (${installedFamilyNames.join(', ')})` : ''}.`);
  }

  return installedFamilyNames;
}
