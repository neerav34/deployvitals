import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb } from '../src/db/index.ts';
import { rateLimits, sites, vitalEvents, vitalHist } from '../src/db/schema.ts';
import { cronAuthorized, runRetention } from '../src/retention.ts';
import { ensureUser } from '../src/sites/service.ts';
import { TEST_DB_URL } from './global-setup.ts';

const { db, close } = createDb(TEST_DB_URL, 2);
afterAll(close);
let siteId: string;

beforeEach(async () => {
  await db.execute(sql`TRUNCATE "user", sites, vital_events, vital_hist, rate_limits CASCADE`);
  const ownerId = await ensureUser(db, { id: 'owner', email: 'o@test.invalid', name: 'O' });
  [{ id: siteId }] = (await db.insert(sites).values({ ownerId, name: 'S', publicKey: 'dv_' + 'r'.repeat(22), allowedOrigins: ['https://s.test'] }).returning({ id: sites.id })) as [{ id: string }];
});

const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
const utcDay = (days: number) => ago(days).toISOString().slice(0, 10);

describe('retention', () => {
  it('deletes only expired rows, in batches, and is idempotent', async () => {
    const event = (receivedAt: Date) => ({ siteId, receivedAt, path: '/', metric: 'LCP' as const, value: 1, device: 'desktop' as const });
    await db.insert(vitalEvents).values([...Array.from({ length: 25 }, () => event(ago(8))), event(ago(6.9)), event(ago(0))]);
    const cell = (day: string) => ({ siteId, metric: 'LCP' as const, day, path: '/', device: 'desktop' as const, release: '', bucket: 1, count: 1 });
    await db.insert(vitalHist).values([cell(utcDay(95)), cell(utcDay(89)), cell(utcDay(0))]);
    await db.insert(rateLimits).values([
      { siteId, windowStart: ago(1 / 12), count: 5 }, // 2 h old
      { siteId, windowStart: new Date(), count: 5 },
    ]);

    const result = await runRetention(db, { batch: 10 }); // 25 expired events -> 3 batches
    expect(result).toMatchObject({ events: 25, histogramRows: 1, rateLimitRows: 1, complete: true });
    expect(await db.$count(vitalEvents)).toBe(2);
    expect(await db.$count(vitalHist)).toBe(2);
    expect(await db.$count(rateLimits)).toBe(1);

    expect(await runRetention(db)).toMatchObject({ events: 0, histogramRows: 0, rateLimitRows: 0 });
  });

  it('cron auth needs the exact bearer secret, and a configured one', () => {
    const req = (h?: string) => new Request('http://x/api/cron/retention', { headers: h ? { authorization: h } : {} });
    const secret = 'a-cron-secret-of-some-length';
    expect(cronAuthorized(req(`Bearer ${secret}`), secret)).toBe(true);
    expect(cronAuthorized(req(`Bearer ${secret}x`), secret)).toBe(false);
    expect(cronAuthorized(req(), secret)).toBe(false);
    expect(cronAuthorized(req('Bearer '), '')).toBe(false); // unset secret -> disabled, never open
    expect(cronAuthorized(req('Bearer short'), 'short')).toBe(false);
  });
});
