import { deps } from '@/api/deps.ts';
import { attribution } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => attribution(deps(), req, (await params).id);
