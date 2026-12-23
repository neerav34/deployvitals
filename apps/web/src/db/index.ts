import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.ts';

export type Db = PostgresJsDatabase<typeof schema>;

export function createDb(url: string, max = 5): { db: Db; close: () => Promise<void> } {
  // prepare: false keeps us compatible with transaction-mode poolers (Neon's pooled endpoint).
  const client = postgres(url, { max, prepare: false, onnotice: () => {} });
  return { db: drizzle(client, { schema }), close: () => client.end() };
}

let shared: Db | undefined;

/** Process-wide connection pool for route handlers. */
export function getDb(): Db {
  if (!shared) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not set');
    shared = createDb(url).db;
  }
  return shared;
}
