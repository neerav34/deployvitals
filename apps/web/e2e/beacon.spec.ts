import { expect, test } from '@playwright/test';
import { createDb } from '../src/db/index.ts';
import { vitalEvents } from '../src/db/schema.ts';
import { E2E_DB_URL } from '../playwright.config.ts';

test('a real browser page view lands in Postgres with attribution and release', async ({ page }) => {
  const { db, close } = createDb(E2E_DB_URL, 1);
  try {
    let contentType = '';
    page.on('request', (r) => {
      if (r.url().endsWith('/api/ingest')) contentType = r.headers()['content-type'] ?? '';
    });
    await page.goto('/demo');
    await page.click('#slow-button'); // 150 ms of main-thread work -> INP
    await page.waitForTimeout(300);
    // Closing the tab makes the page hidden, which triggers the beacon. (Headless Chromium doesn't reliably
    // report requests from a page that is unloading, so the assertions below read the database instead.)
    await page.close({ runBeforeUnload: true });

    await expect
      .poll(async () => (await db.select().from(vitalEvents)).map((r) => r.metric).sort(), { timeout: 10_000 })
      .toEqual(expect.arrayContaining(['FCP', 'INP', 'LCP', 'TTFB']));

    const rows = await db.select().from(vitalEvents);
    expect(rows).toHaveLength(5); // one beacon: TTFB, FCP, LCP, CLS, INP - no duplicates from split beacons
    if (contentType) expect(contentType).toContain('text/plain'); // CORS-safelisted: no preflight
    for (const r of rows) {
      expect(r.path).toBe('/demo');
      expect(r.release).toBe('e2e-release');
      expect(r.device).toBe('desktop');
    }
    const inp = rows.find((r) => r.metric === 'INP');
    expect(inp!.value).toBeGreaterThanOrEqual(150);
    expect(inp!.target).toContain('slow-button');
    console.log('stored:', rows.map((r) => `${r.metric}=${r.value}${r.target ? ` (${r.target})` : ''}`).join(', '));
  } finally {
    await close();
  }
});
