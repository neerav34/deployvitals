import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from '../src/db/index.ts';

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/deployvitals_test';

export default async function setup() {
  const { db, close } = createDb(TEST_DB_URL, 1);
  await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
  // A half-hour-offset zone (IST) catches any SQL that buckets time in the session zone instead of UTC.
  const dbName = new URL(TEST_DB_URL).pathname.slice(1);
  await db.execute(sql.raw(`ALTER DATABASE "${dbName}" SET timezone TO 'Asia/Kolkata'`));
  await close();
}
