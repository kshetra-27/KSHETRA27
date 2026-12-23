import { cp, mkdir, rm } from 'node:fs/promises';

const root = new URL('../', import.meta.url);
const webDir = new URL('../www/', import.meta.url);

await rm(webDir, { recursive: true, force: true });
await mkdir(webDir, { recursive: true });

for (const file of [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'icon.svg',
  'icon-192.svg',
  'icon-512.svg',
  'icon-maskable.svg',
  'apple-touch-icon.svg'
]) {
  await cp(new URL(file, root), new URL(file, webDir));
}

console.log('Prepared KSHETRA27 web assets for the Android app.');
