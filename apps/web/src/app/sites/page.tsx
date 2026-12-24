import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '@/db/index.ts';
import { currentUser } from '@/lib/session.ts';
import { listSites } from '@/sites/service.ts';
import { NewSiteForm } from './NewSiteForm.tsx';

export const dynamic = 'force-dynamic';

export default async function SitesPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  const sites = await listSites(getDb(), user.id);
  return (
    <main>
      <h1>Your sites</h1>
      {sites.length === 0 ? (
        <p className="muted">No sites yet. Add one below to get a site key and an install snippet.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Name</th><th>Allowed origins</th><th>Dashboard</th></tr>
          </thead>
          <tbody>
            {sites.map((s) => (
              <tr key={s.id}>
                <td><Link href={`/sites/${s.id}`}>{s.name}</Link></td>
                <td className="muted">{s.allowedOrigins.join(', ')}</td>
                <td>{s.isPublic ? <span className="badge good">public</span> : <span className="badge none">private</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h2>Add a site</h2>
      <NewSiteForm />
    </main>
  );
}
