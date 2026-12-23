import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from '../src/db/index.ts';

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/deployvitals_test';

export default async function setup() {
  const { db, close } = createDb(TEST_DB_URL, 1);
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  await close();
}
