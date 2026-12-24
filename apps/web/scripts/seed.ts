// Creates the demo site used by /demo (idempotent). Usage: DATABASE_URL=... DEMO_SITE_KEY=... node scripts/seed.ts [origin]
import { createDb } from '../src/db/index.ts';
import { sites } from '../src/db/schema.ts';
import { ensureUser } from '../src/sites/service.ts';
import { payloadSchema } from '../src/ingest/validate.ts';

const url = process.env.DATABASE_URL;
const key = process.env.DEMO_SITE_KEY;
const origin = process.argv[2] ?? 'http://localhost:3000';
if (!url || !key) throw new Error('Set DATABASE_URL and DEMO_SITE_KEY');
payloadSchema.shape.k.parse(key); // fail here, not as a silent 400 on every beacon

const { db, close } = createDb(url, 1);
// The demo site belongs to a credential-less seed user and is public, so its dashboard is viewable without signing in.
const ownerId = await ensureUser(db, { id: 'seed-owner', email: 'seed-owner@deployvitals.invalid', name: 'Seed owner' });
const [site] = await db
  .insert(sites)
  .values({ ownerId, isPublic: true, name: 'Demo', publicKey: key, allowedOrigins: [origin] })
  .onConflictDoUpdate({ target: sites.publicKey, set: { isPublic: true } })
  .returning({ id: sites.id });
await close();
console.log(`demo site ready: key=${key} origin=${origin} dashboard=/sites/${site!.id}`);
