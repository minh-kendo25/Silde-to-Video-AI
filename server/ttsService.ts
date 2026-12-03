import { execFile } from 'child_process';
import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import JSZip from 'jszip';
import {
  LANGUAGE_OPTIONS,
  PAUSE_OPTIONS,
  STYLE_OPTIONS,
  padSlideNumber,
  type SlideItem,
  type VoiceConfig,
} from '../src/types/project.ts';
import {
  createGeminiClient,
  getGeminiKeyCount,
  markGeminiKeyCooldown,
  pickNextGeminiKey,
} from './geminiKeys.ts';
import { getFfmpegBin } from './ffmpegBin.ts';
import { getAudioDir, resolveSafePath } from './storage.ts';

const execFileAsync = promisify(execFile);

/**
 * Ensures the returned audio buffer is a valid RIFF WAV file.
 * Gemini 3.8 unary TTS returns a complete 24kHz 16-bit mono WAV,
 * but if raw PCM bytes are ever returned, we wrap them with a valid 44-byte WAV header.
 */
export function ensureValidWavBuffer(
  rawBuffer: Buffer,
  sampleRate = 24000,
  numChannels = 1,
  bitsPerSample = 16
): Buffer {
  if (
    rawBuffer.length >= 44 &&
    rawBuffer.toString('ascii', 0, 4) === 'RIFF' &&
    rawBuffer.toString('ascii', 8, 12) === 'WAVE'
  ) {
    return rawBuffer;
  }

  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = rawBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0, 4, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 4, 'ascii');
  header.write('fmt ', 12, 4, 'ascii');
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 4, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawBuffer]);
}

export function measureWavDurationFromBuffer(wavBuffer: Buffer): number | null {
  if (
    wavBuffer.length < 44 ||
    wavBuffer.toString('ascii', 0, 4) !== 'RIFF' ||
    wavBuffer.toString('ascii', 8, 12) !== 'WAVE'
  ) {
    return null;
  }

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.toString('ascii', offset, offset + 4);
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ' && offset + 24 <= wavBuffer.length) {
      byteRate = wavBuffer.readUInt32LE(offset + 16);
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (byteRate > 0 && dataSize > 0) {
    return Math.round((dataSize / byteRate) * 100) / 100;
  }
  return null;
}

export async function measureAudioDuration(filePath: string): Promise<number> {
  const buf = fs.readFileSync(filePath);
  const fromHeader = measureWavDurationFromBuffer(buf);
  if (fromHeader && fromHeader > 0) {
    return fromHeader;
  }

  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 10000 }
    );
    const val = parseFloat(stdout.trim());
    if (Number.isFinite(val) && val > 0) {
      return Math.round(val * 100) / 100;
    }
  } catch {
    // fallback below
  }
  return 1.0;
}

function buildStyleDirective(voice: VoiceConfig): string {
  const styleItem = STYLE_OPTIONS.find((s) => s.id === voice.style);
  const pauseItem = PAUSE_OPTIONS.find((p) => p.id === voice.pauseStyle);
  const langItem = LANGUAGE_OPTIONS.find((l) => l.id === voice.language);

  const parts: string[] = [];
  if (styleItem) parts.push(styleItem.prompt);
  if (pauseItem) parts.push(pauseItem.prompt);

  if (voice.language !== 'auto' && langItem) {
    parts.push(`Speak naturally in ${langItem.label} with accurate native pronunciation.`);
  }

  if (voice.speed < 0.92) {
    parts.push('Speak at a slightly slower, unhurried pace.');
  } else if (voice.speed > 1.08) {
    parts.push('Speak at a crisp, brisk pace.');
  }

  if (voice.customStyleNote && voice.customStyleNote.trim()) {
    parts.push(voice.customStyleNote.trim());
  }

  return parts.join(' ');
}

function buildAtempoChain(speed: number): string {
  const clamped = Math.min(2.0, Math.max(0.5, speed));
  return `atempo=${clamped.toFixed(3)}`;
}

async function applySpeedWithFfmpeg(inputWavPath: string, outputWavPath: string, speed: number): Promise<void> {
  await execFileAsync(
    getFfmpegBin(),
    [
      '-y',
      '-i',
      inputWavPath,
      '-filter:a',
      buildAtempoChain(speed),
      '-ar',
      '24000',
      '-ac',
      '1',
      '-sample_fmt',
      's16',
      outputWavPath,
    ],
    { timeout: 60000 }
  );
}

function extractRetryDelayMs(raw: string): number | null {
  // Matches Gemini hints like "Please retry in 22.4s" or `"retryDelay":"25s"`
  const secMatch =
    raw.match(/retry in\s+(\d+(?:\.\d+)?)\s*s/i) ||
    raw.match(/retryDelay["']?\s*[:=]\s*["']?(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(65000, Math.ceil((secs + 1.5) * 1000));
    }
  }
  return null;
}

function classifyGeminiError(err: unknown): {
  message: string;
  retryable: boolean;
  isRateLimit?: boolean;
  retryAfterMs?: number | null;
} {
  const raw = err instanceof Error ? err.message : String(err);
  if (/403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(raw)) {
    return {
      message:
        'Khóa API Gemini không hợp lệ hoặc bị từ chối quyền. Vui lòng kiểm tra GEMINI_API_KEY trong file .env.',
      retryable: false,
    };
  }
  if (/429|RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    const isDaily = /PerDay|daily|RPD/i.test(raw);
    if (isDaily) {
      return {
        message:
          'API Key đã hết hạn mức gọi Gemini TTS trong ngày (Daily Quota). Vui lòng đợi qua ngày mới hoặc nâng cấp billing cho API Key.',
        retryable: false,
        isRateLimit: true,
      };
    }
    return {
      message:
        'Vượt hạn mức gọi API Gemini TTS theo phút (429). Hệ thống đã tự thử lại nhiều lần nhưng vẫn bị giới hạn — vui lòng đợi khoảng 30–60 giây rồi bấm tiếp tục.',
      retryable: true,
      isRateLimit: true,
      retryAfterMs: extractRetryDelayMs(raw),
    };
  }
  if (/500|502|503|504|ECONNRESET|ETIMEDOUT|timeout|network/i.test(raw)) {
    return {
      message: `Lỗi kết nối tạm thời tới Gemini TTS: ${raw}`,
      retryable: true,
    };
  }
  return {
    message: raw || 'Không thể tạo audio từ Gemini TTS.',
    retryable: false,
  };
}

export async function generateSlideAudio(params: {
  projectId: string;
  slideIndex: number;
  text: string;
  voice: VoiceConfig;
}): Promise<{ audioFile: string; audioDuration: number }> {
  const { projectId, slideIndex, text, voice } = params;
  const trimmedText = text.trim();
  if (!trimmedText) {
    throw new Error('Slide này chưa có nội dung Speaker Notes để tạo giọng đọc.');
  }

  const totalKeys = getGeminiKeyCount();
  if (totalKeys === 0) {
    throw new Error(
      'Chưa có Gemini API key. Mở nút API key trong tool để thêm key của bạn.'
    );
  }

  const styleDirective = buildStyleDirective(voice);
  // Allow enough attempts to rotate through all configured keys + retries
  const maxAttempts = Math.max(5, totalKeys * 2 + 2);
  let lastError: Error | null = null;
  let base64Audio: string | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const picked = pickNextGeminiKey();
    if (!picked) {
      throw lastError || new Error('Tất cả API Key Gemini cấu hình đều không hợp lệ hoặc đã bị khóa.');
    }

    const { slot } = picked;
    const now = Date.now();
    if (slot.cooldownUntil > now) {
      const waitCooldown = Math.min(60000, slot.cooldownUntil - now);
      if (waitCooldown > 500) {
        console.warn(
          `[TTS] Tất cả ${totalKeys} key đang tạm nghỉ — chờ ${Math.round(waitCooldown / 1000)}s để thử lại Key #${slot.index}...`
        );
        await new Promise((r) => setTimeout(r, waitCooldown));
      }
    }

    try {
      const ai = createGeminiClient(slot.key, true);
      const response = await ai.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: trimmedText,
                speechMetadata: {
                  style: styleDirective,
                },
              } as any,
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: voice.voiceName,
              },
            },
          },
        },
      });

      const inlineData = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
      if (!inlineData?.data) {
        throw new Error('Gemini TTS không trả về dữ liệu âm thanh cho nội dung này.');
      }
      base64Audio = inlineData.data;
      break;
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      const classified = classifyGeminiError(err);
      lastError = new Error(classified.message);

      const isInvalidKey = /403|PERMISSION_DENIED|API_KEY_INVALID|API key not valid/i.test(raw);
      const isDailyQuota = /PerDay|daily|RPD/i.test(raw);

      if (isInvalidKey || classified.isRateLimit) {
        markGeminiKeyCooldown(slot, {
          isInvalid: isInvalidKey,
          isDaily: isDailyQuota,
          retryAfterMs: classified.retryAfterMs,
        });

        // If another healthy key is available right now, immediately jump to it!
        const nextCheck = pickNextGeminiKey();
        if (nextCheck && nextCheck.slot.cooldownUntil <= Date.now() && attempt < maxAttempts) {
          continue;
        }
      }

      if ((!classified.retryable && !isInvalidKey && !isDailyQuota) || attempt === maxAttempts) {
        throw lastError;
      }

      const waitMs = classified.isRateLimit
        ? classified.retryAfterMs ?? Math.min(45000, 5000 * Math.pow(2, Math.min(attempt - 1, 3)))
        : 1500 * Math.pow(2, Math.min(attempt - 1, 3));
      console.warn(
        `Gemini TTS attempt ${attempt}/${maxAttempts} failed (Key #${slot.index}) for slide ${slideIndex} — retrying in ${Math.round(waitMs / 1000)}s...`
      );
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }

  if (!base64Audio) {
    throw lastError || new Error('Không thể tạo file audio.');
  }

  const rawBuffer = Buffer.from(base64Audio, 'base64');
  const wavBuffer = ensureValidWavBuffer(rawBuffer);

  const audioDir = getAudioDir(projectId);
  fs.mkdirSync(audioDir, { recursive: true });
  const audioFile = `slide_${padSlideNumber(slideIndex)}.wav`;
  const finalPath = resolveSafePath(audioDir, audioFile);

  if (Math.abs(voice.speed - 1.0) >= 0.03) {
    const tmpPath = path.resolve(audioDir, `_raw_${Date.now()}_${audioFile}`);
    fs.writeFileSync(tmpPath, wavBuffer);
    try {
      await applySpeedWithFfmpeg(tmpPath, finalPath, voice.speed);
    } catch (speedErr) {
      console.warn('FFmpeg speed adjustment fallback to original WAV:', speedErr);
      fs.writeFileSync(finalPath, wavBuffer);
    } finally {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    }
  } else {
    fs.writeFileSync(finalPath, wavBuffer);
  }

  const audioDuration = await measureAudioDuration(finalPath);
  return { audioFile, audioDuration };
}

export async function createAudioZipBuffer(
  projectId: string,
  slides: SlideItem[]
): Promise<{ buffer: Buffer; count: number }> {
  const zip = new JSZip();
  const audioDir = getAudioDir(projectId);
  let count = 0;

  for (const slide of slides) {
    if (!slide.audioFile) continue;
    const filePath = resolveSafePath(audioDir, slide.audioFile);
    if (!fs.existsSync(filePath)) continue;
    const expectedName = `slide_${padSlideNumber(slide.index)}.wav`;
    zip.file(expectedName, fs.readFileSync(filePath));
    count++;
  }

  if (count === 0) {
    throw new Error('Chưa có file audio nào được tạo để tải xuống.');
  }

  const buffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  return { buffer, count };
}
