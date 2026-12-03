import { aiCredentialStore } from './aiCredentialStore.ts';
import { GoogleGenAI } from '@google/genai';

interface KeySlot {
  index: number; // 1-based display index
  key: string;
  cooldownUntil: number;
  disabled: boolean;
}

const DEFAULT_RPM_COOLDOWN_MS = 65_000;
const DAILY_QUOTA_COOLDOWN_MS = 30 * 60_000;

let cachedSignature = '';
let keySlots: KeySlot[] = [];
let cursor = 0;

export function configuredGeminiKeys(): string[] {
  const personal = aiCredentialStore.read();
  if (personal !== null) return personal;
  const rawParts: string[] = [];

  if (process.env.GEMINI_API_KEYS) {
    rawParts.push(process.env.GEMINI_API_KEYS);
  }
  if (process.env.GEMINI_API_KEY) {
    rawParts.push(process.env.GEMINI_API_KEY);
  }

  // Also support numbered env vars: GEMINI_API_KEY_1, GEMINI_API_KEY_2, ...
  const numbered = Object.keys(process.env)
    .filter((k) => /^GEMINI_API_KEY_\d+$/i.test(k))
    .sort((a, b) => Number(a.split('_').pop()) - Number(b.split('_').pop()));
  for (const envName of numbered) {
    if (process.env[envName]) rawParts.push(process.env[envName]!);
  }

  const seen = new Set<string>();
  const result: string[] = [];

  for (const part of rawParts) {
    const tokens = part
      .split(/[\s,;]+/)
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter((s) => s.length > 0 && s !== 'MY_GEMINI_API_KEY');
    for (const token of tokens) {
      if (!seen.has(token)) {
        seen.add(token);
        result.push(token);
      }
    }
  }

  return result;
}

function syncSlots(): KeySlot[] {
  const keys = configuredGeminiKeys();
  const sig = keys.join('|');
  if (sig !== cachedSignature) {
    cachedSignature = sig;
    keySlots = keys.map((key, idx) => ({
      index: idx + 1,
      key,
      cooldownUntil: 0,
      disabled: false,
    }));
    cursor = 0;
  }
  return keySlots;
}

export function getGeminiKeyCount(): number {
  return syncSlots().length;
}

export function pickNextGeminiKey(): { slot: KeySlot; hasOtherKeys: boolean } | null {
  const slots = syncSlots();
  if (slots.length === 0) return null;

  const now = Date.now();
  // First pass: find an active slot not in cooldown
  for (let offset = 0; offset < slots.length; offset++) {
    const idx = (cursor + offset) % slots.length;
    const slot = slots[idx];
    if (!slot.disabled && slot.cooldownUntil <= now) {
      cursor = idx;
      const otherAvailable = slots.some(
        (s, i) => i !== idx && !s.disabled && s.cooldownUntil <= now
      );
      return { slot, hasOtherKeys: otherAvailable };
    }
  }

  // Second pass: all non-disabled keys are cooling down -> pick the one expiring soonest
  const nonDisabled = slots.filter((s) => !s.disabled);
  if (nonDisabled.length === 0) return null;
  nonDisabled.sort((a, b) => a.cooldownUntil - b.cooldownUntil);
  return { slot: nonDisabled[0], hasOtherKeys: nonDisabled.length > 1 };
}

export function markGeminiKeyCooldown(
  slot: KeySlot,
  opts: { isDaily?: boolean; isInvalid?: boolean; retryAfterMs?: number | null }
): void {
  const slots = syncSlots();
  if (opts.isInvalid) {
    slot.disabled = true;
    console.warn(`[Gemini Pool] Key #${slot.index} không hợp lệ -> tạm vô hiệu hóa.`);
  } else if (opts.isDaily) {
    slot.cooldownUntil = Date.now() + DAILY_QUOTA_COOLDOWN_MS;
    console.warn(`[Gemini Pool] Key #${slot.index} hết quota ngày -> chuyển sang key tiếp theo.`);
  } else {
    const ms = opts.retryAfterMs ?? DEFAULT_RPM_COOLDOWN_MS;
    slot.cooldownUntil = Date.now() + ms;
    console.warn(
      `[Gemini Pool] Key #${slot.index} chạm giới hạn 429 (nghỉ ${Math.round(ms / 1000)}s) -> chuyển sang key tiếp theo.`
    );
  }
  if (slots.length > 1) {
    cursor = (slot.index) % slots.length; // slot.index is 1-based, so this advances to next
  }
}

export function createGeminiClient(apiKey: string, ttsBeta = false): GoogleGenAI {
  if (ttsBeta) {
    return new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        apiVersion: 'v1beta',
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return new GoogleGenAI({ apiKey });
}
