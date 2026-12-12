const test = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { getWindowsUpdate, checkLatestWindowsUpdate } = require('../desktop/update-check.cjs');
const { WindowsUpdater } = require('../desktop/windows-updater.cjs');

const payload = Buffer.from('example installer content');
const fileName = 'Slide-to-Video-AI-Setup-1.5.0-x64.exe';
const url = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases/download/v1.5.0/' + fileName;
const asset = {
  name: fileName, state: 'uploaded', browser_download_url: url, size: payload.length,
  digest: 'sha256:' + createHash('sha256').update(payload).digest('hex'),
};
const release = { tag_name: 'v1.5.0', assets: [asset] };

test('desktop updates require a newer stable GitHub release with the expected Windows asset and digest', () => {
  assert.equal(getWindowsUpdate('1.4.0', release).version, '1.5.0');
  assert.equal(getWindowsUpdate('1.5.0', release), null);
  assert.equal(getWindowsUpdate('1.10.0', release), null);
  for (const changes of [{ draft: true }, { prerelease: true }, { tag_name: 'v1.5.0-beta' }, { assets: [] },
    { assets: [{ ...asset, browser_download_url: 'https://example.org/setup.exe' }] }]) {
    assert.equal(getWindowsUpdate('1.4.0', { ...release, ...changes }), null);
  }
  for (const changes of [{ state: 'new' }, { digest: '' }, { size: -1 }]) {
    assert.throws(() => getWindowsUpdate('1.4.0', { ...release, assets: [{ ...asset, ...changes }] }));
  }
});

async function fixture(t, respond) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 's2v-update-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const launched = [];
  const progress = [];
  const updater = new WindowsUpdater({
    directory, version: '1.4.0', onChange: state => progress.push(state.state),
    canRestart: async () => true, launch: async file => launched.push(file),
  });
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    if (String(input).includes('/releases/latest')) return Response.json(release);
    return respond(String(input), options.signal);
  });
  await updater.check();
  assert.equal(updater.status.state, 'available');
  return { updater, directory, progress, launched };
}

test('a rate-limited release check reads only the matching installer digest and size', async t => {
  const releaseRoot = 'https://github.com/minh-kendo25/Silde-to-Video-AI/releases';
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const target = String(input);
    if (target.startsWith('https://api.github.com/')) return new Response('', { status: 403 });
    if (target === releaseRoot + '/latest') return Response.redirect(releaseRoot + '/tag/v1.5.0');
    if (target === releaseRoot + '/expanded_assets/v1.5.0') {
      return new Response(`<li><span value="sha256:${'0'.repeat(64)}"></span></li>
        <li><a href="${new URL(url).pathname}"></a><span value="${asset.digest}"></span></li>`);
    }
    assert.equal(target, url);
    assert.equal(options.method, 'HEAD');
    return new Response(null, { headers: { 'content-length': String(asset.size) } });
  });
  assert.deepEqual(await checkLatestWindowsUpdate('1.4.0'), getWindowsUpdate('1.4.0', release));
  assert.equal(await checkLatestWindowsUpdate('1.5.0'), null);
});

test('one download blocks a busy restart and rechecks the file before launching', async t => {
  let requests = 0;
  const { updater, launched, progress } = await fixture(t, () => {
    requests++;
    return new Response(payload);
  });
  await Promise.all([updater.download(), updater.download(), updater.check()]);
  assert.equal(requests, 1);
  assert.ok(progress.includes('downloading'));
  assert.equal(updater.status.state, 'ready');
  updater.canRestart = async () => false;
  await updater.install();
  assert.equal(updater.status.reason, 'busy');
  assert.deepEqual(launched, []);
  updater.canRestart = async () => true;
  await fs.writeFile(updater.file, Buffer.alloc(payload.length));
  await updater.install();
  assert.equal(updater.status.reason, 'integrity');
  assert.deepEqual(launched, []);
  await updater.download();
  await Promise.all([updater.install(), updater.install()]);
  assert.deepEqual(launched, [updater.file]);
});

test('bad bytes and external redirects cannot be installed, and retry can recover', async t => {
  let attempt = 0;
  const { updater, directory, launched } = await fixture(t, destination => {
    assert.equal(destination, url);
    attempt++;
    if (attempt === 1) return Response.redirect('https://example.org/setup.exe', 302);
    return new Response(attempt === 2 ? Buffer.alloc(payload.length) : payload);
  });
  await updater.download();
  assert.equal(updater.status.reason, 'download');
  await updater.download();
  assert.equal(updater.status.reason, 'integrity');
  await updater.install();
  assert.deepEqual(launched, []);
  assert.deepEqual(await fs.readdir(directory), []);
  await updater.download();
  assert.equal(updater.status.state, 'ready');
});

test('cancel before opening a file leaves no partial installer', async t => {
  let started;
  const requested = new Promise(resolve => { started = resolve; });
  const { updater, directory } = await fixture(t, (_destination, signal) => {
    started();
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(payload.subarray(0, 3));
        signal.addEventListener('abort', () => controller.error(signal.reason));
      },
    }));
  });
  const download = updater.download();
  await requested;
  updater.cancel();
  await download;
  assert.equal(updater.status.state, 'available');
  assert.deepEqual(await fs.readdir(directory), []);
});

test('cancel while streaming releases the file before removing it', async t => {
  const { updater, directory } = await fixture(t, (_url, signal) => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(payload.subarray(0, 3));
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
  })));
  updater.onChange = status => {
    if (status.received > 0) setImmediate(() => updater.cancel());
  };
  await updater.download();
  assert.equal(updater.status.state, 'available');
  assert.deepEqual(await fs.readdir(directory), []);
});
