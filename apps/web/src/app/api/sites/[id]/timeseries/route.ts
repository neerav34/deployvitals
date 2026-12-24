import { deps } from '@/api/deps.ts';
import { timeseries } from '@/api/read.ts';

export const GET = async (req: Request, { params }: { params: Promise<{ id: string }> }) => timeseries(deps(), req, (await params).id);
