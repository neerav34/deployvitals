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
            <Link href="/" className="brand">deployvitals</Link>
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
