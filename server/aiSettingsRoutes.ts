import type { Express, RequestHandler, Request, Response } from 'express';
import { aiCredentialStore, maskedKeySummary, normalizeApiKey, keyId, type AiCredentialStore } from './aiCredentialStore.ts';
import { configuredGeminiKeys } from './geminiKeys.ts';

export const localSettingsOnly: RequestHandler = (req, res, next) => {
  const address = req.socket.remoteAddress;
  if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(address || '')) return void res.status(403).json({ error: 'Chỉ cấu hình API key từ máy đang chạy tool.' });
  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      const port = String(req.socket.localPort);
      if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) || !['http:', 'https:'].includes(parsed.protocol) || (parsed.port || (parsed.protocol === 'https:' ? '443' : '80')) !== port) throw new Error();
    } catch { return void res.status(403).json({ error: 'Nguồn yêu cầu không được phép.' }); }
  }
  if (req.get('sec-fetch-site') === 'cross-site') return void res.status(403).json({ error: 'Nguồn yêu cầu không được phép.' });
  res.setHeader('Cache-Control', 'no-store');
  next();
};
export function registerAiSettingsRoutes(app: Express, store: AiCredentialStore = aiCredentialStore, getKeys = configuredGeminiKeys) {
  const summary = () => { const local = store.read(); const keys = local ?? getKeys(); return { source: local === null ? (keys.length ? 'environment' : 'none') : 'local', keys: maskedKeySummary(keys), count: keys.length }; };
  const route = (fn: (req: Request, res: Response) => unknown) => async (req: Request, res: Response) => {
    try { await fn(req, res); } catch (error) { res.status(400).json({ error: error instanceof Error && !(error instanceof SyntaxError) && !/JSON|ENOENT|EACCES/.test(error.message) ? error.message : 'Không thể đọc hoặc lưu cấu hình API key.' }); }
  };
  app.get('/api/settings/ai', localSettingsOnly, route((_req, res) => res.json(summary())));
  app.post('/api/settings/ai/keys', localSettingsOnly, route((req, res) => { store.add(req.body?.key); res.json(summary()); }));
  app.delete('/api/settings/ai/keys/:id', localSettingsOnly, route((req, res) => { store.remove(req.params.id); res.json(summary()); }));
  app.post('/api/settings/ai/test', localSettingsOnly, route(async (req, res) => {
    const keys = store.read() ?? getKeys();
    const key = req.body?.key ? normalizeApiKey(req.body.key) : keys.find(k => keyId(k) === req.body?.id);
    if (!key) return res.status(400).json({ error: 'Chọn hoặc nhập key cần kiểm tra.' });
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) {
        const messages: Record<number, string> = { 400: 'Key không hợp lệ hoặc bị hạn chế. Hãy kiểm tra trong AI Studio.', 401: 'Google không chấp nhận key này.', 403: 'Key chưa có quyền Gemini API, hoặc tài khoản/dự án đang bị hạn chế.', 429: 'Dự án đã chạm giới hạn sử dụng. Kiểm tra quota và billing trong AI Studio.' };
        return res.status(400).json({ error: messages[response.status] || 'Google chưa xác nhận được key. Vui lòng thử lại sau.' });
      }
      await response.arrayBuffer();
      res.json({ ok: true, message: 'Kết nối Gemini hợp lệ. Quyền truy cập model TTS và quota sẽ được kiểm tra khi tạo voice.' });
    } catch { res.status(400).json({ error: 'Không kết nối được Google trong 15 giây. Kiểm tra mạng rồi thử lại.' }); }
  }));
}
