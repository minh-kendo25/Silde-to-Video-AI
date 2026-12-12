const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const { checkLatestWindowsUpdate, fetchReleaseAsset } = require('./update-check.cjs');

async function verifyInstaller(file, release) {
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.size !== release.size) return false;
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex') === release.digest;
}

// Only the main process owns the release URL, digest and executable path.
class WindowsUpdater {
  constructor({ version, directory, onChange, launch, canRestart }) {
    this.version = version;
    this.directory = directory;
    this.onChange = onChange;
    this.launch = launch;
    this.canRestart = canRestart;
    this.status = { state: 'idle' };
  }

  publish(state, extra = {}) {
    const info = this.release ? { version: this.release.version, size: this.release.size } : {};
    this.status = { state, ...info, ...extra };
    this.onChange(this.status);
  }

  async check() {
    if (['checking', 'downloading', 'installing', 'ready'].includes(this.status.state)) return;
    this.release = null;
    this.publish('checking');
    try {
      this.release = await checkLatestWindowsUpdate(this.version);
      if (!this.release) return this.publish('current');
      // A single cache slot keeps previous installers from accumulating across releases.
      this.file = path.join(this.directory, 'Slide-to-Video-AI-Setup-x64.exe');
      const cached = await verifyInstaller(this.file, this.release).catch(() => false);
      this.publish(cached ? 'ready' : 'available');
    } catch {
      this.publish('failed', { reason: 'check' });
    }
  }

  cancel() {
    this.controller?.abort();
  }

  async download() {
    if (!this.release || !['available', 'failed'].includes(this.status.state)) return;
    const controller = new AbortController();
    this.controller = controller;
    const partial = this.file + '.part';
    this.publish('downloading', { received: 0 });
    let received = 0;
    let lastProgress = 0;
    let reason = 'download';
    try {
      await fs.mkdir(this.directory, { recursive: true });
      await fs.rm(partial, { force: true });
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(30 * 60 * 1000)]);
      const { body: stream } = await fetchReleaseAsset(this.release.url, signal);
      const hash = createHash('sha256');
      const report = () => this.publish('downloading', { received });
      const expected = this.release.size;
      async function* track(source) {
        for await (const chunk of source) {
          received += chunk.length;
          if (received > expected) throw new Error('Installer exceeds the expected size.');
          hash.update(chunk);
          if (Date.now() - lastProgress > 150) {
            report();
            lastProgress = Date.now();
          }
          yield chunk;
        }
      }
      signal.throwIfAborted();
      // Opening first prevents a cancelled stream from creating the file after cleanup.
      const handle = await fs.open(partial, 'wx');
      try {
        await pipeline(stream, track, handle.createWriteStream(), { signal });
      } finally {
        await handle.close();
      }
      signal.throwIfAborted();
      reason = 'integrity';
      if (received !== this.release.size || hash.digest('hex') !== this.release.digest) {
        throw new Error('Incorrect installer digest.');
      }
      reason = 'download';
      await fs.rename(partial, this.file);
      this.publish('ready');
    } catch {
      await fs.rm(partial, { force: true }).catch(() => {});
      if (controller.signal.aborted) this.publish('available');
      else this.publish('failed', { reason });
    } finally {
      this.controller = null;
    }
  }

  async install() {
    if (this.status.state !== 'ready') return;
    this.publish('installing');
    try {
      if (!await verifyInstaller(this.file, this.release).catch(() => false)) {
        return this.publish('failed', { reason: 'integrity' });
      }
      if (!await this.canRestart()) return this.publish('ready', { reason: 'busy' });
      await this.launch(this.file);
    } catch {
      this.publish('ready', { reason: 'launch' });
    }
  }
}

module.exports = { WindowsUpdater };
