'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/Icon';
import { useAuth } from '@/lib/auth-context';
import { describeAuthError } from '@/lib/auth-errors';
import { getSupabase } from '@/lib/supabase';

const E164_REGEX = /^\+[1-9]\d{7,14}$/;

export default function SignupPage() {
  const [phone, setPhone] = useState('+263');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();
  const { status, me } = useAuth();

  // Already signed in (e.g. opened /signup from a bookmark): go straight in.
  useEffect(() => {
    if (status === 'signed_in' && me) {
      router.replace(me.onboardingComplete ? '/matches' : '/onboarding');
    }
  }, [status, me, router]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!E164_REGEX.test(phone)) {
      setError('Enter your number in international format, e.g. +263771234567');
      return;
    }

    setSubmitting(true);
    try {
      const { error: otpError } = await getSupabase().auth.signInWithOtp({ phone });
      if (otpError) {
        setError(describeAuthError(otpError, 'Could not send code. Please try again.'));
        return;
      }
      router.push(`/signup/verify?phone=${encodeURIComponent(phone)}`);
    } catch (err) {
      setError(describeAuthError(err, 'Could not send code. Please try again.'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center gap-[10px] px-[14px] py-[10px]">
        <a href="/" aria-label="Back" className="rounded-[10px] p-[6px] text-brand-500">
          <Icon name="chevronLeft" size={20} />
        </a>
      </div>
      <div className="flex flex-1 flex-col justify-center gap-4 px-5 pb-[28px] pt-[18px]">
        <div>
          <h1 className="text-[21px]">What's your number?</h1>
          <p className="mt-[6px] text-[14px] text-ink-muted">We'll text you a one-time code. No passwords, no email.</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <input
            type="tel"
            inputMode="tel"
            autoFocus
            value={phone}
            onChange={(e) => setPhone(e.target.value.trim())}
            placeholder="+263771234567"
            className="w-full rounded-[12px] border border-hairline px-[14px] py-[12px] text-[17px] tracking-[0.02em] text-ink focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-500"
          />
          {error && (
            <p role="alert" className="text-[13px] text-danger">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-[14px] bg-brand-500 px-[18px] py-[13px] text-[15px] font-bold text-cream transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {submitting ? 'Sending…' : 'Send code'}
          </button>
        </form>
      </div>
    </main>
  );
}
