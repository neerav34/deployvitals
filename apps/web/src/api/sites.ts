import * as service from '../sites/service.ts';
import { type Deps, handle, readJson, requireSameOrigin, requireUser } from './http.ts';

export const listSites = (deps: Deps, req: Request) =>
  handle(async () => Response.json(await service.listSites(deps.db, await requireUser(deps, req))));

export const createSite = (deps: Deps, req: Request) =>
  handle(async () => {
    requireSameOrigin(req);
    const userId = await requireUser(deps, req);
    return Response.json(await service.createSite(deps.db, userId, await readJson(req)), { status: 201 });
  });

export const updateSite = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    requireSameOrigin(req);
    const userId = await requireUser(deps, req);
    return Response.json(await service.updateSite(deps.db, userId, id, await readJson(req)));
  });

export const deleteSite = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    requireSameOrigin(req);
    await service.deleteSite(deps.db, await requireUser(deps, req), id);
    return new Response(null, { status: 204 });
  });

export const rotateKey = (deps: Deps, req: Request, id: string) =>
  handle(async () => {
    requireSameOrigin(req);
    return Response.json(await service.rotateKey(deps.db, await requireUser(deps, req), id));
  });
