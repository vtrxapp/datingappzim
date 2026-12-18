import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { SupabaseAuthService } from '../../auth/supabase-auth.service';
import { UsersService } from '../../users/users.service';
import { AuthenticatedRequest } from '../types/authenticated-request';
import { extractBearerToken } from '../bearer-token.util';

/**
 * Authenticates a request from its Supabase Auth access token (Authorization:
 * Bearer ...) and resolves it to our own User row. Deactivated accounts are
 * rejected, so a still-unexpired token stops working the moment an account is
 * closed or actioned by a moderator. Signing in again (POST /auth/session) is
 * the only path that can reactivate one.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly supabaseAuth: SupabaseAuthService,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new UnauthorizedException('Missing access token');
    }

    const identity = await this.supabaseAuth.verifyAccessToken(token);
    const user = await this.usersService.resolveForRequest(identity);
    if (!user) {
      throw new UnauthorizedException({ message: 'Account not found or deactivated', code: 'ACCOUNT_INACTIVE' });
    }

    request.user = { id: user.id, role: user.role };
    this.usersService.touchLastActive(user.id);
    return true;
  }
}
