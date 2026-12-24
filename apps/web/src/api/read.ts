import { z } from 'zod';
import { METRICS } from '../ingest/validate.ts';
import { getReadableSite, parse } from '../sites/service.ts';
import * as q from '../stats/queries.ts';
import { type Deps, handle, sessionUserId } from './http.ts';

const metric = z.enum(METRICS);
const range = z.enum(Object.keys(q.RANGES) as [q.Range, ...q.Range[]]).default('7d');
const device = z.enum(['mobile', 'desktop']).optional();
const release = z.string().regex(/^[A-Za-z0-9._-]{1,64}$/);
const path = z.string().startsWith('/').max(512).or(z.literal('(other)'));

const params = (req: Request) => Object.fromEntries(new URL(req.url).searchParams);

/** Owner, or anyone for a public site; everyone else gets 404. */
async function readable(deps: Deps, req: Request, id: string) {
  return getReadableSite(deps.db, await sessionUserId(deps, req), id);
}

export const overview = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    const site = await readable(deps, req, id);
    const p = parse(z.object({ range, device }), params(req));
    return Response.json(await q.overview(deps.db, site.id, p.range, p.device));
  });

export const summary = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    const site = await readable(deps, req, id);
    const p = parse(z.object({ metric, range, device }), params(req));
    return Response.json(await q.pages(deps.db, site.id, p.metric, p.range, p.device));
  });

export const timeseries = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    const site = await readable(deps, req, id);
    const p = parse(z.object({ metric, range, device, path: path.optional() }), params(req));
    return Response.json(await q.timeseries(deps.db, site.id, p.metric, p.range, { path: p.path, device: p.device }));
  });

export const releases = (deps: Deps, req: Request, id: string) =>
  handle(async () => Response.json(await q.listReleases(deps.db, (await readable(deps, req, id)).id)));

export const compare = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    const site = await readable(deps, req, id);
    const p = parse(z.object({ metric, base: release, head: release, device }), params(req));
    return Response.json({ pages: await q.compareReleases(deps.db, site.id, p.metric, p.base, p.head, p.device) });
  });

export const attribution = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    const site = await readable(deps, req, id);
    const p = parse(z.object({ metric, path, release: release.optional() }), params(req));
    return Response.json(await q.attribution(deps.db, site.id, p.metric, p.path, p.release));
  });

export const status = (deps: Deps, req: Request, id: string) =>
  handle(async () => Response.json({ lastEventAt: await q.lastEventAt(deps.db, (await readable(deps, req, id)).id) }));
