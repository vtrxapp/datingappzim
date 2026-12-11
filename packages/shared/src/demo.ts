/**
 * The one phone number that ever gets a visible OTP code in demo mode (see
 * apps/api/src/auth/auth.service.ts and apps/web/src/app/signup/page.tsx).
 * Deliberately not "any phone while SMS_PROVIDER=mock" -- the request
 * endpoint is public and unauthenticated, so echoing the code back for an
 * arbitrary phone would let anyone take over any account by phone number
 * alone. Shared here so the frontend hint and the backend gate can't drift.
 */
export const DEMO_PHONE_NUMBER = '+263700000001';
