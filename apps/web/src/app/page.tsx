'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { Logo } from '@/components/Logo';

export default function HomePage() {
  const { me, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!me) return;
    router.replace(me.onboardingComplete ? '/matches' : '/onboarding');
  }, [loading, me, router]);

  if (loading) {
    return <div className="flex flex-1 items-center justify-center p-8 text-sm text-gray-500">Loading…</div>;
  }

  if (me) {
    return null;
  }

  return (
    <main className="flex flex-1 flex-col justify-between p-6">
      <div className="mt-16 space-y-2 text-center">
        <Logo variant="stacked" size={64} />
        <p className="font-serif text-base italic text-brand-600">Built in Zimbabwe, built for marriage.</p>
        <p className="mx-auto max-w-[280px] text-gray-600">
          No swiping, no games. Just verified profiles, a few thoughtful matches a day and safety built in
          from the start.
        </p>
      </div>
      <div className="space-y-3 pb-8">
        <a
          href="/signup"
          className="block rounded-xl bg-brand-500 py-3 text-center font-semibold text-white active:bg-brand-600"
        >
          Get started
        </a>
        <a href="/signup" className="block text-center text-sm font-semibold text-brand-600">
          Already a member? Log in
        </a>
        <p className="text-center text-xs text-gray-400">For marriage-minded adults 18+.</p>
      </div>
    </main>
  );
}
