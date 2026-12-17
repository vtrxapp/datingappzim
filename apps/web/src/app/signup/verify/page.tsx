'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { describeAuthError } from '@/lib/auth-errors';
import { getSupabase } from '@/lib/supabase';
import { AuthStatusScreen } from '@/components/AuthStatusScreen';

const RESEND_COOLDOWN_SECONDS = 60;

function VerifyForm() {
  const params = useSearchParams();
  const phone = params.get('phone') ?? '';
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [verified, setVerified] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const cooldownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const router = useRouter();
  const { status, me, startSession } = useAuth();

  // Once Supabase has verified the code, AuthProvider runs the sign-in handshake
  // with our API (retrying through a cold start). Route as soon as it's done.
  useEffect(() => {
    if (status === 'signed_in' && me) {
      router.replace(me.onboardingComplete ? '/matches' : '/onboarding');
    }
  }, [status, me, router]);

  // If the account handshake definitively fails after a good code (the session is
  // rejected), don't leave a spinner up forever: return to the form with a reason.
  const leftSignedOut = useRef(false);
  useEffect(() => {
    if (!verified) return;
    if (status !== 'signed_out') {
      leftSignedOut.current = true;
    } else if (leftSignedOut.current) {
      leftSignedOut.current = false;
      setVerified(false);
      setError("We couldn't finish signing you in. Please request a new code and try again.");
    }
  }, [verified, status]);

  useEffect(() => () => {
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const { data, error: verifyError } = await getSupabase().auth.verifyOtp({ phone, token: code, type: 'sms' });
      if (verifyError || !data.session) {
        setError(describeAuthError(verifyError, 'Could not verify that code.'));
        return;
      }
      setVerified(true);
      startSession(data.session);
    } catch (err) {
      setError(describeAuthError(err, 'Could not verify that code.'));
    } finally {
      setSubmitting(false);
    }
  }

  function startCooldown() {
    setResendCooldown(RESEND_COOLDOWN_SECONDS);
    if (cooldownTimer.current) clearInterval(cooldownTimer.current);
    cooldownTimer.current = setInterval(() => {
      setResendCooldown((s) => {
        if (s <= 1 && cooldownTimer.current) clearInterval(cooldownTimer.current);
        return Math.max(s - 1, 0);
      });
    }, 1000);
  }

  async function handleResend() {
    setError(null);
    try {
      const { error: otpError } = await getSupabase().auth.signInWithOtp({ phone });
      if (otpError) {
        setError(describeAuthError(otpError, 'Could not resend code.'));
        return;
      }
      startCooldown();
    } catch (err) {
      setError(describeAuthError(err, 'Could not resend code.'));
    }
  }

  // Code accepted: show the shared waiting / waking-up / retry states until the
  // API confirms the account, instead of a form that looks like nothing happened.
  if (verified || status === 'signed_in') {
    return <AuthStatusScreen />;
  }

  return (
    <main className="flex flex-1 flex-col justify-center gap-6 p-6">
      <div className="space-y-1">
        <h1 className="text-xl font-bold text-brand-700">Enter the code</h1>
        <p className="text-sm text-gray-500">We sent a code to {phone || 'your phone'}.</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <input
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          placeholder="123456"
          aria-label="Verification code"
          className="w-full rounded-lg border border-gray-300 px-4 py-3 text-center text-2xl tracking-[0.5em] focus:border-brand-400 focus:outline-none"
        />
        {error && (
          <p role="alert" className="text-sm text-red-600">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting || code.length < 6 || !phone}
          className="w-full rounded-xl bg-brand-500 py-3 font-semibold text-white active:bg-brand-600 disabled:opacity-50"
        >
          {submitting ? 'Verifying…' : 'Verify'}
        </button>
        <button
          type="button"
          onClick={handleResend}
          disabled={resendCooldown > 0 || !phone}
          className="w-full text-sm text-brand-600 underline disabled:text-gray-400 disabled:no-underline"
        >
          {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
        </button>
        <a href="/signup" className="block text-center text-sm text-gray-500 underline">
          Use a different number
        </a>
      </form>
    </main>
  );
}

export default function VerifyPage() {
  return (
    <Suspense>
      <VerifyForm />
    </Suspense>
  );
}
