import { deps } from '@/api/deps.ts';
import { releases } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => releases(deps(), req, (await params).id);
