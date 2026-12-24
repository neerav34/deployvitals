import { SlowButton } from './SlowButton.tsx';

export const dynamic = 'force-dynamic'; // read env and query at request time

type Search = { site?: string; release?: string; block?: string };

// Query overrides let tests and the release experiment point the demo at any site and simulate a slower build.
// Values are validated (React also escapes attributes), so this can't inject markup.
export default async function DemoPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const siteKey = sp.site && /^dv_[A-Za-z0-9]{22}$/.test(sp.site) ? sp.site : process.env.DEMO_SITE_KEY;
  const release = sp.release && /^[A-Za-z0-9._-]{1,64}$/.test(sp.release) ? sp.release : (process.env.DEMO_RELEASE ?? 'dev');
  const blockMs = Math.min(2000, Math.max(0, Number.parseInt(sp.block ?? '', 10) || 150));
  if (!siteKey) {
    return (
      <main>
        <h1>Demo not configured</h1>
        <p>
          Set <code>DEMO_SITE_KEY</code> to a site key (see <code>.env.example</code>) and run <code>npm run db:seed</code>, or open
          this page with <code>?site=YOUR_SITE_KEY</code>.
        </p>
      </main>
    );
  }
  return (
    <main>
      <h1>deployvitals demo page</h1>
      <p>This page loads the script-tag SDK (release <code>{release}</code>). Click the button, then leave the page: the beacon is sent when the page is hidden.</p>
      <SlowButton blockMs={blockMs} />
      <script src="/v.js" data-site={siteKey} data-release={release} defer />
    </main>
  );
}
