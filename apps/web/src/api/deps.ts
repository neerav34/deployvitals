import { getAuth } from '../auth.ts';
import { getDb } from '../db/index.ts';
import type { Deps } from './http.ts';

export const deps = (): Deps => ({ db: getDb(), auth: getAuth() });
