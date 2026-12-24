'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

/** Polls the status endpoint until the first beacon lands, then re-renders the dashboard. */
export function WaitingForData({ siteId }: { siteId: string }) {
  const router = useRouter();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const res = await fetch(`/api/sites/${siteId}/status`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        setFailed(false);
        if ((await res.json()).lastEventAt) return router.refresh();
      } catch {
        setFailed(true);
      }
      if (!stopped) setTimeout(tick, 5000);
    };
    const t = setTimeout(tick, 5000);
    return () => {
      stopped = true;
      clearTimeout(t);
    };
  }, [siteId, router]);
  return (
    <p className="muted" role="status">
      {failed ? 'Could not check for data; retrying every 5 seconds…' : 'Waiting for the first beacon… this page updates by itself.'}
    </p>
  );
}
