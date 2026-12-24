import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Deps } from '../src/api/http.ts';
import * as read from '../src/api/read.ts';
import { createAuth } from '../src/auth.ts';
import { createDb } from '../src/db/index.ts';
import { releases, sites, vitalEvents, vitalHist } from '../src/db/schema.ts';
import { ensureUser } from '../src/sites/service.ts';
import { bucketOf } from '../src/stats/buckets.ts';
import * as q from '../src/stats/queries.ts';
import { TEST_DB_URL } from './global-setup.ts';

const { db, close } = createDb(TEST_DB_URL, 2);
afterAll(close);
const deps: Deps = { db, auth: createAuth(db, { secret: 'test-secret-that-is-at-least-32-characters-long', baseURL: 'http://app.test' }) };

const dayAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
let siteId: string;

/** Adds `count` histogram samples of `value` for a page. */
async function hist(o: { metric?: 'INP' | 'LCP' | 'TTFB'; value: number; count: number; day?: string; path?: string; device?: 'mobile' | 'desktop'; release?: string }) {
  const metric = o.metric ?? 'INP';
  await db
    .insert(vitalHist)
    .values({ siteId, metric, day: o.day ?? dayAgo(0), path: o.path ?? '/', device: o.device ?? 'desktop', release: o.release ?? '', bucket: bucketOf(metric, o.value), count: o.count })
    .onConflictDoUpdate({
      target: [vitalHist.siteId, vitalHist.metric, vitalHist.day, vitalHist.path, vitalHist.device, vitalHist.release, vitalHist.bucket],
      set: { count: sql`${vitalHist.count} + excluded.count` },
    });
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE "user", sites, vital_events, vital_hist, releases CASCADE`);
  const ownerId = await ensureUser(db, { id: 'owner', email: 'o@test.invalid', name: 'O' });
  [{ id: siteId }] = (await db.insert(sites).values({ ownerId, name: 'S', publicKey: 'dv_' + 'q'.repeat(22), allowedOrigins: ['https://s.test'] }).returning({ id: sites.id })) as [{ id: string }];
});

const near = (actual: number | null, expected: number) => expect(Math.abs(actual! - expected) / expected).toBeLessThanOrEqual(0.01);

describe('dashboard queries', () => {
  it('pages: p75 per path within the range, busiest first, with the device filter', async () => {
    await hist({ value: 100, count: 30, path: '/a' });
    await hist({ value: 400, count: 10, path: '/a' }); // /a: 30x100 + 10x400 -> p75 = 100
    await hist({ value: 300, count: 5, path: '/b', device: 'mobile' });
    await hist({ value: 900, count: 50, path: '/old', day: dayAgo(10) }); // outside 7d
    const rows = await q.pages(db, siteId, 'INP', '7d');
    expect(rows.map((r) => [r.path, r.n, r.rating])).toEqual([['/a', 40, 'good'], ['/b', 5, 'needs-improvement']]);
    near(rows[0]!.p75, 100);
    expect((await q.pages(db, siteId, 'INP', '7d', 'mobile')).map((r) => r.path)).toEqual(['/b']);
    expect((await q.pages(db, siteId, 'INP', '30d')).map((r) => r.path)).toContain('/old');
  });

  it('24h range reads exact values from raw events', async () => {
    await db.insert(vitalEvents).values([100, 200, 300, 400].map((value) => ({ siteId, path: '/x', metric: 'INP' as const, value, device: 'desktop' as const })));
    const [row] = await q.pages(db, siteId, 'INP', '24h');
    expect(row).toMatchObject({ path: '/x', p75: 300, n: 4 }); // nearest rank: ceil(0.75*4)=3rd value
    const o = await q.overview(db, siteId, '24h');
    expect(o.INP).toMatchObject({ p75: 300, n: 4 });
    expect(o.LCP).toEqual({ p75: null, n: 0, rating: null });
  });

  it('timeseries: one point per day (gaps included) or per hour for 24h', async () => {
    await hist({ value: 150, count: 3, day: dayAgo(2) });
    const daily = await q.timeseries(db, siteId, 'INP', '7d');
    expect(daily).toHaveLength(7);
    expect(daily.at(-1)!.t).toBe(dayAgo(0));
    expect(daily.filter((p) => p.n > 0).map((p) => p.t)).toEqual([dayAgo(2)]);
    expect(daily.find((p) => p.n === 0)!.p75).toBeNull();
    expect(await q.timeseries(db, siteId, 'INP', '24h')).toHaveLength(24);
  });

  it('releases: newest first, with page views from TTFB counts', async () => {
    await db.insert(releases).values([
      { siteId, release: 'v1', firstSeenAt: new Date(Date.now() - 2 * 86_400_000) },
      { siteId, release: 'v2', firstSeenAt: new Date() },
    ]);
    await hist({ metric: 'TTFB', value: 300, count: 7, release: 'v2' });
    expect((await q.listReleases(db, siteId)).map((r) => [r.release, r.pageViews])).toEqual([['v2', 7], ['v1', 0]]);
  });

  it('compareReleases flags the regressed page', async () => {
    for (let i = 0; i < 20; i++) {
      await hist({ value: 100 + i * 5, count: 10, release: 'v1', path: '/checkout' });
      await hist({ value: 250 + i * 10, count: 10, release: 'v2', path: '/checkout' });
      await hist({ value: 100 + i * 5, count: 10, release: 'v1', path: '/home' });
      await hist({ value: 100 + i * 5, count: 10, release: 'v2', path: '/home' });
    }
    const pagesCmp = await q.compareReleases(db, siteId, 'INP', 'v1', 'v2');
    expect(pagesCmp.map((p) => [p.path, p.verdict])).toEqual([['/checkout', 'regressed'], ['/home', 'no_change']]);
  });

  it('attribution ranks the elements behind slow values', async () => {
    const ev = (value: number, target: string | null) => ({ siteId, path: '/p', metric: 'INP' as const, value, device: 'desktop' as const, target });
    await db.insert(vitalEvents).values([ev(600, 'button#buy'), ev(700, 'button#buy'), ev(450, 'a.menu'), ev(50, 'button#buy'), ev(80, null)]);
    const a = await q.attribution(db, siteId, 'INP', '/p');
    expect(a.basis).toBe('slow');
    expect(a.rows.map((r) => [r.target, r.n])).toEqual([['button#buy', 2], ['a.menu', 1]]);
    expect(a.rows[0]!.share).toBeCloseTo(2 / 3);
  });

  it('lastEventAt is null until data arrives', async () => {
    expect(await q.lastEventAt(db, siteId)).toBeNull();
    await db.insert(vitalEvents).values({ siteId, path: '/', metric: 'LCP', value: 1, device: 'desktop' });
    expect(await q.lastEventAt(db, siteId)).not.toBeNull();
  });
});

describe('read APIs', () => {
  const get = (path: string) => new Request(`http://app.test${path}`);

  it('hide private sites from anonymous readers (404) and serve public ones', async () => {
    expect((await read.summary(deps, get('/x?metric=INP'), siteId)).status).toBe(404);
    await db.update(sites).set({ isPublic: true });
    const res = await read.summary(deps, get('/x?metric=INP&range=30d'), siteId);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual([]);
  });

  it('validate query parameters (400)', async () => {
    await db.update(sites).set({ isPublic: true });
    expect((await read.summary(deps, get('/x?metric=FID'), siteId)).status).toBe(400);
    expect((await read.summary(deps, get('/x?metric=INP&range=1y'), siteId)).status).toBe(400);
    expect((await read.compare(deps, get('/x?metric=INP&base=v1&head=bad%20name'), siteId)).status).toBe(400);
  });
});
