'use client';

export default function DashboardError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main>
      <h1>Couldn&apos;t load this dashboard</h1>
      <p className="error" role="alert">The database may be waking up or unavailable. Your data is safe.</p>
      <button type="button" onClick={reset}>Try again</button>
    </main>
  );
}
