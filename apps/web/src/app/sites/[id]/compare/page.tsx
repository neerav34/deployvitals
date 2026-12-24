import Link from 'next/link';
import { Badge } from '@/components/Badge.tsx';
import { SiteHeader } from '@/components/SiteHeader.tsx';
import { getDb } from '@/db/index.ts';
import { METRICS, type MetricName } from '@/ingest/validate.ts';
import { loadSite } from '@/lib/site-page.ts';
import { MIN_SAMPLES } from '@/stats/compare.ts';
import * as q from '@/stats/queries.ts';
import { formatValue } from '@/stats/thresholds.ts';

export const dynamic = 'force-dynamic';

type Search = { metric?: string; base?: string; head?: string; device?: string };

export default async function Compare({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { site, isOwner } = await loadSite(id);
  const db = getDb();
  const releases = await q.listReleases(db, site.id);
  const names = releases.map((r) => r.release);

  if (releases.length < 2) {
    return (
      <main>
        <SiteHeader site={site} active="compare" isOwner={isOwner} />
        <div className="panel">
          <h2 style={{ marginTop: 0 }}>Need at least two releases</h2>
          <p>
            {releases.length === 0 ? 'No beacons carry a release tag yet.' : `Only one release so far: ${releases[0]!.release}.`} Pass your commit
            SHA as <code>release</code> (or <code>data-release</code>) and deploy twice; each release then gets its own numbers.
          </p>
        </div>
      </main>
    );
  }

  const metric: MetricName = (METRICS as readonly string[]).includes(sp.metric ?? '') ? (sp.metric as MetricName) : 'INP';
  const head = sp.head && names.includes(sp.head) ? sp.head : names[0]!;
  const base = sp.base && names.includes(sp.base) && sp.base !== head ? sp.base : names.find((n) => n !== head)!;
  const device = sp.device === 'mobile' || sp.device === 'desktop' ? sp.device : undefined;
  const pages = await q.compareReleases(db, site.id, metric, base, head, device);
  const regressed = pages.filter((p) => p.verdict === 'regressed');
  const causes = await Promise.all(regressed.slice(0, 5).map((p) => q.attribution(db, site.id, metric, p.path, head)));

  return (
    <main>
      <SiteHeader site={site} active="compare" isOwner={isOwner} />
      <form className="row panel" method="get">
        <label>Baseline<select name="base" defaultValue={base}>{names.map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Compared release<select name="head" defaultValue={head}>{names.map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Metric<select name="metric" defaultValue={metric}>{METRICS.map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Device<select name="device" defaultValue={device ?? ''}><option value="">All</option><option>mobile</option><option>desktop</option></select></label>
        <button type="submit" style={{ alignSelf: 'end' }}>Compare</button>
      </form>
      <p className="muted">
        A page is flagged only when both releases have at least {MIN_SAMPLES} samples, the difference is significant (Mann–Whitney
        U, p &lt; 0.01 split across the pages tested), and the p75 moved by at least 10%.
      </p>
      <h2>
        {regressed.length > 0 ? `${regressed.length} page${regressed.length > 1 ? 's' : ''} regressed` : 'No regressions detected'} in {head} vs {base}
      </h2>
      {pages.length === 0 ? (
        <p className="muted">No {metric} samples for these releases.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Page</th><th className="num">{base} p75</th><th className="num">{head} p75</th><th className="num">Change</th><th className="num">p-value</th><th>Verdict</th></tr>
          </thead>
          <tbody>
            {pages.map((p) => (
              <tr key={p.path}>
                <td><Link href={`/sites/${site.id}?metric=${metric}&path=${encodeURIComponent(p.path)}`}>{p.path}</Link></td>
                <td className="num">{formatValue(metric, p.base.p75)} <span className="muted">n={p.base.n}</span></td>
                <td className="num">{formatValue(metric, p.head.p75)} <span className="muted">n={p.head.n}</span></td>
                <td className="num">{p.deltaPct === null ? '–' : `${p.deltaPct > 0 ? '+' : ''}${(p.deltaPct * 100).toFixed(0)}%`}</td>
                <td className="num">{p.pValue === null ? '–' : p.pValue < 0.0001 ? '<0.0001' : p.pValue.toFixed(4)}</td>
                <td><Badge value={p.verdict} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {regressed.slice(0, 5).map((p, i) => (
        <section key={p.path}>
          <h2>Likely cause on {p.path}</h2>
          {causes[i]!.rows.length === 0 ? (
            <p className="muted">No element data in the last 7 days of raw events for {head}.</p>
          ) : (
            <table>
              <thead><tr><th>Element</th><th className="num">{causes[i]!.basis === 'slow' ? 'Share of slow samples' : 'Share of samples'}</th><th className="num">p75</th></tr></thead>
              <tbody>
                {causes[i]!.rows.map((r) => (
                  <tr key={r.target}><td><code>{r.target}</code></td><td className="num">{(r.share * 100).toFixed(0)}% <span className="muted">({r.n})</span></td><td className="num">{formatValue(metric, r.p75)}</td></tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      ))}
    </main>
  );
}
