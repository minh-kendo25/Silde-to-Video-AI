import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { AiCredentialStore, keyId, maskedKeySummary, normalizeApiKey } from '../server/aiCredentialStore.ts';
import { registerAiSettingsRoutes } from '../server/aiSettingsRoutes.ts';
const key = 'AQ.' + 'sample-test-key-only-'.repeat(2);
function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2v-ai-test-')); return { dir, store: new AiCredentialStore(path.join(dir, 'settings', 'keys.json')), clean: () => { assert.equal(path.dirname(dir), os.tmpdir()); fs.rmSync(dir, { recursive: true, force: true }); } }; }
test('personal keys persist, deduplicate and retain an explicit empty override after removal', () => {
  const f = fixture(); try { assert.equal(f.store.read(), null); f.store.add(key); f.store.add('  ' + key + '  '); assert.deepEqual(new AiCredentialStore(f.store.file).read(), [key]); const mask = maskedKeySummary(f.store.read()!); assert.equal(mask[0].suffix, key.slice(-4)); assert.ok(!JSON.stringify(mask).includes(key)); f.store.remove(keyId(key)); assert.deepEqual(f.store.read(), []); } finally { f.clean(); }
});
test('reject malformed keys and support authorization key characters', () => { for (const input of [null, {}, '', 'short', key + '\nsecond', 'https://example.com/' + key]) assert.throws(() => normalizeApiKey(input)); assert.equal(normalizeApiKey(key), key); });
test('credential routes expose only masks and reject cross-site changes', async () => {
  const f = fixture(); const app = express(); app.use(express.json()); registerAiSettingsRoutes(app, f.store, () => []); const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); const address = server.address() as { port: number }; const base = `http://127.0.0.1:${address.port}`;
  try {
    let response = await fetch(base + '/api/settings/ai/keys', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify({ key }) }); assert.equal(response.status, 403); assert.equal(f.store.read(), null);
    response = await fetch(base + '/api/settings/ai/keys', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ key }) }); assert.equal(response.status, 200); const text = await response.text(); assert.ok(!text.includes(key)); assert.equal(JSON.parse(text).count, 1);
    response = await fetch(base + '/api/settings/ai'); assert.match(response.headers.get('cache-control') || '', /no-store/); assert.ok(!(await response.text()).includes(key));
    response = await fetch(base + '/api/settings/ai/keys/' + keyId(key), { method: 'DELETE', headers: { Origin: base } }); assert.equal(response.status, 200); assert.equal((await response.json()).count, 0);
    response = await fetch(base + '/api/settings/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'non-existent' }) }); assert.equal(response.status, 400);
  } finally { await new Promise<void>(r => server.close(() => r())); f.clean(); }
});
test('key connection result hides provider errors and never echoes submitted credentials', async () => {
  const f = fixture(); const app = express(); app.use(express.json()); registerAiSettingsRoutes(app, f.store, () => []); const originalFetch = globalThis.fetch; const server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); const address = server.address() as { port: number }; const base = `http://127.0.0.1:${address.port}`;
  let code = 403;
  globalThis.fetch = async (input, options) => String(input).startsWith('https://generativelanguage.googleapis.com/') ? new Response(JSON.stringify({ error: key }), { status: code }) : originalFetch(input, options);
  try {
    let response = await originalFetch(base + '/api/settings/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }); assert.equal(response.status, 400); assert.ok(!(await response.text()).includes(key));
    code = 200; response = await originalFetch(base + '/api/settings/ai/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) }); assert.equal(response.status, 200); assert.equal((await response.json()).ok, true);
  } finally { globalThis.fetch = originalFetch; await new Promise<void>(r => server.close(() => r())); f.clean(); }
});
