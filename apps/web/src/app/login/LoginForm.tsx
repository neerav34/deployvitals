'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { authClient } from '@/lib/auth-client.ts';

export function LoginForm({ github }: { github: boolean }) {
  const router = useRouter();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // onSubmit, not a form action: React resets the inputs after an action, which would wipe them on a validation error.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void submit(new FormData(e.currentTarget));
  }

  async function submit(form: FormData) {
    setBusy(true);
    setError(null);
    const email = String(form.get('email'));
    const password = String(form.get('password'));
    const { error } =
      mode === 'signin'
        ? await authClient.signIn.email({ email, password })
        : await authClient.signUp.email({ email, password, name: email.split('@')[0] ?? email });
    setBusy(false);
    if (error) return setError(error.message ?? 'Something went wrong, please try again.');
    router.push('/sites');
    router.refresh();
  }

  return (
    <div className="panel" style={{ maxWidth: 420 }}>
      <form className="stack" onSubmit={onSubmit}>
        <label>
          Email
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label>
          Password
          <input name="password" type="password" minLength={10} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}</button>
      </form>
      <p className="muted">
        {mode === 'signin' ? 'New here? ' : 'Already have an account? '}
        <button type="button" className="secondary" onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(null); }}>
          {mode === 'signin' ? 'Create an account' : 'Sign in instead'}
        </button>
      </p>
      {github && (
        <button type="button" className="secondary" onClick={() => authClient.signIn.social({ provider: 'github', callbackURL: '/sites' })}>
          Continue with GitHub
        </button>
      )}
    </div>
  );
}
