import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import './build-ui.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = new URL('../dist/', import.meta.url);
await rm(dist, { recursive: true, force: true });
await mkdir(new URL('server/', dist), { recursive: true });

await build({
  absWorkingDir: root,
  entryPoints: ['worker/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  outfile: 'dist/server/index.js',
});
await cp(new URL('../drizzle/', import.meta.url), new URL('drizzle/', dist), { recursive: true });
console.log('Built portable Worker artifact in dist/server/index.js');
