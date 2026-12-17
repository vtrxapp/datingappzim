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
 * invalid/expired token. The token is verified (not just decoded) so a client
 * can't dodge its limit by inventing a new user id on every request.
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
    if (token) {
      try {
        const identity = await this.supabaseAuth.verifyAccessToken(token);
        return `user:${identity.authUserId}`;
      } catch {
        // Invalid/expired token (or Supabase unreachable): fall through to IP-based tracking.
      }
    }
    return super.getTracker(req);
  }
}
