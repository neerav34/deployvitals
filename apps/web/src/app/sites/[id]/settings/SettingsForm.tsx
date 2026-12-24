'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type SiteProps = { id: string; name: string; allowedOrigins: string[]; isPublic: boolean; publicKey: string };

async function call(url: string, method: string, body?: unknown): Promise<{ ok: boolean; data: any }> {
  try {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { ok: res.ok, data: res.status === 204 ? null : await res.json() };
  } catch {
    return { ok: false, data: { error: { message: 'Network error, please try again.' } } };
  }
}

export function SettingsForm({ site }: { site: SiteProps }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmName, setConfirmName] = useState('');

  async function run(fn: () => Promise<{ ok: boolean; data: any }>, success: string) {
    setBusy(true);
    setMsg(null);
    const r = await fn();
    setBusy(false);
    setMsg({ ok: r.ok, text: r.ok ? success : (r.data?.error?.message ?? 'Something went wrong.') });
    if (r.ok) router.refresh();
    return r.ok;
  }

  return (
    <>
      <form
        className="stack panel"
        onSubmit={async (e) => {
          e.preventDefault(); // keep the edited values; a form action would reset them to the old defaults
          const f = new FormData(e.currentTarget);
          await run(
            () =>
              call(`/api/sites/${site.id}`, 'PATCH', {
                name: f.get('name'),
                allowedOrigins: String(f.get('origins')).split(/[\s,]+/).filter(Boolean),
                isPublic: f.get('isPublic') === 'on',
              }),
            'Saved.',
          );
        }}
      >
        <label>Name<input name="name" defaultValue={site.name} required maxLength={100} /></label>
        <label>
          Allowed origins (one per line)
          <textarea name="origins" defaultValue={site.allowedOrigins.join('\n')} rows={3} required />
        </label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
          <input type="checkbox" name="isPublic" defaultChecked={site.isPublic} /> Public dashboard: anyone with the link can view it (read-only)
        </label>
        <button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
      {msg && <p className={msg.ok ? 'ok' : 'error'} role="status">{msg.text}</p>}

      <h2>Site key</h2>
      <div className="panel row">
        <code>{site.publicKey}</code>
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => confirm('Rotate the key? Pages still using the old key stop reporting until you update the snippet.') && run(() => call(`/api/sites/${site.id}/rotate-key`, 'POST'), 'Key rotated. Update your snippet.')}
        >
          Rotate key
        </button>
      </div>

      <h2>Danger zone</h2>
      <div className="panel stack">
        <label>
          Type the site name to delete it and all its data
          <input value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
        </label>
        <button
          type="button"
          className="danger"
          disabled={busy || confirmName !== site.name}
          onClick={async () => {
            if (await run(() => call(`/api/sites/${site.id}`, 'DELETE'), 'Deleted.')) router.push('/sites');
          }}
        >
          Delete site
        </button>
      </div>
    </>
  );
}
