import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import JSZip from 'jszip';
const root = path.resolve(import.meta.dirname, '..');
const output = path.resolve(process.argv[2] || path.join(os.homedir(), 'Downloads', `Slide-to-Video-AI-Share-${new Date().toISOString().replace(/[:.]/g, '-')}.zip`));
if (!output.endsWith('.zip') || output.startsWith(root + path.sep)) throw new Error('Choose an output .zip outside this project.');
const zip = new JSZip();
const bundle = zip.folder('Slide-to-Video-AI');
function include(relative) {
  const absolute = path.join(root, relative);
  if (!fs.existsSync(absolute)) return;
  const info = fs.lstatSync(absolute);
  if (info.isSymbolicLink()) return;
  if (info.isDirectory()) { for (const name of fs.readdirSync(absolute)) include(path.join(relative, name)); return; }
  const normalized = relative.split(path.sep).join('/');
  if (/(^|\/)(data|node_modules|dist|\.git)(\/|$)/.test(normalized) || /(^|\/)\.env(?!\.example$)/.test(normalized)) throw new Error('Private path rejected.');
  bundle.file(normalized, fs.readFileSync(absolute));
}
for (const file of ['src', 'server', 'scripts', 'tests', 'docs', 'public', 'desktop', 'electron-builder.cjs', 'package.json', 'package-lock.json', 'index.html', 'tsconfig.json', 'vite.config.ts', 'metadata.json', 'server.ts', 'README.md', 'START-WINDOWS.cmd', '.gitignore']) include(file);
bundle.file('.env.example', '# Optional. Prefer the API key screen in the app.\nPORT=3000\nHOST=127.0.0.1\nGEMINI_API_KEY=\n');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } }));
console.log(`Share bundle: ${output}`);
console.log('Excluded: personal API keys, .env, projects, recordings, databases, node_modules, and Git history.');
