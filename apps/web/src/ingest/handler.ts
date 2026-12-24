import { eq, sql } from 'drizzle-orm';
import type { Db } from '../db/index.ts';
import { sites, vitalEvents, vitalHist } from '../db/schema.ts';
import { bucketOf } from '../stats/buckets.ts';
import { deviceFromUserAgent, isBot, normalizePath } from './normalize.ts';
import { MAX_BODY_BYTES, payloadSchema } from './validate.ts';

function error(status: number, code: string, message: string, headers?: HeadersInit): Response {
  return Response.json({ error: { code, message } }, { status, headers });
}

/**
 * POST /api/ingest. Takes a plain Request so tests can call it without a running server.
 * Body is JSON sent as text/plain by the SDK (avoids a CORS preflight during page unload).
 */
export async function handleIngest(db: Db, req: Request): Promise<Response> {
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

  const path = normalizePath(payload.p);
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
  // Hours are truncated in UTC explicitly: in a session zone like IST (+5:30) plain date_trunc shifts every boundary.
  const histRows = [...increments.values()]
    .sort((a, b) => (a.metric < b.metric ? -1 : a.metric > b.metric ? 1 : a.bucket - b.bucket))
    .map((i) => ({ siteId: site.id, metric: i.metric, hour: sql`date_trunc('hour', now(), 'UTC')`, path, device, release, bucket: i.bucket, count: i.count }));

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
          target: [vitalHist.siteId, vitalHist.metric, vitalHist.hour, vitalHist.path, vitalHist.device, vitalHist.release, vitalHist.bucket],
          set: { count: sql`${vitalHist.count} + excluded.count` },
        });
    });
  } catch (err) {
    console.error(JSON.stringify({ msg: 'ingest_write_failed', siteId: site.id, err: String(err) }));
    return error(503, 'unavailable', 'could not store events', cors);
  }
  return new Response(null, { status: 204, headers: cors });
}
