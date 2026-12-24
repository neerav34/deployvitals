import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { rateLimits, releases, sites, vitalEvents, vitalHist } from '../db/schema.ts';
import { bucketOf } from '../stats/buckets.ts';
import { deviceFromUserAgent, isBot, normalizePath } from './normalize.ts';
import { MAX_BODY_BYTES, payloadSchema } from './validate.ts';

function error(status: number, code: string, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}

export interface IngestLimits {
  /** Beacons per site per minute; above this the collector answers 429. */
  perMinute: number;
  /** Distinct paths stored per site; later new paths are recorded as '(other)'. */
  pathCap: number;
}

export const defaultLimits = (): IngestLimits => ({
  perMinute: Number(process.env.RATE_LIMIT_PER_MINUTE) || 600,
  pathCap: 1000,
});

export const OTHER_PATH = '(other)';

/** Counts this beacon in the site's current UTC minute and returns the new total (one atomic upsert). */
async function countBeacon(db: Db, siteId: string): Promise<number> {
  const [row] = await db
    .insert(rateLimits)
    .values({ siteId, windowStart: sql`date_trunc('minute', now(), 'UTC')`, count: 1 })
    .onConflictDoUpdate({ target: [rateLimits.siteId, rateLimits.windowStart], set: { count: sql`${rateLimits.count} + 1` } })
    .returning({ count: rateLimits.count });
  return row!.count;
}

/**
 * Returns the path to store: itself if already known or if the site is under its cap (registering it), else '(other)'.
 * shortcut: two concurrent new paths at the boundary can both get in (cap + a few); fine for a storage guard.
 */
async function capPath(db: Db, siteId: string, path: string, cap: number): Promise<string> {
  const known = sql`SELECT 1 FROM site_paths WHERE site_id = ${siteId} AND path = ${path}`;
  if ((await db.execute(known)).length > 0) return path; // common case: one indexed read, no write
  const inserted = await db.execute(sql`
    INSERT INTO site_paths (site_id, path)
    SELECT ${siteId}, ${path}
    WHERE (SELECT count(*) FROM site_paths WHERE site_id = ${siteId}) < ${cap}
    ON CONFLICT DO NOTHING
    RETURNING 1`);
  if (inserted.length > 0) return path;
  // Nothing inserted: over the cap, or a concurrent beacon inserted this path first (our INSERT waited for its commit
  // and skipped). A new statement gets a new snapshot that sees that commit; checking inside the INSERT's own
  // statement would not, which a 50-way concurrency test caught as paths wrongly stored as '(other)'.
  return (await db.execute(known)).length > 0 ? path : OTHER_PATH;
}

/**
 * POST /api/ingest. Takes a plain Request so tests can call it without a running server.
 * Body is JSON sent as text/plain by the SDK (avoids a CORS preflight during page unload).
 */
export async function handleIngest(db: Db, req: Request, limits: IngestLimits = defaultLimits()): Promise<Response> {
  const declared = Number(req.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return error(413, 'payload_too_large', `body exceeds ${MAX_BODY_BYTES} bytes`);
  // shortcut: a chunked body without content-length is read fully before the size check; the platform's
  // own body limit (4.5 MB on Vercel) bounds it. Stream-and-abort if this endpoint ever runs elsewhere.
  const text = await req.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return error(413, 'payload_too_large', `body exceeds ${MAX_BODY_BYTES} bytes`);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return error(400, 'invalid_payload', 'body is not valid JSON');
  }
  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return error(400, 'invalid_payload', `${issue?.path.join('.') || 'body'}: ${issue?.message ?? 'invalid'}`);
  }
  const payload = parsed.data;

  let site: { id: string; allowedOrigins: string[] } | undefined;
  try {
    [site] = await db
      .select({ id: sites.id, allowedOrigins: sites.allowedOrigins })
      .from(sites)
      .where(eq(sites.publicKey, payload.k))
      .limit(1);
  } catch (err) {
    console.error(JSON.stringify({ msg: 'ingest_site_lookup_failed', err: String(err) }));
    return error(503, 'unavailable', 'could not look up site');
  }
  if (!site) return error(403, 'unknown_site', 'no site with this key');

  // Browsers always send Origin on cross-origin POSTs (and on same-origin POSTs in current engines).
  // This stops other websites from posting with your key; it can't stop scripts that forge the header.
  const origin = req.headers.get('origin');
  if (!origin || !site.allowedOrigins.includes(origin)) {
    return error(403, 'origin_not_allowed', 'request origin is not in this site\'s allowed origins');
  }
  const cors = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };

  const ua = req.headers.get('user-agent') ?? '';
  if (isBot(ua)) return new Response(null, { status: 204, headers: cors }); // same answer as success: bots learn nothing

  let path: string;
  try {
    if ((await countBeacon(db, site.id)) > limits.perMinute) {
      const retryAfter = 60 - new Date().getUTCSeconds();
      return error(429, 'rate_limited', `over ${limits.perMinute} beacons per minute for this site`, { ...cors, 'Retry-After': String(retryAfter) });
    }
    path = await capPath(db, site.id, normalizePath(payload.p), limits.pathCap);
  } catch (err) {
    console.error(JSON.stringify({ msg: 'ingest_limits_failed', siteId: site.id, err: String(err) }));
    return error(503, 'unavailable', 'could not store events', cors);
  }
  const device = deviceFromUserAgent(ua);
  const release = payload.r ?? '';
  // One beacon -> histogram increments, merged per (metric, bucket) and sorted so concurrent transactions lock
  // rows in the same order (two beacons upserting the same rows in opposite orders could deadlock).
  const increments = new Map<string, { metric: (typeof payload.e)[number]['n']; bucket: number; count: number }>();
  for (const e of payload.e) {
    const bucket = bucketOf(e.n, e.v);
    const key = `${e.n}|${bucket}`;
    const cur = increments.get(key);
    if (cur) cur.count++;
    else increments.set(key, { metric: e.n, bucket, count: 1 });
  }
  // Days are taken in UTC explicitly: in the session zone (e.g. IST, +5:30) the date flips at the wrong moment.
  const histRows = [...increments.values()]
    .sort((a, b) => (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : a.bucket - b.bucket))
    .map((i) => ({ siteId: site.id, metric: i.metric, day: sql`(now() AT TIME ZONE 'UTC')::date`, path, device, release, bucket: i.bucket, count: i.count }));

  try {
    // Raw events and histogram counts commit together, so the two never disagree.
    await db.transaction(async (tx) => {
      await tx.insert(vitalEvents).values(
        payload.e.map((e) => ({ siteId: site.id, path, metric: e.n, value: e.v, device, release, target: e.t ?? null })),
      );
      await tx
        .insert(vitalHist)
        .values(histRows)
        .onConflictDoUpdate({
          target: [vitalHist.siteId, vitalHist.metric, vitalHist.day, vitalHist.path, vitalHist.device, vitalHist.release, vitalHist.bucket],
          set: { count: sql`${vitalHist.count} + excluded.count` },
        });
      if (release) await tx.insert(releases).values({ siteId: site.id, release }).onConflictDoNothing();
    });
  } catch (err) {
    console.error(JSON.stringify({ msg: 'ingest_write_failed', siteId: site.id, err: String(err) }));
    return error(503, 'unavailable', 'could not store events', cors);
  }
  return new Response(null, { status: 204, headers: cors });
}
