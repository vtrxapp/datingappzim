import { AuthError, isAuthRetryableFetchError } from '@supabase/supabase-js';

/** Turns a Supabase Auth error into a message a person can act on. */
export function describeAuthError(error: unknown, fallback: string): string {
  if (!(error instanceof AuthError)) {
    return error instanceof TypeError
      ? "Couldn't reach the sign-in service. Check your connection and try again."
      : fallback;
  }
  if (isAuthRetryableFetchError(error) || error.status === 0) {
    return "Couldn't reach the sign-in service. Check your connection and try again.";
  }
  switch (error.code) {
    case 'otp_expired':
      return 'That code is wrong or has expired. Check it, or request a new one.';
    case 'over_sms_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many attempts. Please wait a minute, then try again.';
    case 'phone_provider_disabled':
    case 'sms_send_failed':
      return "We couldn't send a text to this number right now. Please try again later.";
    case 'validation_failed':
      return 'Enter your number in international format, e.g. +263771234567';
  }
  if (error.status === 429) {
    return 'Too many attempts. Please wait a minute, then try again.';
  }
  if (typeof error.status === 'number' && error.status >= 500) {
    return 'The sign-in service is having trouble. Please try again in a moment.';
  }
  return error.message || fallback;
}
