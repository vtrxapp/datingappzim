import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { SupabaseAuthService } from '../../auth/supabase-auth.service';
import { extractBearerToken } from '../bearer-token.util';

/**
 * Tracks throttling by signed-in user instead of IP wherever a valid access
 * token is present, so users sharing an IP (carrier NAT, office/campus Wi-Fi -
 * common on Zimbabwean mobile networks) don't consume each other's allowance.
 * Falls back to the stock IP-based tracker for unauthenticated requests or an
 * invalid/expired token. Only tokens this instance has already verified count
 * (a client can't dodge its limit by inventing a new user id per request), and
 * no verification work is done here: an unknown token is limited by IP first,
 * so a flood of made-up tokens can't make the API call Supabase before it is
 * throttled. JwtAuthGuard verifies the token afterwards, so from the next
 * request on the same token is tracked by user.
 */
@Injectable()
export class UserOrIpThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly supabaseAuth: SupabaseAuthService,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const token = extractBearerToken(req.headers?.authorization);
    const identity = token ? this.supabaseAuth.peekVerified(token) : null;
    if (identity) {
      return `user:${identity.authUserId}`;
    }
    return super.getTracker(req);
  }
}
