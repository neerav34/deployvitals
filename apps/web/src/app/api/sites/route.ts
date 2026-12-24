import { deps } from '@/api/deps.ts';
import { createSite, listSites } from '@/api/sites.ts';

export const GET = (req: Request) => listSites(deps(), req);
export const POST = (req: Request) => createSite(deps(), req);
