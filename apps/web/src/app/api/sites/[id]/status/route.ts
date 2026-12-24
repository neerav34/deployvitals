import { deps } from '@/api/deps.ts';
import { status } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => status(deps(), req, (await params).id);
