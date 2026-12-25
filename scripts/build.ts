// Builds the whole site into .vercel/output, the layout Vercel deploys as is
// (https://vercel.com/docs/build-output-api): the screens as static files, and
// the API bundled into a single function.
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'vite';

const output = path.resolve(import.meta.dirname, '../.vercel/output');
const apiFunction = path.join(output, 'functions/api.func');
const json = (file: string, value: object) => writeFile(file, JSON.stringify(value, null, 2));

await rm(output, { recursive: true, force: true });
await build({ build: { outDir: path.join(output, 'static') } });
await build({
  configFile: false,
  ssr: { noExternal: true },
  build: {
    ssr: 'server/vercel.ts',
    target: 'node22',
    outDir: apiFunction,
    copyPublicDir: false,
    rollupOptions: { external: ['pg-native'], output: { entryFileNames: 'index.mjs', chunkFileNames: '[name].mjs' } },
  },
});

await json(path.join(apiFunction, '.vc-config.json'), {
  runtime: 'nodejs24.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  // Express reads the request body itself.
  shouldAddHelpers: false,
  // Frankfurt, next to the Supabase database.
  regions: ['fra1'],
  maxDuration: 30,
});
await json(path.join(output, 'config.json'), {
  version: 3,
  routes: [
    { src: '/api(?:/.*)?', dest: '/api' },
    { src: '/assets/.*', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true },
    { handle: 'filesystem' },
    // Every other address is a screen of the app.
    { src: '/.*', dest: '/index.html' },
  ],
});
