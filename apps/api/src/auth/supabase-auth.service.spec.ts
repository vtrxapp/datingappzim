import { ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/auth-js';
import { SupabaseAuthService, toE164 } from './supabase-auth.service';

const getClaims = jest.fn();
jest.mock('@supabase/auth-js', () => {
  const actual = jest.requireActual('@supabase/auth-js');
  return { ...actual, GoTrueClient: jest.fn(() => ({ getClaims })) };
});

function config(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

const validConfig = config({ 'supabase.url': 'https://example.supabase.co', 'supabase.publishableKey': 'sb_publishable_x' });
const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;

describe('SupabaseAuthService', () => {
  beforeEach(() => getClaims.mockReset());

  it('refuses to start without its Supabase settings', () => {
    expect(() => new SupabaseAuthService(config({}))).toThrow(/SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY/);
  });

  it('returns the auth user id and an E.164 phone for a valid token', async () => {
    getClaims.mockResolvedValue({
      data: {
        claims: {
          sub: 'u-1',
          role: 'authenticated',
          phone: '263771234567',
          exp: inOneHour(),
          amr: [{ method: 'otp', timestamp: 1_800_000_000 }],
        },
      },
      error: null,
    });
    const service = new SupabaseAuthService(validConfig);
    expect(service.peekVerified('tok')).toBeNull();
    const expected = { authUserId: 'u-1', phone: '+263771234567', authenticatedAtMs: 1_800_000_000_000 };
    await expect(service.verifyAccessToken('tok')).resolves.toEqual(expected);
    // Once verified, the rate limiter can key by user without verifying again.
    expect(service.peekVerified('tok')).toEqual(expected);
  });

  it('caches a verified token so repeat requests skip verification', async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: 'u-1', role: 'authenticated', phone: '263771234567', exp: inOneHour() } },
      error: null,
    });
    const service = new SupabaseAuthService(validConfig);
    await service.verifyAccessToken('tok');
    await service.verifyAccessToken('tok');
    expect(getClaims).toHaveBeenCalledTimes(1);
  });

  it('does not cache past the token expiry', async () => {
    getClaims.mockResolvedValue({
      data: { claims: { sub: 'u-1', role: 'authenticated', phone: '1', exp: Math.floor(Date.now() / 1000) - 1 } },
      error: null,
    });
    const service = new SupabaseAuthService(validConfig);
    await service.verifyAccessToken('tok');
    await service.verifyAccessToken('tok');
    expect(getClaims).toHaveBeenCalledTimes(2);
  });

  it('answers 401 for an invalid or expired token', async () => {
    getClaims.mockResolvedValue({ data: null, error: new AuthApiError('invalid JWT', 401, 'bad_jwt') });
    const service = new SupabaseAuthService(validConfig);
    await expect(service.verifyAccessToken('tok')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('answers 503, not 401, when Supabase Auth is unreachable', async () => {
    getClaims.mockResolvedValue({ data: null, error: new AuthRetryableFetchError('fetch failed', 0) });
    const service = new SupabaseAuthService(validConfig);
    await expect(service.verifyAccessToken('tok')).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('answers 401 for a token that cannot be decoded', async () => {
    getClaims.mockRejectedValue(new Error('Invalid JWT structure'));
    const service = new SupabaseAuthService(validConfig);
    await expect(service.verifyAccessToken('not-a-jwt')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects anon-role tokens (e.g. the publishable key itself)', async () => {
    getClaims.mockResolvedValue({ data: { claims: { sub: 'x', role: 'anon', exp: inOneHour() } }, error: null });
    const service = new SupabaseAuthService(validConfig);
    await expect(service.verifyAccessToken('tok')).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe('toE164', () => {
  it.each([
    ['263771234567', '+263771234567'],
    ['+263771234567', '+263771234567'],
    ['', null],
    [undefined, null],
  ])('%p -> %p', (input, expected) => {
    expect(toE164(input)).toBe(expected);
  });
});
