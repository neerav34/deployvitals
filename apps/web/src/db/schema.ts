import { sql } from 'drizzle-orm';
import { bigint, check, date, doublePrecision, index, integer, pgEnum, pgTable, primaryKey, smallint, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const vitalMetric = pgEnum('vital_metric', ['LCP', 'INP', 'CLS', 'FCP', 'TTFB']);
export const deviceClass = pgEnum('device_class', ['mobile', 'desktop']);

// Owner (user) column arrives with auth in M3.
export const sites = pgTable(
  'sites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // Public by design: it ships in every page's HTML. Abuse is bounded by origin allowlist + rate limits, not secrecy.
    publicKey: text('public_key').notNull().unique(),
    allowedOrigins: text('allowed_origins').array().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('sites_name_len', sql`length(${t.name}) BETWEEN 1 AND 100`),
    check('sites_origins_count', sql`cardinality(${t.allowedOrigins}) BETWEEN 1 AND 10`),
  ],
);

// Raw events, kept 7 days (retention job in M6). Feeds attribution and histogram-accuracy measurement.
export const vitalEvents = pgTable(
  'vital_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    path: text('path').notNull(),
    metric: vitalMetric('metric').notNull(),
    value: doublePrecision('value').notNull(),
    device: deviceClass('device').notNull(),
    release: text('release').notNull().default(''),
    target: text('target'),
  },
  (t) => [
    index('vital_events_site_time_idx').on(t.siteId, t.receivedAt),
    index('vital_events_release_idx').on(t.siteId, t.release, t.metric, t.path),
    check('vital_events_value_nonneg', sql`${t.value} >= 0`),
    check('vital_events_path_len', sql`length(${t.path}) <= 512`),
    check('vital_events_release_len', sql`length(${t.release}) <= 64`),
    check('vital_events_target_len', sql`length(${t.target}) <= 256`),
  ],
);

// Long-term storage: one row per (site, metric, UTC day, path, device, release, bucket) holding a count.
// Rows merge by addition, so ingest is a single atomic upsert and any time range or release is a SUM.
// Daily, not hourly: measured in M2, hourly cells held ~1 event per row at 100k page views/week (no saving at all);
// hourly views of the last 7 days come from raw events instead.
export const vitalHist = pgTable(
  'vital_hist',
  {
    siteId: uuid('site_id')
      .notNull()
      .references(() => sites.id, { onDelete: 'cascade' }),
    metric: vitalMetric('metric').notNull(),
    day: date('day', { mode: 'string' }).notNull(),
    path: text('path').notNull(),
    device: deviceClass('device').notNull(),
    release: text('release').notNull().default(''),
    bucket: smallint('bucket').notNull(),
    count: integer('count').notNull(),
  },
  (t) => [
    // Column order serves the main dashboard query: one site, one metric, a date range.
    primaryKey({ columns: [t.siteId, t.metric, t.day, t.path, t.device, t.release, t.bucket] }),
    index('vital_hist_release_idx').on(t.siteId, t.release, t.metric),
    check('vital_hist_count_pos', sql`${t.count} > 0`),
  ],
);
