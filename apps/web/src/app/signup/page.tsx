'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { DEMO_PHONE_NUMBER } from 'shared';
import { Icon } from '@/components/Icon';
import { api, ApiError } from '@/lib/api-client';

const E164_REGEX = /^\+[1-9]\d{7,14}$/;

export default function SignupPage() {
  const [phone, setPhone] = useState('+263');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!E164_REGEX.test(phone)) {
      setError('Enter your number in international format, e.g. +263771234567');
      return;
    }

    setSubmitting(true);
    try {
      const { debugCode } = await api.post<{ ok: true; debugCode?: string }>('/auth/otp/request', { phone });
      const query = new URLSearchParams({ phone });
      if (debugCode) query.set('debugCode', debugCode);
      router.push(`/signup/verify?${query.toString()}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send code. Please try again.');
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
          {error && <p className="text-[13px] text-danger">{error}</p>}
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-[14px] bg-brand-500 px-[18px] py-[13px] text-[15px] font-bold text-cream transition-transform active:scale-[0.98] disabled:opacity-50"
          >
            {submitting ? 'Sending…' : 'Send code'}
          </button>
          <button
            type="button"
            onClick={() => setPhone(DEMO_PHONE_NUMBER)}
            className="text-[13px] text-ink-muted underline"
          >
            No real phone handy? Try the demo number
          </button>
        </form>
      </div>
    </main>
  );
}
