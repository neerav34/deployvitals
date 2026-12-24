import { getDb } from '../../../../db/index.ts';
import { cronAuthorized, runRetention } from '../../../../retention.ts';

export async function GET(req: Request): Promise<Response> {
  if (!cronAuthorized(req)) return Response.json({ error: { code: 'unauthorized', message: 'bad cron secret' } }, { status: 401 });
  try {
    const result = await runRetention(getDb());
    console.log(JSON.stringify({ msg: 'retention_done', ...result }));
    return Response.json(result);
  } catch (err) {
    console.error(JSON.stringify({ msg: 'retention_failed', err: String(err) }));
    return Response.json({ error: { code: 'internal', message: 'retention failed' } }, { status: 500 });
  }
}
