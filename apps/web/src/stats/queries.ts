import { type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { METRICS, type MetricName } from '../ingest/validate.ts';
import { percentileFromBuckets } from './buckets.ts';
import { type CompareRow, comparePages, type PageComparison } from './compare.ts';
import { type Rating, rating, THRESHOLDS } from './thresholds.ts';

/** '24h' reads raw events (exact, hourly); longer ranges read daily histograms (UTC days, today included). */
export const RANGES = { '24h': 1, '7d': 7, '30d': 30, '90d': 90 } as const;
export type Range = keyof typeof RANGES;
export type Device = 'mobile' | 'desktop';

type Rows<T> = T[];
const exec = async <T>(db: Db, q: SQL) => (await db.execute(q)) as unknown as Rows<T>;

const deviceFilter = (device?: Device) => (device ? sql` AND device = ${device}` : sql``);
const pathFilter = (path?: string) => (path ? sql` AND path = ${path}` : sql``);
const sinceDay = (range: Range) => sql`(now() AT TIME ZONE 'UTC')::date - ${RANGES[range] - 1}::int`;

export interface Stat {
  p75: number | null;
  n: number;
  rating: Rating | null;
}
const stat = (metric: MetricName, p75: number | null, n: number): Stat => ({ p75, n, rating: p75 === null ? null : rating(metric, p75) });

/** p75 of every metric across the site: the headline cards. */
export async function overview(db: Db, siteId: string, range: Range, device?: Device): Promise<Record<MetricName, Stat>> {
  const out = {} as Record<MetricName, Stat>;
  if (range === '24h') {
    const rows = await exec<{ metric: MetricName; p75: number; n: string }>(db, sql`
      SELECT metric, percentile_disc(0.75) WITHIN GROUP (ORDER BY value) AS p75, count(*) AS n
      FROM vital_events
      WHERE site_id = ${siteId} AND received_at > now() - interval '24 hours'${deviceFilter(device)}
      GROUP BY metric`);
    for (const m of METRICS) {
      const r = rows.find((x) => x.metric === m);
      out[m] = stat(m, r ? Number(r.p75) : null, r ? Number(r.n) : 0);
    }
    return out;
  }
  const rows = await exec<{ metric: MetricName; bucket: number; n: string }>(db, sql`
    SELECT metric, bucket, sum(count) AS n FROM vital_hist
    WHERE site_id = ${siteId} AND day >= ${sinceDay(range)}${deviceFilter(device)}
    GROUP BY metric, bucket`);
  for (const m of METRICS) {
    const buckets = rows.filter((r) => r.metric === m).map((r) => ({ bucket: r.bucket, count: Number(r.n) }));
    out[m] = stat(m, percentileFromBuckets(m, buckets, 0.75), buckets.reduce((s, b) => s + b.count, 0));
  }
  return out;
}

export interface PageStat extends Stat {
  path: string;
}

/** p75 per page for one metric, busiest pages first (top 200). */
export async function pages(db: Db, siteId: string, metric: MetricName, range: Range, device?: Device): Promise<PageStat[]> {
  if (range === '24h') {
    const rows = await exec<{ path: string; p75: number; n: string }>(db, sql`
      SELECT path, percentile_disc(0.75) WITHIN GROUP (ORDER BY value) AS p75, count(*) AS n
      FROM vital_events
      WHERE site_id = ${siteId} AND metric = ${metric} AND received_at > now() - interval '24 hours'${deviceFilter(device)}
      GROUP BY path ORDER BY n DESC, path LIMIT 200`);
    return rows.map((r) => ({ path: r.path, ...stat(metric, Number(r.p75), Number(r.n)) }));
  }
  const rows = await exec<{ path: string; bucket: number; n: string }>(db, sql`
    SELECT path, bucket, sum(count) AS n FROM vital_hist
    WHERE site_id = ${siteId} AND metric = ${metric} AND day >= ${sinceDay(range)}${deviceFilter(device)}
    GROUP BY path, bucket`);
  const byPath = new Map<string, { bucket: number; count: number }[]>();
  for (const r of rows) byPath.set(r.path, [...(byPath.get(r.path) ?? []), { bucket: r.bucket, count: Number(r.n) }]);
  return [...byPath]
    .map(([path, b]) => ({ path, ...stat(metric, percentileFromBuckets(metric, b, 0.75), b.reduce((s, x) => s + x.count, 0)) }))
    .sort((a, b) => b.n - a.n || a.path.localeCompare(b.path))
    .slice(0, 200);
}

export interface Point {
  t: string;
  p75: number | null;
  n: number;
}

/** p75 over time: hourly for '24h' (raw events), daily otherwise (histograms). Empty periods are included as gaps. */
export async function timeseries(db: Db, siteId: string, metric: MetricName, range: Range, opts: { path?: string; device?: Device } = {}): Promise<Point[]> {
  if (range === '24h') {
    const rows = await exec<{ t: Date; p75: number | null; n: string }>(db, sql`
      WITH hours AS (
        SELECT generate_series(date_trunc('hour', now() - interval '23 hours', 'UTC'), date_trunc('hour', now(), 'UTC'), interval '1 hour') AS t
      )
      SELECT hours.t, percentile_disc(0.75) WITHIN GROUP (ORDER BY e.value) AS p75, count(e.value) AS n
      FROM hours LEFT JOIN vital_events e
        ON e.site_id = ${siteId} AND e.metric = ${metric} AND date_trunc('hour', e.received_at, 'UTC') = hours.t
           ${opts.path ? sql`AND e.path = ${opts.path}` : sql``} ${opts.device ? sql`AND e.device = ${opts.device}` : sql``}
      GROUP BY hours.t ORDER BY hours.t`);
    return rows.map((r) => ({ t: new Date(r.t).toISOString(), p75: r.p75 === null ? null : Number(r.p75), n: Number(r.n) }));
  }
  const rows = await exec<{ day: string; bucket: number; n: string }>(db, sql`
    SELECT day::text AS day, bucket, sum(count) AS n FROM vital_hist
    WHERE site_id = ${siteId} AND metric = ${metric} AND day >= ${sinceDay(range)}${pathFilter(opts.path)}${deviceFilter(opts.device)}
    GROUP BY day, bucket`);
  const byDay = new Map<string, { bucket: number; count: number }[]>();
  for (const r of rows) byDay.set(r.day, [...(byDay.get(r.day) ?? []), { bucket: r.bucket, count: Number(r.n) }]);
  const days: Point[] = [];
  const today = new Date(new Date().toISOString().slice(0, 10));
  for (let i = RANGES[range] - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86_400_000).toISOString().slice(0, 10);
    const b = byDay.get(d) ?? [];
    days.push({ t: d, p75: percentileFromBuckets(metric, b, 0.75), n: b.reduce((s, x) => s + x.count, 0) });
  }
  return days;
}

export interface ReleaseInfo {
  release: string;
  firstSeenAt: string;
  pageViews: number;
}

/** Releases newest first. Page views = TTFB samples (every page view reports TTFB once). */
export async function listReleases(db: Db, siteId: string): Promise<ReleaseInfo[]> {
  const rows = await exec<{ release: string; first_seen_at: Date; page_views: string | null }>(db, sql`
    SELECT r.release, r.first_seen_at,
           (SELECT sum(h.count) FROM vital_hist h WHERE h.site_id = r.site_id AND h.release = r.release AND h.metric = 'TTFB') AS page_views
    FROM releases r WHERE r.site_id = ${siteId}
    ORDER BY r.first_seen_at DESC, r.release LIMIT 50`);
  return rows.map((r) => ({ release: r.release, firstSeenAt: new Date(r.first_seen_at).toISOString(), pageViews: Number(r.page_views ?? 0) }));
}

/** Per-page comparison of two releases over all retained histogram data. */
export async function compareReleases(db: Db, siteId: string, metric: MetricName, base: string, head: string, device?: Device): Promise<PageComparison[]> {
  const rows = await exec<{ path: string; release: string; bucket: number; n: string }>(db, sql`
    SELECT path, release, bucket, sum(count) AS n FROM vital_hist
    WHERE site_id = ${siteId} AND metric = ${metric} AND release IN (${base}, ${head})${deviceFilter(device)}
    GROUP BY path, release, bucket`);
  const compareRows: CompareRow[] = rows.map((r) => ({ path: r.path, side: r.release === head ? 'head' : 'base', bucket: r.bucket, count: Number(r.n) }));
  return comparePages(metric, compareRows);
}

export interface AttributionRow {
  target: string;
  n: number;
  share: number;
  p75: number;
}

/**
 * Which elements caused the slow values for one page (raw events, last 7 days). "Slow" = worse than the metric's
 * "good" threshold; if nothing was slow, it ranks all values instead and says so.
 */
export async function attribution(db: Db, siteId: string, metric: MetricName, path: string, release?: string): Promise<{ basis: 'slow' | 'all'; rows: AttributionRow[] }> {
  const good = THRESHOLDS[metric][0];
  const rows = await exec<{ target: string; n: string; p75: number; total: string; basis: 'slow' | 'all' }>(db, sql`
    WITH ev AS (
      SELECT coalesce(target, '(no element reported)') AS target, value FROM vital_events
      WHERE site_id = ${siteId} AND metric = ${metric} AND path = ${path}
        AND received_at > now() - interval '7 days' ${release ? sql`AND release = ${release}` : sql``}
    ),
    slow AS (SELECT * FROM ev WHERE value > ${good}),
    pool AS (
      SELECT target, value, 'slow' AS basis FROM slow
      UNION ALL
      SELECT target, value, 'all' FROM ev WHERE NOT EXISTS (SELECT 1 FROM slow)
    )
    SELECT target, count(*) AS n, percentile_disc(0.75) WITHIN GROUP (ORDER BY value) AS p75,
           (SELECT count(*) FROM pool) AS total, min(basis) AS basis
    FROM pool GROUP BY target ORDER BY n DESC, target LIMIT 5`);
  const total = Number(rows[0]?.total ?? 0);
  return {
    basis: rows[0]?.basis ?? 'all',
    rows: rows.map((r) => ({ target: r.target, n: Number(r.n), share: total ? Number(r.n) / total : 0, p75: Number(r.p75) })),
  };
}

/** Time of the most recent event, for the "waiting for first data" state. */
export async function lastEventAt(db: Db, siteId: string): Promise<string | null> {
  const [row] = await exec<{ t: Date | null }>(db, sql`SELECT max(received_at) AS t FROM vital_events WHERE site_id = ${siteId}`);
  return row?.t ? new Date(row.t).toISOString() : null;
}
