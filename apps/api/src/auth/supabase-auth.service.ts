import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoTrueClient, isAuthRetryableFetchError } from '@supabase/auth-js';

/** The identity a verified Supabase access token proves. */
export interface VerifiedIdentity {
  /** Supabase auth user id (auth.users.id). */
  authUserId: string;
  /** E.164 phone number (with leading +), or null if the auth user has no phone. */
  phone: string | null;
  /**
   * When the person last proved who they are (the OTP verification that started
   * this session), in ms since epoch, from the token's `amr` claim. Refreshing a
   * session keeps the original time, so this tells a fresh sign-in from an old
   * session. Null if the token doesn't say.
   */
  authenticatedAtMs: number | null;
}

/** Latest authentication time in a token's `amr` claim ([{ method, timestamp }], seconds), in ms. */
function authenticatedAtFromAmr(amr: unknown): number | null {
  if (!Array.isArray(amr)) return null;
  const times = amr
    .map((entry) => (entry && typeof entry.timestamp === 'number' ? entry.timestamp * 1000 : NaN))
    .filter((t) => Number.isFinite(t));
  return times.length ? Math.max(...times) : null;
}

interface CacheEntry {
  identity: VerifiedIdentity;
  expiresAtMs: number;
}

/** Upper bound on how long a verified token is trusted from cache, even if its own exp is later. */
const MAX_CACHE_MS = 5 * 60_000;
const MAX_CACHE_ENTRIES = 5_000;

/** Supabase stores phones without the leading "+"; everything in our database uses E.164 with it. */
export function toE164(phone: string | undefined | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/[^\d]/g, '');
  return digits ? `+${digits}` : null;
}

/**
 * Verifies Supabase Auth access tokens. Supabase Auth is the only identity
 * provider: it owns OTP delivery, sessions and refresh. This API only checks
 * that a bearer token was issued by our Supabase project and is unexpired.
 *
 * `auth.getClaims()` verifies asymmetric (ES256/RS256) tokens locally against the
 * project's cached JWKS, and falls back to asking Supabase Auth for legacy
 * HS256 tokens. Successful verifications are cached (keyed by the token itself,
 * never longer than the token's own expiry) so the legacy path does not add a
 * network round trip to every request.
 */
@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private readonly auth: GoTrueClient;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(configService: ConfigService) {
    const url = configService.get<string>('supabase.url');
    const publishableKey = configService.get<string>('supabase.publishableKey');
    if (!url || !publishableKey) {
      // Fail fast at boot with an actionable message instead of 401-ing every request.
      throw new Error(
        'SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY must be set: the API verifies Supabase Auth sessions with them.',
      );
    }
    // The standalone Auth client, not supabase-js's createClient(): that also builds a
    // Realtime client, which needs a native WebSocket (Node 22+) and crashes the API at
    // boot on Node 20. Verifying tokens only ever needs Auth.
    this.auth = new GoTrueClient({
      url: `${url.replace(/\/+$/, '')}/auth/v1`,
      headers: { apikey: publishableKey, Authorization: `Bearer ${publishableKey}` },
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    });
  }

  /**
   * The identity for a token this instance has already verified, without doing
   * any verification work. Lets the rate limiter key by user for known tokens
   * while unknown tokens are limited by IP before anything is verified.
   */
  peekVerified(token: string): VerifiedIdentity | null {
    const cached = this.cache.get(token);
    return cached && cached.expiresAtMs > Date.now() ? cached.identity : null;
  }

  async verifyAccessToken(token: string): Promise<VerifiedIdentity> {
    const now = Date.now();
    const cached = this.cache.get(token);
    if (cached && cached.expiresAtMs > now) {
      return cached.identity;
    }
    if (cached) this.cache.delete(token);

    let result: Awaited<ReturnType<GoTrueClient['getClaims']>>;
    try {
      result = await this.auth.getClaims(token);
    } catch (error) {
      if (isAuthRetryableFetchError(error)) {
        this.logger.warn(`Supabase Auth unavailable while verifying a token: ${(error as Error).message}`);
        throw new ServiceUnavailableException('Sign-in service is temporarily unavailable. Please try again.');
      }
      // Other thrown errors (e.g. a malformed token that can't be decoded) are the caller's fault.
      this.logger.debug(`Token verification threw: ${(error as Error).message}`);
      throw new UnauthorizedException('Invalid or expired session');
    }

    const { data, error } = result;
    if (error) {
      if (isAuthRetryableFetchError(error) || (typeof error.status === 'number' && error.status >= 500)) {
        // Supabase Auth itself is unreachable. This is NOT the user's session being
        // invalid, so don't send a 401 that would make the client sign them out.
        this.logger.warn(`Supabase Auth unavailable while verifying a token: ${error.message}`);
        throw new ServiceUnavailableException('Sign-in service is temporarily unavailable. Please try again.');
      }
      throw new UnauthorizedException('Invalid or expired session');
    }

    const claims = data?.claims;
    if (!claims?.sub || claims.role !== 'authenticated') {
      throw new UnauthorizedException('Invalid or expired session');
    }

    const identity: VerifiedIdentity = {
      authUserId: claims.sub,
      phone: toE164(typeof claims.phone === 'string' ? claims.phone : null),
      authenticatedAtMs: authenticatedAtFromAmr((claims as { amr?: unknown }).amr),
    };

    const tokenExpiresAtMs = typeof claims.exp === 'number' ? claims.exp * 1000 : now;
    const expiresAtMs = Math.min(tokenExpiresAtMs, now + MAX_CACHE_MS);
    if (expiresAtMs > now) {
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        // Map iteration order is insertion order: drop the oldest entry.
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) this.cache.delete(oldest);
      }
      this.cache.set(token, { identity, expiresAtMs });
    }
    return identity;
  }
}
