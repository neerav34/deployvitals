// M5 experiment on REAL browser data: headless Chromium loads the demo page under three releases, and the
// dashboard's own comparison code judges them.
//   a1, a2: identical builds (150 ms of work per click)   -> should be "no_change" (A/A)
//   b:      slower build (180 ms of work per click)        -> INP should be flagged "regressed" vs a1
// Views are interleaved round-robin across releases so machine-load drift hits every release equally.
// Needs the app running against the same database, e.g.:
//   DATABASE_URL=postgres://localhost:5432/deployvitals npx next start -p 3000
//   node scripts/experiment-browser.ts [views-per-release=150] [app-url=http://localhost:3000]
import { chromium } from '@playwright/test';
import { and, eq } from 'drizzle-orm';
import { getDb } from '../src/db/index.ts';
import { sites } from '../src/db/schema.ts';
import { createSite, ensureUser } from '../src/sites/service.ts';
import { compareReleases } from '../src/stats/queries.ts';

const VIEWS = Number(process.argv[2] ?? 150);
const APP = process.argv[3] ?? 'http://localhost:3000';
const RELEASES = [
  { release: 'a1', block: 150 },
  { release: 'a2', block: 150 },
  { release: 'b', block: 180 },
];
const CONCURRENCY = 4;

const db = getDb();
const owner = await ensureUser(db, { id: 'experiment', email: 'experiment@deployvitals.invalid', name: 'experiment' });
await db.delete(sites).where(and(eq(sites.ownerId, owner), eq(sites.name, 'Browser experiment')));
const site = await createSite(db, owner, { name: 'Browser experiment', allowedOrigins: [new URL(APP).origin] });

const browser = await chromium.launch();
// The default headless UA contains "HeadlessChrome", which the collector drops as a bot.
const ua = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

const queue = Array.from({ length: VIEWS * RELEASES.length }, (_, i) => RELEASES[i % RELEASES.length]!);
let done = 0;
const t0 = performance.now();
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    const ctx = await browser.newContext({ userAgent: ua });
    for (let job = queue.shift(); job; job = queue.shift()) {
      const page = await ctx.newPage();
      await page.goto(`${APP}/demo?site=${site.publicKey}&release=${job.release}&block=${job.block}`);
      await page.click('#slow-button');
      await page.waitForTimeout(300);
      await page.close({ runBeforeUnload: true }); // hidden -> beacon
      if (++done % 50 === 0) process.stderr.write(`${done} views\n`);
    }
    await new Promise((r) => setTimeout(r, 1000)); // closing the context at once would kill the last page's beacon
    await ctx.close();
  }),
);
await browser.close();

const fmt = (x: number | null, d = 0) => (x === null ? '-' : x.toFixed(d));
console.log(`Real headless Chromium page views: ${VIEWS} per release, ${CONCURRENCY} at a time, ${((performance.now() - t0) / 1000).toFixed(0)} s.\n`);
console.log('| comparison | metric | base p75 | head p75 | change | n base / head | p-value | verdict |');
console.log('|---|---|---|---|---|---|---|---|');
for (const [base, head] of [['a1', 'a2'], ['a1', 'b']] as const) {
  for (const metric of ['INP', 'LCP', 'FCP', 'TTFB'] as const) {
    for (const row of await compareReleases(db, site.id, metric, base, head)) {
      console.log(
        `| ${base} vs ${head} | ${metric} | ${fmt(row.base.p75)} ms | ${fmt(row.head.p75)} ms | ${row.deltaPct === null ? '-' : `${(row.deltaPct * 100).toFixed(1)}%`} | ${row.base.n} / ${row.head.n} | ${row.pValue === null ? '-' : row.pValue.toExponential(1)} | ${row.verdict} |`,
      );
    }
  }
}
process.exit(0);
