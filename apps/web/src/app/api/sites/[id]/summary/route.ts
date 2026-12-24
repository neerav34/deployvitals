import { deps } from '@/api/deps.ts';
import { summary } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => summary(deps(), req, (await params).id);
