import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SignOutButton } from '@/components/SignOutButton.tsx';
import { currentUser } from '@/lib/session.ts';
import './globals.css';

export const metadata: Metadata = {
  title: 'deployvitals',
  description: "Self-hosted Core Web Vitals monitoring that tells you whether a deploy made real users' pages slower.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser().catch(() => null); // the header must render even if auth is misconfigured
  return (
    <html lang="en">
      <body>
        <header className="top">
          <div>
            <Link href="/" className="brand">
              <span className="logo" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24"><path d="M2 13h4l2-6 4 12 3-8 2 2h5" /></svg></span>
              deployvitals
            </Link>
            {user ? (
              <>
                <Link href="/sites">Sites</Link>
                <span className="muted">{user.email}</span>
                <SignOutButton />
              </>
            ) : (
              <Link href="/login">Sign in</Link>
            )}
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
