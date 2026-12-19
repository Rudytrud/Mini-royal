import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const dist = new URL('./dist/', import.meta.url);
const { outputFiles: [bundle] } = await build({
  entryPoints: [fileURLToPath(new URL('./src/worker.ts', import.meta.url))],
  bundle: true, format: 'esm', platform: 'neutral', target: 'es2022', minify: true, write: false,
});
if (/document|window|localStorage/.test(bundle.text)) throw Error('Browser API in server bundle');
await mkdir(dist, { recursive: true });
await writeFile(new URL('worker.js', dist), bundle.contents);
await writeFile(new URL('metadata.json', dist), JSON.stringify({
  main_module: 'worker.js', compatibility_date: '2025-09-01',
  bindings: [
    { type: 'durable_object_namespace', name: 'ROOMS', class_name: 'ArenaRoom' },
    { type: 'durable_object_namespace', name: 'TOURNAMENT', class_name: 'TournamentDO' },
  ],
  migrations: { old_tag: 'v1', new_tag: 'v2', new_sqlite_classes: ['TournamentDO'] },
}, null, 2));
console.log('Worker bundle:', bundle.contents.length, 'bytes');
