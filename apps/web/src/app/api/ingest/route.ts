import { getDb } from '@/db/index.ts';
import { handleIngest } from '@/ingest/handler.ts';

export async function POST(req: Request): Promise<Response> {
  return handleIngest(getDb(), req);
}
