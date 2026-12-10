'use client';

import Link from 'next/link';

/**
 * Browser return URL for a payment provider that uses a web-redirect flow.
 * No provider is wired in yet; this page exists so a redirect-based
 * checkout has somewhere sensible to land once one is.
 */
export default function PremiumReturnPage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-gray-600">Thanks! We're confirming your payment now.</p>
      <Link href="/settings/premium" className="text-brand-600 underline">
        Back to upgrade status
      </Link>
    </main>
  );
}
