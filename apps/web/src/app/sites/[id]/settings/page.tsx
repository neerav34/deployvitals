import { notFound } from 'next/navigation';
import { InstallSnippet } from '@/components/InstallSnippet.tsx';
import { SiteHeader } from '@/components/SiteHeader.tsx';
import { appUrl } from '@/lib/session.ts';
import { loadSite } from '@/lib/site-page.ts';
import { SettingsForm } from './SettingsForm.tsx';

export const dynamic = 'force-dynamic';

export default async function Settings({ params }: { params: Promise<{ id: string }> }) {
  const { site, isOwner } = await loadSite((await params).id);
  if (!isOwner) notFound();
  return (
    <main>
      <SiteHeader site={site} active="settings" isOwner />
      <SettingsForm site={{ id: site.id, name: site.name, allowedOrigins: site.allowedOrigins, isPublic: site.isPublic, publicKey: site.publicKey }} />
      <h2>Install</h2>
      <InstallSnippet siteKey={site.publicKey} appUrl={appUrl()} />
    </main>
  );
}
