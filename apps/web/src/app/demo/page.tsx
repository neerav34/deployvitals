import { SlowButton } from './SlowButton.tsx';

export const dynamic = 'force-dynamic'; // read env at request time, not build time

export default function DemoPage() {
  const siteKey = process.env.DEMO_SITE_KEY;
  if (!siteKey) {
    return (
      <main>
        <h1>Demo not configured</h1>
        <p>
          Set <code>DEMO_SITE_KEY</code> to a site key (see <code>.env.example</code>) and run <code>npm run db:seed</code>.
        </p>
      </main>
    );
  }
  return (
    <main>
      <h1>deployvitals demo page</h1>
      <p>This page loads the script-tag SDK. Click the button, then leave the page: the beacon is sent when the page is hidden.</p>
      <SlowButton blockMs={150} />
      <script src="/v.js" data-site={siteKey} data-release={process.env.DEMO_RELEASE ?? 'dev'} defer />
    </main>
  );
}
