import { redirect } from 'next/navigation';
import { githubEnabled } from '@/auth.ts';
import { currentUser } from '@/lib/session.ts';
import { LoginForm } from './LoginForm.tsx';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await currentUser()) redirect('/sites');
  return (
    <main>
      <h1>Sign in</h1>
      <LoginForm github={githubEnabled()} />
    </main>
  );
}
