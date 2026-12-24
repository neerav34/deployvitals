import Link from 'next/link';

export default function NotFound() {
  return (
    <main>
      <h1>Not found</h1>
      <p className="muted">This page doesn&apos;t exist, or it&apos;s a private dashboard you don&apos;t have access to.</p>
      <Link href="/">Home</Link>
    </main>
  );
}
