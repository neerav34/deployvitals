import { redirect } from 'next/navigation';
import { githubEnabled } from '@/auth.ts';
import { currentUser } from '@/lib/session.ts';
import { LoginForm } from './LoginForm.tsx';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  if (await currentUser()) redirect('/sites');
  return (
    <main className="auth">
      <span className="logo big" aria-hidden="true"><svg width="28" height="28" viewBox="0 0 24 24"><path d="M2 13h4l2-6 4 12 3-8 2 2h5" /></svg></span>
      <h1>Sign in</h1>
      <p className="muted">Watch every release&apos;s real-user speed, per page.</p>
      <LoginForm github={githubEnabled()} />
    </main>
  );
}
