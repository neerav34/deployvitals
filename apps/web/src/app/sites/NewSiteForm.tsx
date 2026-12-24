'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

export function NewSiteForm() {
  const router = useRouter();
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
    const allowedOrigins = String(form.get('origins')).split(/[\s,]+/).filter(Boolean);
    try {
      const res = await fetch('/api/sites', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: form.get('name'), allowedOrigins }),
      });
      const body = await res.json();
      if (!res.ok) return setError(body.error?.message ?? 'Could not create the site.');
      router.push(`/sites/${body.id}`);
    } catch {
      setError('Network error, please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="stack panel" onSubmit={onSubmit}>
      <label>
        Name
        <input name="name" required maxLength={100} placeholder="My blog" />
      </label>
      <label>
        Allowed origins (one per line)
        <textarea name="origins" required rows={2} placeholder="https://example.com" />
        <span className="muted" style={{ fontWeight: 400 }}>Beacons from any other origin are refused.</span>
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create site'}</button>
    </form>
  );
}
