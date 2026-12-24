import { headers } from 'next/headers';
import { getAuth } from '../auth.ts';

export async function currentUser(): Promise<{ id: string; email: string } | null> {
  const s = await getAuth().api.getSession({ headers: await headers() });
  return s ? { id: s.user.id, email: s.user.email } : null;
}

/** Public URL of this app, used in install snippets. */
export const appUrl = () => (process.env.BETTER_AUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '');
