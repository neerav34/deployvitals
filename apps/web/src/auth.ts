import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { account, session, user, verification } from './db/auth-schema.ts';
import { type Db, getDb } from './db/index.ts';

export interface AuthConfig {
  secret: string;
  baseURL: string;
  github?: { clientId: string; clientSecret: string };
}

/**
 * Email + password always (works locally and in tests with no third-party setup); GitHub sign-in when an OAuth app
 * is configured. Sessions live in Postgres, in httpOnly cookies.
 */
export function createAuth(db: Db, config: AuthConfig) {
  return betterAuth({
    secret: config.secret,
    baseURL: config.baseURL,
    database: drizzleAdapter(db, { provider: 'pg', schema: { user, session, account, verification } }),
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    socialProviders: config.github ? { github: config.github } : {},
    plugins: [nextCookies()],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let shared: Auth | undefined;

/** Lazily built so `next build` doesn't need secrets or a database. */
export function getAuth(): Auth {
  if (!shared) {
    const secret = process.env.BETTER_AUTH_SECRET;
    const baseURL = process.env.BETTER_AUTH_URL;
    if (!secret || secret.length < 32) throw new Error('BETTER_AUTH_SECRET must be set (at least 32 characters)');
    if (!baseURL) throw new Error('BETTER_AUTH_URL must be set, e.g. http://localhost:3000');
    const { GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = process.env;
    shared = createAuth(getDb(), {
      secret,
      baseURL,
      github: clientId && clientSecret ? { clientId, clientSecret } : undefined,
    });
  }
  return shared;
}

export const githubEnabled = () => Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
