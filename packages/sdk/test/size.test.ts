import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';

// Budget for the script-tag build (SDK + web-vitals attribution, minified). Run `npm run build` first.
const BUDGET_GZIP_BYTES = 7 * 1024;

it('script-tag build stays within the gzip size budget', () => {
  const file = new URL('../dist/deployvitals.iife.js', import.meta.url);
  const gz = gzipSync(readFileSync(file), { level: 9 }).length;
  console.log(`deployvitals.iife.js: ${gz} bytes gzipped (budget ${BUDGET_GZIP_BYTES})`);
  expect(gz).toBeLessThanOrEqual(BUDGET_GZIP_BYTES);
});
