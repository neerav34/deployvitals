import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/index.ts';
import { sites, vitalEvents, vitalHist } from '../src/db/schema.ts';
import { bucketOf } from '../src/stats/buckets.ts';
import { handleIngest } from '../src/ingest/handler.ts';
import { TEST_DB_URL } from './global-setup.ts';

const { db, close } = createDb(TEST_DB_URL, 2);
afterAll(close);

const KEY = 'dv_' + 'a'.repeat(22);
const ORIGIN = 'https://shop.example';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36';

function beacon(body: unknown, headers: Record<string, string> = {}) {
  return new Request('http://collector.test/api/ingest', {
    method: 'POST',
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'text/plain;charset=UTF-8', origin: ORIGIN, 'user-agent': CHROME, ...headers },
  });
}
const valid = { k: KEY, p: '/products/42?ref=ad', r: 'a1b2c3', e: [{ n: 'LCP', v: 1834.2, t: 'img.hero' }, { n: 'CLS', v: 0.04 }] };

async function errorCode(res: Response) {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE sites, vital_events, vital_hist CASCADE`);
  await db.insert(sites).values({ name: 'Shop', publicKey: KEY, allowedOrigins: [ORIGIN] });
});

describe('POST /api/ingest', () => {
  it('stores one row per event with normalized path, device and release', async () => {
    const res = await handleIngest(db, beacon(valid, { 'user-agent': ANDROID }));
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const rows = await db.select().from(vitalEvents).orderBy(vitalEvents.metric);
    expect(rows.map((r) => [r.metric, r.value, r.path, r.device, r.release, r.target])).toEqual([
      ['LCP', 1834.2, '/products/:id', 'mobile', 'a1b2c3', 'img.hero'],
      ['CLS', 0.04, '/products/:id', 'mobile', 'a1b2c3', null],
    ]);
  });

  it('defaults release to empty string when the SDK sends none', async () => {
    const { r: _omit, ...noRelease } = valid;
    expect((await handleIngest(db, beacon(noRelease))).status).toBe(204);
    const [row] = await db.select().from(vitalEvents).limit(1);
    expect(row?.release).toBe('');
  });

  it('rejects an unknown site key with 403', async () => {
    const res = await handleIngest(db, beacon({ ...valid, k: 'dv_' + 'b'.repeat(22) }));
    expect(res.status).toBe(403);
    expect(await errorCode(res)).toBe('unknown_site');
  });

  it('rejects origins not in the allowlist, and requests without Origin', async () => {
    const evil = await handleIngest(db, beacon(valid, { origin: 'https://evil.example' }));
    expect(evil.status).toBe(403);
    expect(await errorCode(evil)).toBe('origin_not_allowed');
    const noOrigin = new Request('http://collector.test/api/ingest', { method: 'POST', body: JSON.stringify(valid), headers: { 'user-agent': CHROME } });
    expect((await handleIngest(db, noOrigin)).status).toBe(403);
    expect(await db.$count(vitalEvents)).toBe(0);
  });

  it.each([
    ['invalid JSON', '{not json'],
    ['unknown metric', { ...valid, e: [{ n: 'FID', v: 10 }] }],
    ['negative value', { ...valid, e: [{ n: 'LCP', v: -1 }] }],
    ['CLS out of range', { ...valid, e: [{ n: 'CLS', v: 101 }] }],
    ['no events', { ...valid, e: [] }],
    ['too many events', { ...valid, e: Array.from({ length: 11 }, () => ({ n: 'LCP', v: 1 })) }],
    ['path not starting with /', { ...valid, p: 'products' }],
    ['release with spaces', { ...valid, r: 'v1 beta' }],
    ['malformed key', { ...valid, k: 'abc' }],
  ])('rejects %s with 400', async (_name, body) => {
    const res = await handleIngest(db, beacon(body));
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe('invalid_payload');
  });

  it('rejects bodies over 8 KB with 413, by header and by actual size', async () => {
    const big = { ...valid, e: [{ n: 'LCP', v: 1, t: 'x'.repeat(256) }], pad: 'y'.repeat(9000) };
    expect((await handleIngest(db, beacon(big))).status).toBe(413);
    expect((await handleIngest(db, beacon(valid, { 'content-length': '9000' }))).status).toBe(413);
  });

  it('answers bots with 204 but stores nothing', async () => {
    const res = await handleIngest(db, beacon(valid, { 'user-agent': 'Mozilla/5.0 HeadlessChrome/131' }));
    expect(res.status).toBe(204);
    expect(await db.$count(vitalEvents)).toBe(0);
  });

  it('returns 503 (not a crash) when the database is unreachable', async () => {
    const dead = createDb('postgres://localhost:1/nowhere', 1);
    const res = await handleIngest(dead.db, beacon(valid));
    expect(res.status).toBe(503);
    await dead.close();
  });
});

describe('histogram double write', () => {
  it('writes one histogram row per (metric, bucket), in the current hour', async () => {
    await handleIngest(db, beacon(valid));
    const rows = await db.select().from(vitalHist).orderBy(vitalHist.metric);
    expect(rows.map((r) => [r.metric, r.bucket, r.count, r.path, r.release])).toEqual([
      ['LCP', bucketOf('LCP', 1834.2), 1, '/products/:id', 'a1b2c3'],
      ['CLS', bucketOf('CLS', 0.04), 1, '/products/:id', 'a1b2c3'],
    ]);
    const hour = new Date(); // UTC hour boundary, while the test database runs in Asia/Kolkata
    hour.setUTCMinutes(0, 0, 0);
    expect(rows[0]!.hour.getTime()).toBe(hour.getTime());
  });

  it('merges repeated buckets by adding counts', async () => {
    await handleIngest(db, beacon(valid));
    await handleIngest(db, beacon(valid));
    const rows = await db.select().from(vitalHist);
    expect(rows.every((r) => r.count === 2)).toBe(true);
  });

  it('loses no updates and never deadlocks under 50 concurrent beacons', async () => {
    const concurrent = createDb(TEST_DB_URL, 10);
    // Same rows, alternating event order, so unsorted upserts would lock in opposite orders.
    const flipped = { ...valid, e: [...valid.e].reverse() };
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) => handleIngest(concurrent.db, beacon(i % 2 ? valid : flipped))),
    );
    await concurrent.close();
    expect(results.map((r) => r.status)).toEqual(Array(50).fill(204));
    const rows = await db.select().from(vitalHist);
    expect(rows.map((r) => r.count)).toEqual([50, 50]);
    expect(await db.$count(vitalEvents)).toBe(100);
  });

  it('rolls back raw events when the histogram write fails (no partial writes)', async () => {
    await db.execute(sql`ALTER TABLE vital_hist ADD CONSTRAINT test_force_failure CHECK (bucket < -100) NOT VALID`);
    try {
      const res = await handleIngest(db, beacon(valid));
      expect(res.status).toBe(503);
      expect(await db.$count(vitalEvents)).toBe(0);
    } finally {
      await db.execute(sql`ALTER TABLE vital_hist DROP CONSTRAINT test_force_failure`);
    }
  });
});
