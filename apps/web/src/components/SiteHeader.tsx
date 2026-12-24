import Link from 'next/link';
import type { Site } from '@/sites/service.ts';

export function SiteHeader({ site, active, isOwner }: { site: Site; active: 'overview' | 'compare' | 'settings'; isOwner: boolean }) {
  const tab = (key: typeof active, href: string, label: string) => (
    <Link href={href} aria-current={active === key ? 'page' : undefined}>{label}</Link>
  );
  return (
    <>
      <div className="row">
        <h1 style={{ margin: 0 }}>{site.name}</h1>
        {site.isPublic && <span className="badge good">public dashboard</span>}
        {!isOwner && <span className="badge none">read-only</span>}
      </div>
      <nav className="tabs" aria-label="Site sections">
        {tab('overview', `/sites/${site.id}`, 'Overview')}
        {tab('compare', `/sites/${site.id}/compare`, 'Compare releases')}
        {isOwner && tab('settings', `/sites/${site.id}/settings`, 'Settings')}
      </nav>
    </>
  );
}
