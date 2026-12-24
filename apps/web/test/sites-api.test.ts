import { sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Deps } from '../src/api/http.ts';
import * as api from '../src/api/sites.ts';
import { createAuth } from '../src/auth.ts';
import { createDb } from '../src/db/index.ts';
import { vitalEvents } from '../src/db/schema.ts';
import { handleIngest } from '../src/ingest/handler.ts';
import { getReadableSite, MAX_SITES_PER_USER, type Site } from '../src/sites/service.ts';
import { TEST_DB_URL } from './global-setup.ts';

const { db, close } = createDb(TEST_DB_URL, 2);
afterAll(close);
const APP = 'http://app.test';
const auth = createAuth(db, { secret: 'test-secret-that-is-at-least-32-characters-long', baseURL: APP });
const deps: Deps = { db, auth };

/** Signs up through Better Auth and returns the session cookie it sets. */
async function signUp(email: string): Promise<string> {
  const res = await auth.api.signUpEmail({ body: { email, password: 'correct horse battery', name: email }, asResponse: true });
  expect(res.status).toBe(200);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

function req(method: string, path: string, cookie: string | null, body?: unknown, origin: string | null = APP) {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (cookie) headers.cookie = cookie;
  if (origin) headers.origin = origin;
  return new Request(APP + path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
}
const code = async (r: Response) => ((await r.json()) as { error: { code: string } }).error.code;

let alice: string;
let bob: string;
beforeEach(async () => {
  await db.execute(sql`TRUNCATE "user", session, account, verification, sites, vital_events, vital_hist, site_paths, rate_limits CASCADE`);
  alice = await signUp('alice@test.invalid');
  bob = await signUp('bob@test.invalid');
});

async function createAs(cookie: string, body: unknown = { name: 'Shop', allowedOrigins: ['https://Shop.example/'] }) {
  return api.createSite(deps, req('POST', '/api/sites', cookie, body));
}

describe('sites API', () => {
  it('requires a session (401) for list and create', async () => {
    expect((await api.listSites(deps, req('GET', '/api/sites', null))).status).toBe(401);
    expect((await createAs('')).status).toBe(401);
  });

  it('creates a site with a well-formed key and normalized, de-duplicated origins', async () => {
    const res = await createAs(alice, { name: '  Shop  ', allowedOrigins: ['https://Shop.example/', 'https://shop.example', 'http://localhost:3000/x'] });
    expect(res.status).toBe(201);
    const site = (await res.json()) as Site;
    expect(site.publicKey).toMatch(/^dv_[A-Za-z0-9]{22}$/);
    expect(site.name).toBe('Shop');
    expect(site.allowedOrigins).toEqual(['https://shop.example', 'http://localhost:3000']);
    expect(site.isPublic).toBe(false);
  });

  it.each([
    ['no origins', { name: 'x', allowedOrigins: [] }],
    ['non-http origin', { name: 'x', allowedOrigins: ['ftp://x.example'] }],
    ['garbage origin', { name: 'x', allowedOrigins: ['not a url'] }],
    ['empty name', { name: '   ', allowedOrigins: ['https://x.example'] }],
    ['unknown field', { name: 'x', allowedOrigins: ['https://x.example'], ownerId: 'someone-else' }],
    ['invalid JSON', '{nope'],
  ])('rejects %s with 400', async (_n, body) => {
    const res = await createAs(alice, body);
    expect(res.status).toBe(400);
    expect(await code(res)).toBe('invalid_input');
  });

  it('refuses cross-site writes (CSRF): wrong or missing Origin -> 403', async () => {
    const evil = await api.createSite(deps, req('POST', '/api/sites', alice, { name: 'x', allowedOrigins: ['https://x.example'] }, 'https://evil.example'));
    expect(evil.status).toBe(403);
    const none = await api.createSite(deps, req('POST', '/api/sites', alice, { name: 'x', allowedOrigins: ['https://x.example'] }, null));
    expect(none.status).toBe(403);
  });

  it("isolates users: Bob can't see, change, rotate or delete Alice's site (404, never 403)", async () => {
    const site = (await (await createAs(alice)).json()) as Site;
    expect(await (await api.listSites(deps, req('GET', '/api/sites', bob))).json()).toEqual([]);
    expect((await api.updateSite(deps, req('PATCH', '/x', bob, { name: 'pwned' }), site.id)).status).toBe(404);
    expect((await api.rotateKey(deps, req('POST', '/x', bob), site.id)).status).toBe(404);
    expect((await api.deleteSite(deps, req('DELETE', '/x', bob), site.id)).status).toBe(404);
    const mine = (await (await api.listSites(deps, req('GET', '/api/sites', alice))).json()) as Site[];
    expect(mine.map((s) => [s.name, s.publicKey])).toEqual([['Shop', site.publicKey]]);
  });

  it('returns 404, not a 500, for malformed site ids', async () => {
    const res = await api.updateSite(deps, req('PATCH', '/x', alice, { name: 'a' }), "1' OR '1'='1");
    expect(res.status).toBe(404);
  });

  it('updates name, origins and public flag', async () => {
    const site = (await (await createAs(alice)).json()) as Site;
    const res = await api.updateSite(deps, req('PATCH', '/x', alice, { name: 'Renamed', isPublic: true, allowedOrigins: ['https://new.example'] }), site.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ name: 'Renamed', isPublic: true, allowedOrigins: ['https://new.example'] });
    expect((await api.updateSite(deps, req('PATCH', '/x', alice, {}), site.id)).status).toBe(400);
  });

  it('rotating the key makes the old key stop working immediately', async () => {
    const site = (await (await createAs(alice)).json()) as Site;
    const { publicKey } = (await (await api.rotateKey(deps, req('POST', '/x', alice), site.id)).json()) as { publicKey: string };
    expect(publicKey).not.toBe(site.publicKey);
    const beacon = (k: string) =>
      new Request('http://c.test/api/ingest', {
        method: 'POST',
        body: JSON.stringify({ k, p: '/', e: [{ n: 'LCP', v: 1 }] }),
        headers: { origin: 'https://shop.example', 'user-agent': 'Mozilla/5.0 Chrome/131' },
      });
    expect((await handleIngest(db, beacon(site.publicKey))).status).toBe(403);
    expect((await handleIngest(db, beacon(publicKey))).status).toBe(204);
  });

  it('deleting a site deletes its data', async () => {
    const site = (await (await createAs(alice)).json()) as Site;
    await handleIngest(db, new Request('http://c.test/api/ingest', {
      method: 'POST',
      body: JSON.stringify({ k: site.publicKey, p: '/', e: [{ n: 'LCP', v: 1 }] }),
      headers: { origin: 'https://shop.example', 'user-agent': 'Mozilla/5.0 Chrome/131' },
    }));
    expect(await db.$count(vitalEvents)).toBe(1);
    expect((await api.deleteSite(deps, req('DELETE', '/x', alice), site.id)).status).toBe(204);
    expect(await db.$count(vitalEvents)).toBe(0);
  });

  it(`caps sites per account at ${MAX_SITES_PER_USER} (409)`, async () => {
    for (let i = 0; i < MAX_SITES_PER_USER; i++) expect((await createAs(alice)).status).toBe(201);
    const res = await createAs(alice);
    expect(res.status).toBe(409);
    expect(await code(res)).toBe('site_limit');
  });

  it('lets anyone read a public site, and only the owner read a private one', async () => {
    const site = (await (await createAs(alice)).json()) as Site;
    const aliceId = (await auth.api.getSession({ headers: new Headers({ cookie: alice }) }))!.user.id;
    const bobId = (await auth.api.getSession({ headers: new Headers({ cookie: bob }) }))!.user.id;
    await expect(getReadableSite(db, null, site.id)).rejects.toMatchObject({ status: 404 });
    await expect(getReadableSite(db, bobId, site.id)).rejects.toMatchObject({ status: 404 });
    expect((await getReadableSite(db, aliceId, site.id)).id).toBe(site.id);
    await api.updateSite(deps, req('PATCH', '/x', alice, { isPublic: true }), site.id);
    expect((await getReadableSite(db, null, site.id)).id).toBe(site.id);
  });
});
