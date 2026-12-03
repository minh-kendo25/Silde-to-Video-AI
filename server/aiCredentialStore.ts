import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_ROOT } from './storage.ts';

export function normalizeApiKey(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Vui lòng nhập API key.');
  const key = value.trim();
  if (!/^[A-Za-z0-9._-]{20,300}$/.test(key)) throw new Error('API key không đúng định dạng. Hãy sao chép lại từ Google AI Studio.');
  return key;
}
export const keyId = (key: string) => crypto.createHash('sha256').update(key).digest('hex').slice(0, 16);

/** Installation-local credentials. Never part of a presentation or its export. */
export class AiCredentialStore {
  constructor(public readonly file: string) {}
  read(): string[] | null {
    if (!fs.existsSync(this.file)) return null;
    const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (parsed.version !== 1 || !Array.isArray(parsed.keys)) throw new Error('Cấu hình API key trên máy không hợp lệ.');
    return [...new Set<string>(parsed.keys.map(normalizeApiKey))];
  }
  private write(keys: string[]): void {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = this.file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, keys }), { mode: 0o600 });
    fs.renameSync(temporary, this.file);
  }
  add(value: unknown): void {
    const key = normalizeApiKey(value);
    const keys = this.read() || [];
    if (keys.includes(key)) return;
    if (keys.length >= 20) throw new Error('Tối đa 20 API key cho một máy.');
    this.write([...keys, key]);
  }
  remove(id: string): void {
    const keys = this.read();
    if (keys === null) throw new Error('Key từ môi trường được quản lý trong file .env.');
    if (!keys.some(k => keyId(k) === id)) throw new Error('Không tìm thấy API key.');
    this.write(keys.filter(k => keyId(k) !== id));
  }
}
export const aiCredentialStore = new AiCredentialStore(path.join(DATA_ROOT, 'settings', 'ai-credentials.json'));
export function maskedKeySummary(keys: string[]) {
  return keys.map(k => ({ id: keyId(k), suffix: k.slice(-4) }));
}
