// Applies drizzle/*.sql migrations to DATABASE_URL (or the URL given as the first argument).
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { createDb } from '../src/db/index.ts';

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) throw new Error('Set DATABASE_URL or pass a URL');
const { db, close } = createDb(url, 1);
await migrate(db, { migrationsFolder: new URL('../drizzle', import.meta.url).pathname });
await close();
console.log('migrations applied');
