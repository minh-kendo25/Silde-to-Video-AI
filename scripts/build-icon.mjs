import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const directory = path.resolve(import.meta.dirname, '../desktop/assets');
const svg = fs.readFileSync(path.join(directory, 'icon.svg'), 'utf8');
const sizes = [16, 24, 32, 48, 64, 128, 256];
const frames = sizes.map(size => new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng());
const directoryEntries = Buffer.alloc(6 + 16 * frames.length);
directoryEntries.writeUInt16LE(1, 2); // ICO type.
directoryEntries.writeUInt16LE(frames.length, 4);
let offset = directoryEntries.length;
frames.forEach((data, index) => {
  const entry = 6 + 16 * index;
  directoryEntries[entry] = directoryEntries[entry + 1] = sizes[index] & 0xff;
  directoryEntries.writeUInt16LE(1, entry + 4);
  directoryEntries.writeUInt16LE(32, entry + 6);
  directoryEntries.writeUInt32LE(data.length, entry + 8);
  directoryEntries.writeUInt32LE(offset, entry + 12);
  offset += data.length;
});
fs.writeFileSync(path.join(directory, 'icon.png'), frames.at(-1));
fs.writeFileSync(path.join(directory, 'icon.ico'), Buffer.concat([directoryEntries, ...frames]));
