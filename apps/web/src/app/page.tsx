import Link from 'next/link';

export default function Home() {
  return (
    <main>
      <h1>deployvitals</h1>
      <p>Real-user Core Web Vitals (LCP, INP, CLS) per page and per release, so you can tell whether a deploy made your site slower.</p>
      <p>
        The dashboard arrives in a later milestone. For now, the <Link href="/demo">demo page</Link> sends real beacons to this
        collector&apos;s <code>/api/ingest</code> endpoint.
      </p>
    </main>
  );
}
