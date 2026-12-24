import { notFound } from 'next/navigation';
import { getDb } from '../db/index.ts';
import { ApiError, getOwnedSite, getReadableSite, type Site } from '../sites/service.ts';
import { currentUser } from './session.ts';

/** Loads a site for a dashboard page: 404 page unless the viewer owns it or it is public. */
export async function loadSite(id: string): Promise<{ site: Site; isOwner: boolean }> {
  const user = await currentUser();
  try {
    const site = await getReadableSite(getDb(), user?.id ?? null, id);
    const isOwner = user ? await getOwnedSite(getDb(), user.id, id).then(() => true, () => false) : false;
    return { site, isOwner };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }
}

/** Builds a link that keeps the current filters and changes some of them. */
export function withParams(base: string, current: Record<string, string | undefined>, patch: Record<string, string | undefined>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...current, ...patch })) if (v) p.set(k, v);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}
