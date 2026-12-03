import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

test('desktop data and credentials use a writable per-user root outside the install directory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 's2v-desktop-data-'));
  try {
    const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', `
      import { DATA_ROOT, ensureDataRoots } from './server/storage.ts';
      import { aiCredentialStore } from './server/aiCredentialStore.ts';
      ensureDataRoots();
      aiCredentialStore.add('desktop-storage-fixture-key-only');
      console.log(JSON.stringify({ root: DATA_ROOT, credentials: aiCredentialStore.file }));
    `], { cwd: process.cwd(), env: { ...process.env, S2V_DATA_DIR: dir }, encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    const paths = JSON.parse(result.stdout);
    assert.equal(paths.root, dir);
    assert.equal(paths.credentials, path.join(dir, 'settings', 'ai-credentials.json'));
    assert.ok(fs.statSync(path.join(dir, 'projects')).isDirectory());
    assert.equal(JSON.parse(fs.readFileSync(paths.credentials, 'utf8')).keys.length, 1);
  } finally {
    assert.equal(path.dirname(dir), os.tmpdir());
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
