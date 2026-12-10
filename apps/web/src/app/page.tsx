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
    <main className="flex flex-1 flex-col justify-between px-5 pb-[28px] pt-[18px]">
      <div className="mt-[56px] flex flex-col items-center text-center">
        <Logo variant="stacked" size={66} wordmarkSize={29} gap={10} />
        <p className="mt-[14px] font-serif text-[16px] italic font-medium text-brand-600">
          Built in Zimbabwe, built for marriage.
        </p>
        <p className="mt-[18px] max-w-[280px] text-[15.5px] text-ink-muted">
          No swiping, no games. Just verified profiles, a few thoughtful matches a day and safety built in
          from the start.
        </p>
      </div>
      <div className="flex flex-col gap-[10px]">
        <a
          href="/signup"
          className="block w-full rounded-[14px] bg-brand-500 px-[18px] py-[13px] text-center text-[15px] font-bold text-cream transition-transform active:scale-[0.98]"
        >
          Get started
        </a>
        <a href="/signup" className="self-center text-[13.5px] font-bold text-brand-500">
          Already a member? Log in
        </a>
        <p className="text-center text-[11.5px] text-ink-faint">For marriage-minded adults 18+.</p>
      </div>
    </main>
  );
}
