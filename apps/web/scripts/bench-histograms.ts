// M2 benchmark: (1) percentile accuracy of the log-bucket histograms vs exact values, (2) Postgres storage per event,
// raw rows vs histogram rows. Values are SIMULATED from seeded log-normal distributions shaped like typical web
// vitals; the point is to measure the algorithm and the table layout, not to describe real traffic.
// Usage: node scripts/bench-histograms.ts [postgres-url]   (default postgres://localhost:5432/deployvitals_bench; the DB is created and wiped)
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createDb } from '../src/db/index.ts';
import { sites, vitalEvents, vitalHist } from '../src/db/schema.ts';
import { ensureUser } from '../src/sites/service.ts';
import type { MetricName } from '../src/ingest/validate.ts';
import { bucketOf, exactPercentile, percentileFromBuckets } from '../src/stats/buckets.ts';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const normal = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

// median, sigma, share of exact zeros
const SHAPES: Record<MetricName, [number, number, number]> = {
  LCP: [2400, 0.6, 0],
  INP: [180, 0.9, 0],
  CLS: [0.06, 1.0, 0.45],
  FCP: [1500, 0.6, 0],
  TTFB: [600, 0.7, 0],
};
const MAX: Record<MetricName, number> = { LCP: 120_000, INP: 60_000, CLS: 100, FCP: 120_000, TTFB: 120_000 };
function sample(metric: MetricName, r: () => number): number {
  const [median, sigma, zeros] = SHAPES[metric];
  if (r() < zeros) return 0;
  const v = median * Math.exp(sigma * normal(r));
  return Math.min(MAX[metric], metric === 'CLS' ? Math.round(v * 1e4) / 1e4 : Math.round(v * 10) / 10);
}

function accuracy() {
  console.log('\n## Percentile accuracy (simulated data, 50 seeds per cell)\n');
  console.log('| metric | n | quantile | mean error | max error |');
  console.log('|---|---|---|---|---|');
  for (const metric of ['LCP', 'INP', 'CLS'] as MetricName[]) {
    for (const n of [100, 1_000, 10_000]) {
      for (const q of [0.5, 0.75, 0.95]) {
        const errs: number[] = [];
        for (let seed = 1; seed <= 50; seed++) {
          const r = rng(seed * 1000 + n);
          const values = Array.from({ length: n }, () => sample(metric, r));
          const counts = new Map<number, number>();
          for (const v of values) counts.set(bucketOf(metric, v), (counts.get(bucketOf(metric, v)) ?? 0) + 1);
          const approx = percentileFromBuckets(metric, [...counts].map(([bucket, count]) => ({ bucket, count })), q)!;
          const exact = exactPercentile(values, q)!;
          // CLS sits near zero, where relative error is meaningless; report absolute error for it.
          errs.push(metric === 'CLS' ? Math.abs(approx - exact) : Math.abs(approx - exact) / exact);
        }
        const fmt = (x: number) => (metric === 'CLS' ? x.toFixed(5) : `${(x * 100).toFixed(3)}%`);
        const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
        console.log(`| ${metric} | ${n} | p${q * 100} | ${fmt(mean)} | ${fmt(Math.max(...errs))} |`);
      }
    }
  }
}

async function storage(url: string) {
  const dbName = new URL(url).pathname.slice(1);
  const admin = postgres(new URL('/postgres', url).href, { max: 1, onnotice: () => {} });
  const [exists] = await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
  if (!exists) await admin.unsafe(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  const { db, close } = createDb(url, 2);
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });

  console.log('\n## Storage per event (simulated: 7 days, 20 paths, 2 devices, 3 releases, 5 metrics per page view)\n');
  console.log('| page views | events | raw table+indexes | histogram table+indexes | histogram rows | raw bytes/event | histogram bytes/event | ratio |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const pageViews of [10_000, 100_000, 1_000_000]) {
    await db.execute(sql`TRUNCATE sites, vital_events, vital_hist CASCADE`);
    const ownerId = await ensureUser(db, { id: 'bench', email: 'bench@deployvitals.invalid', name: 'bench' });
    const [site] = await db.insert(sites).values({ ownerId, name: 'bench', publicKey: 'dv_' + 'b'.repeat(22), allowedOrigins: ['https://bench.test'] }).returning();
    const r = rng(pageViews);
    const start = Date.UTC(2026, 11, 1);
    const hist = new Map<string, number>();
    let batch: (typeof vitalEvents.$inferInsert)[] = [];
    const flush = async () => {
      if (batch.length) await db.insert(vitalEvents).values(batch);
      batch = [];
    };
    for (let i = 0; i < pageViews; i++) {
      const t = start + Math.floor(r() * 7 * 86_400_000);
      const day = new Date(t).toISOString().slice(0, 10);
      const path = `/page-${Math.floor(r() ** 2 * 20)}`; // skewed: a few pages get most traffic
      const device = r() < 0.6 ? 'mobile' : 'desktop';
      const release = `rel-${Math.min(2, Math.floor(((t - start) / (7 * 86_400_000)) * 3))}`;
      for (const metric of ['LCP', 'INP', 'CLS', 'FCP', 'TTFB'] as MetricName[]) {
        const value = sample(metric, r);
        batch.push({ siteId: site!.id, receivedAt: new Date(t), path, metric, value, device, release, target: metric === 'INP' ? 'button#buy' : null });
        const key = [metric, day, path, device, release, bucketOf(metric, value)].join('|');
        hist.set(key, (hist.get(key) ?? 0) + 1);
      }
      if (batch.length >= 5000) await flush();
    }
    await flush();
    const rows = [...hist].map(([key, count]) => {
      const [metric, day, path, device, release, bucket] = key.split('|');
      return { siteId: site!.id, metric: metric as MetricName, day: day!, path: path!, device: device as 'mobile' | 'desktop', release: release!, bucket: Number(bucket), count };
    });
    for (let i = 0; i < rows.length; i += 5000) await db.insert(vitalHist).values(rows.slice(i, i + 5000));
    await db.execute(sql`VACUUM ANALYZE vital_events`);
    await db.execute(sql`VACUUM ANALYZE vital_hist`);
    const [sizes] = (await db.execute(
      sql`SELECT pg_total_relation_size('vital_events')::bigint AS raw, pg_total_relation_size('vital_hist')::bigint AS hist`,
    )) as unknown as { raw: string; hist: string }[];
    const events = pageViews * 5;
    const raw = Number(sizes!.raw);
    const h = Number(sizes!.hist);
    const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)} MB`;
    console.log(`| ${pageViews.toLocaleString()} | ${events.toLocaleString()} | ${mb(raw)} | ${mb(h)} | ${rows.length.toLocaleString()} | ${(raw / events).toFixed(0)} | ${(h / events).toFixed(1)} | ${(raw / h).toFixed(1)}x |`);
  }
  await close();
}

accuracy();
await storage(process.argv[2] ?? 'postgres://localhost:5432/deployvitals_bench');
