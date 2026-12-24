import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser } from '@/lib/session.ts';

export const dynamic = 'force-dynamic';

export default async function Home() {
  if (await currentUser().catch(() => null)) redirect('/sites');
  const demo = process.env.DEMO_SITE_ID;
  return (
    <main>
      <h1>Did your last deploy make real users&apos; pages slower?</h1>
      <p className="muted" style={{ maxWidth: 640 }}>
        deployvitals measures Core Web Vitals (LCP, INP, CLS) in your visitors&apos; browsers, per page and per release, and
        tells you when a release made a page significantly slower, and which element caused it. Self-hostable, no cookies,
        one small script.
      </p>
      <div className="row">
        <Link className="button" href="/login">Get started</Link>
        {demo && <Link href={`/sites/${demo}`}>See a live public dashboard</Link>}
        <Link href="/demo">Try the demo page</Link>
      </div>
    </main>
  );
}
