import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { createDb } from '../src/db/index.ts';
import { sites } from '../src/db/schema.ts';
import { ensureUser } from '../src/sites/service.ts';
import { payloadSchema } from '../src/ingest/validate.ts';
import { E2E_DB_URL, E2E_SITE_KEY } from '../playwright.config.ts';

export default async function setup() {
  payloadSchema.shape.k.parse(E2E_SITE_KEY); // a malformed key would make every beacon a silent 400
  const dbName = new URL(E2E_DB_URL).pathname.slice(1);
  const admin = postgres(new URL('/postgres', E2E_DB_URL).href, { max: 1 });
  const [exists] = await admin`SELECT 1 FROM pg_database WHERE datname = ${dbName}`;
  if (!exists) await admin.unsafe(`CREATE DATABASE "${dbName}"`);
  await admin.end();

  const { db, close } = createDb(E2E_DB_URL, 1);
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  await db.execute(sql`TRUNCATE "user", session, account, sites, vital_events, vital_hist, releases, site_paths, rate_limits CASCADE`);
  const ownerId = await ensureUser(db, { id: 'seed-owner', email: 'seed-owner@deployvitals.invalid', name: 'Seed owner' });
  await db.insert(sites).values({ ownerId, isPublic: true, name: 'E2E', publicKey: E2E_SITE_KEY, allowedOrigins: ['http://localhost:3100'] });
  await close();
}
