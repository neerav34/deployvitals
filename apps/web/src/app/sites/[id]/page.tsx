import Link from 'next/link';
import { Gauge } from '@/components/Gauge.tsx';
import { Badge } from '@/components/Badge.tsx';
import { InstallSnippet } from '@/components/InstallSnippet.tsx';
import { LineChart } from '@/components/LineChart.tsx';
import { SiteHeader } from '@/components/SiteHeader.tsx';
import { WaitingForData } from '@/components/WaitingForData.tsx';
import { getDb } from '@/db/index.ts';
import { METRICS, type MetricName } from '@/ingest/validate.ts';
import { loadSite, withParams } from '@/lib/site-page.ts';
import { appUrl } from '@/lib/session.ts';
import * as q from '@/stats/queries.ts';
import { formatValue } from '@/stats/thresholds.ts';

export const dynamic = 'force-dynamic';

type Search = { metric?: string; range?: string; device?: string; path?: string };

export default async function Overview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { site, isOwner } = await loadSite(id);
  const db = getDb();
  // Unknown values fall back to defaults instead of erroring: these come from user-editable URLs.
  const metric: MetricName = (METRICS as readonly string[]).includes(sp.metric ?? '') ? (sp.metric as MetricName) : 'LCP';
  const range: q.Range = sp.range && sp.range in q.RANGES ? (sp.range as q.Range) : '7d';
  const device = sp.device === 'mobile' || sp.device === 'desktop' ? sp.device : undefined;
  const path = sp.path?.startsWith('/') || sp.path === '(other)' ? sp.path : undefined;
  const current = { metric, range, device, path };
  const base = `/sites/${site.id}`;

  const lastEvent = await q.lastEventAt(db, site.id);
  if (!lastEvent) {
    return (
      <main>
        <SiteHeader site={site} active="overview" isOwner={isOwner} />
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>No data yet</h2>
          {isOwner ? (
            <>
              <p>Add one of these to your site&apos;s pages. Data appears after a visitor leaves a page.</p>
              <InstallSnippet siteKey={site.publicKey} appUrl={appUrl()} />
              <p className="muted">Allowed origins: {site.allowedOrigins.join(', ')}. Beacons from other origins are refused.</p>
            </>
          ) : (
            <p className="muted">This site has not received any data yet.</p>
          )}
          <WaitingForData siteId={site.id} />
        </div>
      </main>
    );
  }

  const [cards, pageRows, points] = await Promise.all([
    q.overview(db, site.id, range, device),
    q.pages(db, site.id, metric, range, device),
    q.timeseries(db, site.id, metric, range, { path, device }),
  ]);

  return (
    <main>
      <SiteHeader site={site} active="overview" isOwner={isOwner} />
      <div className="filters" aria-label="Time range">
        {(Object.keys(q.RANGES) as q.Range[]).map((r) => (
          <Link key={r} href={withParams(base, current, { range: r })} aria-current={r === range}>{r}</Link>
        ))}
        <span style={{ width: 12 }} />
        {([undefined, 'mobile', 'desktop'] as const).map((d) => (
          <Link key={d ?? 'all'} href={withParams(base, current, { device: d })} aria-current={d === device}>{d ?? 'All devices'}</Link>
        ))}
      </div>
      <p className="muted">75th percentile of real page views{range === '24h' ? ' in the last 24 hours (exact)' : ` over the last ${range} (UTC days)`}. Click a metric to chart it.</p>
      <div className="grid">
        {METRICS.map((m, i) => (
          <Link key={m} className="card metric-card" href={withParams(base, current, { metric: m })} aria-current={m === metric} style={{ '--i': i } as React.CSSProperties}>
            <Gauge metric={m} value={cards[m].p75} rating={cards[m].rating} size={40} label={false} />
            <div>
              <div className="muted">{m}</div>
              <div className="value">{formatValue(m, cards[m].p75)}</div>
              <Badge value={cards[m].rating} /> <span className="muted">n={cards[m].n}</span>
            </div>
          </Link>
        ))}
      </div>

      <h2>
        {metric} p75 over time{path ? ` on ${path}` : ''}{' '}
        {path && <Link href={withParams(base, current, { path: undefined })} style={{ fontSize: '.9rem' }}>(all pages)</Link>}
      </h2>
      <LineChart points={points} metric={metric} hourly={range === '24h'} />

      <h2>Pages by {metric}</h2>
      {pageRows.length === 0 ? (
        <p className="muted">No {metric} samples in this range.</p>
      ) : (
        <table>
          <thead><tr><th>Page</th><th className="num">p75</th><th>Rating</th><th className="num">Samples</th></tr></thead>
          <tbody>
            {pageRows.map((r) => (
              <tr key={r.path}>
                <td><Link href={withParams(base, current, { path: r.path })}>{r.path}</Link></td>
                <td className="num">{formatValue(metric, r.p75)}</td>
                <td><Badge value={r.rating} /></td>
                <td className="num">{r.n}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
