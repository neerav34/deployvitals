import { defineConfig } from 'tsup';

export default defineConfig([
  // npm build: ESM + types; web-vitals stays a dependency so apps don't bundle it twice.
  { entry: ['src/index.ts'], format: ['esm'], dts: true, clean: true, target: 'es2020' },
  // Script-tag build: one self-contained minified file, served by the collector as /v.js.
  {
    entry: { 'deployvitals.iife': 'src/script.ts' },
    format: ['iife'],
    minify: true,
    noExternal: ['web-vitals'],
    target: 'es2020',
    outExtension: () => ({ js: '.js' }),
  },
]);
