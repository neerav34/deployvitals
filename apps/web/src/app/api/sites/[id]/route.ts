import { deps } from '@/api/deps.ts';
import { deleteSite, updateSite } from '@/api/sites.ts';

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = async (req: Request, { params }: Ctx) => updateSite(deps(), req, (await params).id);
export const DELETE = async (req: Request, { params }: Ctx) => deleteSite(deps(), req, (await params).id);
