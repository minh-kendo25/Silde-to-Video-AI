import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const outdir = path.join(root, 'desktop-runtime');
await fs.mkdir(outdir, { recursive: true });
// Keep native modules and FFmpeg as real files; bundle our TypeScript for Node.
for (const [entry, outfile] of [['server.ts', 'server.mjs'], ['server/renderWorker.mjs', 'renderWorker.mjs']]) {
  await build({
    absWorkingDir: root, entryPoints: [entry], outfile: path.join(outdir, outfile),
    bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external',
    banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  });
}
console.log('Desktop server and render worker built.');
