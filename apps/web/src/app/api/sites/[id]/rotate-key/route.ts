import { deps } from '@/api/deps.ts';
import { rotateKey } from '@/api/sites.ts';

export const POST = async (req: Request, { params }: { params: Promise<{ id: string }> }) => rotateKey(deps(), req, (await params).id);
