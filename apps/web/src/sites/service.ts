import { and, count, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { sites, user } from '../db/schema.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const MAX_SITES_PER_USER = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

/** 'dv_' + 22 base62 chars (~131 bits). Bytes >= 248 are rejected so every character is equally likely. */
export function generateSiteKey(): string {
  let out = '';
  while (out.length < 22) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      if (b < 248 && out.length < 22) out += ALPHABET[b % 62];
    }
  }
  return `dv_${out}`;
}

const origin = z
  .string()
  .max(200)
  .refine(
    (s) => {
      try {
        const u = new URL(s);
        return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname !== '';
      } catch {
        return false;
      }
    },
    { message: 'must be an http(s) origin like https://example.com' },
  )
  .transform((s) => new URL(s).origin); // 'https://Example.com/' -> 'https://example.com'

const origins = z
  .array(origin)
  .min(1, 'add at least one allowed origin')
  .max(10)
  .transform((list) => [...new Set(list)]);

export const createSiteSchema = z.strictObject({
  name: z.string().trim().min(1).max(100),
  allowedOrigins: origins,
});

export const updateSiteSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(100).optional(),
    allowedOrigins: origins.optional(),
    isPublic: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'nothing to update' });

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) {
    const issue = r.error.issues[0];
    throw new ApiError(400, 'invalid_input', `${issue?.path.join('.') || 'body'}: ${issue?.message ?? 'invalid'}`);
  }
  return r.data;
}

const publicColumns = {
  id: sites.id,
  name: sites.name,
  publicKey: sites.publicKey,
  allowedOrigins: sites.allowedOrigins,
  isPublic: sites.isPublic,
  createdAt: sites.createdAt,
};
export type Site = { id: string; name: string; publicKey: string; allowedOrigins: string[]; isPublic: boolean; createdAt: Date };

const notFound = () => new ApiError(404, 'not_found', 'site not found');

export async function listSites(db: Db, userId: string): Promise<Site[]> {
  return db.select(publicColumns).from(sites).where(eq(sites.ownerId, userId)).orderBy(sites.createdAt);
}

export async function createSite(db: Db, userId: string, input: unknown): Promise<Site> {
  const data = parse(createSiteSchema, input);
  const [{ n } = { n: 0 }] = await db.select({ n: count() }).from(sites).where(eq(sites.ownerId, userId));
  if (n >= MAX_SITES_PER_USER) throw new ApiError(409, 'site_limit', `at most ${MAX_SITES_PER_USER} sites per account`);
  const [site] = await db
    .insert(sites)
    .values({ ownerId: userId, name: data.name, allowedOrigins: data.allowedOrigins, publicKey: generateSiteKey() })
    .returning(publicColumns);
  return site!;
}

/** Owner-only access. Unknown, malformed and other users' ids all return 404, so ids can't be probed. */
export async function getOwnedSite(db: Db, userId: string, id: string): Promise<Site> {
  if (!UUID.test(id)) throw notFound();
  const [site] = await db.select(publicColumns).from(sites).where(and(eq(sites.id, id), eq(sites.ownerId, userId)));
  if (!site) throw notFound();
  return site;
}

/** Read access: the owner, or anyone when the site's dashboard is public. */
export async function getReadableSite(db: Db, userId: string | null, id: string): Promise<Site> {
  if (!UUID.test(id)) throw notFound();
  const access = userId ? or(eq(sites.ownerId, userId), eq(sites.isPublic, true)) : eq(sites.isPublic, true);
  const [site] = await db.select(publicColumns).from(sites).where(and(eq(sites.id, id), access));
  if (!site) throw notFound();
  return site;
}

export async function updateSite(db: Db, userId: string, id: string, input: unknown): Promise<Site> {
  await getOwnedSite(db, userId, id);
  const data = parse(updateSiteSchema, input);
  const [site] = await db.update(sites).set(data).where(and(eq(sites.id, id), eq(sites.ownerId, userId))).returning(publicColumns);
  return site!;
}

export async function deleteSite(db: Db, userId: string, id: string): Promise<void> {
  await getOwnedSite(db, userId, id);
  await db.delete(sites).where(and(eq(sites.id, id), eq(sites.ownerId, userId)));
}

/** New key takes effect immediately; beacons with the old key get 403 unknown_site. */
export async function rotateKey(db: Db, userId: string, id: string): Promise<{ publicKey: string }> {
  await getOwnedSite(db, userId, id);
  const [row] = await db
    .update(sites)
    .set({ publicKey: generateSiteKey() })
    .where(and(eq(sites.id, id), eq(sites.ownerId, userId)))
    .returning({ publicKey: sites.publicKey });
  return row!;
}

/** For scripts and tests: a user row without credentials (owns seeded sites; can't sign in). */
export async function ensureUser(db: Db, u: { id: string; email: string; name: string }): Promise<string> {
  await db.insert(user).values(u).onConflictDoNothing();
  return u.id;
}
