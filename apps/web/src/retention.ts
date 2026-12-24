import { timingSafeEqual } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Db } from './db/index.ts';

export const RAW_EVENT_DAYS = 7; // raw rows only feed the 24h views and attribution (7 days)
export const HISTOGRAM_DAYS = 90; // longest dashboard range

/**
 * Deletes expired data. Raw events go in batches so one run never holds a huge lock or WAL burst, and the time
 * budget keeps a run inside a serverless function's limit; whatever is left goes on the next daily run.
 */
export async function runRetention(db: Db, { batch = 5000, budgetMs = 20_000 } = {}) {
  const started = Date.now();
  let events = 0;
  for (;;) {
    const rows = await db.execute(sql`
      DELETE FROM vital_events WHERE id IN (
        SELECT id FROM vital_events WHERE received_at < now() - make_interval(days => ${RAW_EVENT_DAYS}) LIMIT ${batch}
      )`);
    events += rows.count;
    if (rows.count < batch || Date.now() - started > budgetMs) break;
  }
  const hist = await db.execute(
    sql`DELETE FROM vital_hist WHERE day < (now() AT TIME ZONE 'UTC')::date - ${HISTOGRAM_DAYS}::int`,
  );
  const limits = await db.execute(sql`DELETE FROM rate_limits WHERE window_start < now() - interval '1 hour'`);
  return { events, histogramRows: hist.count, rateLimitRows: limits.count, complete: Date.now() - started <= budgetMs, ms: Date.now() - started };
}

/** Vercel Cron sends "Authorization: Bearer $CRON_SECRET". Without a configured secret the job is disabled. */
export function cronAuthorized(req: Request, secret = process.env.CRON_SECRET): boolean {
  if (!secret || secret.length < 16) return false;
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return got.length === want.length && timingSafeEqual(got, want);
}
