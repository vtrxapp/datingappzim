import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Reflector } from '@nestjs/core';
import {
  InjectThrottlerOptions,
  InjectThrottlerStorage,
  ThrottlerGuard,
  ThrottlerModuleOptions,
  ThrottlerStorage,
} from '@nestjs/throttler';
import { AccessTokenPayload } from '../../auth/types';

/**
 * Tracks throttling by signed-in user instead of IP wherever a valid access
 * token is present, so users sharing an IP (carrier NAT, office/campus Wi-Fi -
 * common on Zimbabwean mobile networks) don't consume each other's allowance.
 * Falls back to the stock IP-based tracker for unauthenticated requests or an
 * invalid/expired token.
 */
@Injectable()
export class UserOrIpThrottlerGuard extends ThrottlerGuard {
  constructor(
    @InjectThrottlerOptions() options: ThrottlerModuleOptions,
    @InjectThrottlerStorage() storageService: ThrottlerStorage,
    reflector: Reflector,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {
    super(options, storageService, reflector);
  }

  protected async getTracker(req: Record<string, any>): Promise<string> {
    const token = this.extractToken(req);
    if (token) {
      try {
        const payload = this.jwtService.verify<AccessTokenPayload>(token, {
          secret: this.configService.get('jwt.accessSecret'),
        });
        return `user:${payload.sub}`;
      } catch {
        // Invalid/expired token: fall through to IP-based tracking below.
      }
    }
    return super.getTracker(req);
  }

  private extractToken(req: Record<string, any>): string | null {
    if (req.cookies?.access_token) {
      return req.cookies.access_token;
    }
    const header = req.headers?.authorization;
    if (typeof header === 'string' && header.startsWith('Bearer ')) {
      return header.slice('Bearer '.length);
    }
    return null;
  }
}
