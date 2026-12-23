// Creates the demo site used by /demo (idempotent). Usage: DATABASE_URL=... DEMO_SITE_KEY=... node scripts/seed.ts [origin]
import { createDb } from '../src/db/index.ts';
import { sites } from '../src/db/schema.ts';
import { payloadSchema } from '../src/ingest/validate.ts';

const url = process.env.DATABASE_URL;
const key = process.env.DEMO_SITE_KEY;
const origin = process.argv[2] ?? 'http://localhost:3000';
if (!url || !key) throw new Error('Set DATABASE_URL and DEMO_SITE_KEY');
payloadSchema.shape.k.parse(key); // fail here, not as a silent 400 on every beacon

const { db, close } = createDb(url, 1);
await db.insert(sites).values({ name: 'Demo', publicKey: key, allowedOrigins: [origin] }).onConflictDoNothing();
await close();
console.log(`demo site ready: key=${key} origin=${origin}`);
