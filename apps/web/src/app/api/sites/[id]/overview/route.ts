import { deps } from '@/api/deps.ts';
import { overview } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => overview(deps(), req, (await params).id);
