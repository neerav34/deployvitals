import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CopyButton } from '@/components/CopyButton.tsx';
import { Gauge } from '@/components/Gauge.tsx';
import { getDb } from '@/db/index.ts';
import { currentUser } from '@/lib/session.ts';
import { overview, type Stat } from '@/stats/queries.ts';
import { formatValue } from '@/stats/thresholds.ts';

export const dynamic = 'force-dynamic';

const REPO = 'https://github.com/neerav34/deployvitals';
const REPORTS = `${REPO}/blob/main/docs/benchmarks`;

// Real measurements from this repository (see README "Measured results"); nothing on this page is made up.
const STATS = [
  { value: '6.3 KB', title: 'gzipped script', text: 'SDK + web-vitals attribution build. CI fails above 7 KB.', href: `${REPO}#measured-results` },
  { value: '1', title: 'beacon per page view', text: 'Down from 3, after tracing how Chromium unloads a page.', href: `${REPO}#design-decisions-and-trade-offs` },
  { value: '≤ 1%', title: 'percentile error', text: 'Log-bucket histograms vs exact p50/p75/p95 (simulated, 50 seeds).', href: `${REPORTS}/m2-histograms.md` },
  { value: '12.7×', title: 'less storage', text: 'Daily histograms vs raw rows at 1M page views (simulated week).', href: `${REPORTS}/m2-histograms.md` },
  { value: '≤ 0.9%', title: 'false alarms', text: 'Between identical releases, vs 45–100% for a naive p75 rule (simulated).', href: `${REPORTS}/m5-detection.md` },
  { value: '785/s', title: 'beacons ingested', text: 'p99 115 ms, every beacon stored. Local load test on an M1.', href: `${REPORTS}/m6-load.md` },
];

async function demoStats(siteId: string | undefined): Promise<Record<string, Stat> | null> {
  if (!siteId) return null;
  try {
    return await overview(getDb(), siteId, '7d');
  } catch {
    return null; // the landing page must render even if the database is asleep or unreachable
  }
}

export default async function Home() {
  if (await currentUser().catch(() => null)) redirect('/sites');
  const demoId = process.env.DEMO_SITE_ID;
  const live = await demoStats(demoId);
  const views = live?.TTFB?.n ?? 0;

  return (
    <>
      <main className="landing">
        <section className="hero">
          <div className="stagger">
            <span className="pill">⚡ Real-user monitoring for every deploy</span>
            <h1>
              Did your last deploy make <span className="grad-text">real users&apos; pages slower?</span>
            </h1>
            <p className="lead">
              deployvitals measures Core Web Vitals in your visitors&apos; browsers, per page and per release, and flags the
              releases that made a page significantly slower, with the element that caused it.
            </p>
            <div className="row">
              <Link className="button" href="/login">Get started free →</Link>
              {demoId && <Link className="button ghost" href={`/sites/${demoId}`}>See a live dashboard</Link>}
            </div>
            <div className="row" style={{ marginTop: 20 }}>
              <span className="chip">npm install deployvitals <CopyButton text="npm install deployvitals" /></span>
              <span className="muted">No cookies · self-hostable · MIT</span>
            </div>
          </div>

          <div className="live-card" aria-label="Live numbers from the demo site">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span className="live">Live</span>
              <span className="muted">demo site · last 7 days · p75</span>
            </div>
            <div className="gauges">
              {(['LCP', 'INP', 'CLS'] as const).map((m) => (
                <div key={m}>
                  <Gauge metric={m} value={live?.[m]?.p75 ?? null} rating={live?.[m]?.rating ?? null} size={104} />
                  <div className="name">{m}</div>
                  <div className="muted" style={{ fontSize: '.78rem' }}>{{ LCP: 'loading', INP: 'responsiveness', CLS: 'visual stability' }[m]}</div>
                </div>
              ))}
            </div>
            <div className="mini">
              {(['FCP', 'TTFB'] as const).map((m) => (
                <div key={m}><span className="muted">{m}</span> <strong>{formatValue(m, live?.[m]?.p75 ?? null)}</strong></div>
              ))}
              <div><span className="muted">page views</span> <strong>{views}</strong></div>
            </div>
            <p className="muted" style={{ margin: '14px 0 0', fontSize: '.88rem' }}>
              {views > 0 ? 'Real visits to the demo page. ' : 'No visits in the last 7 days yet. '}
              <Link href="/demo">Add yours: open the demo page →</Link>
            </p>
          </div>
        </section>

        <section className="section reveal">
          <header>
            <span className="eyebrow">Release comparison</span>
            <h2>A regression, caught before your users complain</h2>
            <p className="muted">
              Per-page RUM data is noisy, so a raw percentage lies. deployvitals runs a Mann–Whitney U test per page, corrects
              for testing many pages at once, and only then calls it a regression.
            </p>
          </header>
          <div className="caught">
            <div className="panel">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <strong>/demo · INP p75</strong>
                <span className="badge regressed">Regressed</span>
              </div>
              <div className="bars">
                <div className="bar"><span className="muted">release a1</span><div className="track"><div className="fill" style={{ '--w': '68%' } as React.CSSProperties} /></div><span>191 ms</span></div>
                <div className="bar"><span className="muted">release b</span><div className="track"><div className="fill bad" style={{ '--w': '80%', '--d': '.5s' } as React.CSSProperties} /></div><span>224 ms</span></div>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: '.88rem' }}>
                Likely cause: <code>#slow-button</code> (100% of slow samples). Identical builds a1 vs a2: no change.
              </p>
            </div>
            <div className="panel" style={{ display: 'grid', alignContent: 'center', gap: 8 }}>
              <div className="big-delta">+17.4%</div>
              <div><strong>p = 3.5 × 10⁻⁵⁰</strong> <span className="muted">with 150 page views per release</span></div>
              <p className="muted" style={{ margin: 0, fontSize: '.85rem' }}>
                Real numbers from the <a href={`${REPORTS}/m5-browser-experiment.md`}>browser experiment</a>: 450 Chromium page
                views, measured by the SDK and judged by the dashboard&apos;s own code.
              </p>
            </div>
          </div>
        </section>

        <section className="section reveal">
          <header>
            <span className="eyebrow">How it works</span>
            <h2>One script tag. Answers per release.</h2>
          </header>
          <div className="steps">
            {[
              ['Add the script', 'Paste one tag or npm install. Tag it with your commit SHA as the release.'],
              ['Visitors browse', 'Each page view sends one tiny beacon when the tab is hidden: LCP, INP, CLS, FCP, TTFB.'],
              ['Compare releases', 'See which pages got slower in the new release, how sure we are, and which element did it.'],
            ].map(([title, text], i) => (
              <div key={title} className="card lift" style={{ '--i': i } as React.CSSProperties}>
                <div className="num">{i + 1}</div>
                <h3>{title}</h3>
                <p className="muted" style={{ margin: 0 }}>{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="section reveal">
          <header>
            <span className="eyebrow">Measured, not claimed</span>
            <h2>Every number has a reproducible benchmark</h2>
          </header>
          <div className="stats">
            {STATS.map((s, i) => (
              <a key={s.title} className="card stat" href={s.href} style={{ '--i': i } as React.CSSProperties}>
                <div className="value grad-text">{s.value}</div>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </a>
            ))}
          </div>
        </section>

        <section className="section reveal">
          <div className="cta">
            <h2>Know which deploy slowed you down.</h2>
            <p className="muted" style={{ margin: '0 0 24px' }}>Free, open source, and running in under a minute.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Link className="button" href="/login">Create your first site →</Link>
              <Link className="button ghost" href="/demo">Try the demo page</Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="foot">
        <span>deployvitals · MIT</span>
        <a href={REPO}>GitHub</a>
        <a href="https://www.npmjs.com/package/deployvitals">npm</a>
        <span style={{ marginLeft: 'auto' }}>Thresholds from web.dev Core Web Vitals</span>
      </footer>
    </>
  );
}
