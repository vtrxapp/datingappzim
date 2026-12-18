'use client';

import { useAuth } from '@/lib/auth-context';

/**
 * What to show while we don't yet have an answer about who you are: a plain
 * loading line, a "waking up" note once the API has failed to answer at least
 * once, or (after the retries run out) a way to try again. You stay signed in
 * through all of these: only a definite sign-out ever leaves this screen for /signup.
 */
export function AuthStatusScreen() {
  const { status, reconnecting, retry } = useAuth();

  if (status === 'misconfigured') {
    return (
      <Panel title="Tariro isn't set up correctly">
        This build is missing its sign-in settings. If you run Tariro, set NEXT_PUBLIC_SUPABASE_URL and
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and redeploy.
      </Panel>
    );
  }

  if (status === 'unavailable') {
    return (
      <Panel title="Can't reach Tariro right now">
        You're still signed in. Check your connection, then try again.
        <button
          type="button"
          onClick={retry}
          className="mt-4 w-full rounded-[14px] bg-brand-500 px-[18px] py-[13px] text-[15px] font-bold text-cream transition-transform active:scale-[0.98]"
        >
          Try again
        </button>
      </Panel>
    );
  }

  if (reconnecting) {
    return (
      <div role="status" className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-[15px] font-bold text-ink">Waking up Tariro…</p>
        <p className="max-w-[260px] text-[13px] text-ink-muted">
          The first visit in a while can take up to a minute. You're still signed in.
        </p>
      </div>
    );
  }

  return (
    <div role="status" className="flex flex-1 items-center justify-center p-8 text-sm text-gray-500">
      Loading…
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="flex flex-1 flex-col items-center justify-center p-8 text-center">
      <div className="w-full max-w-[300px]">
        <p className="text-[17px] font-bold text-ink">{title}</p>
        <div className="mt-2 text-[14px] text-ink-muted">{children}</div>
      </div>
    </div>
  );
}
