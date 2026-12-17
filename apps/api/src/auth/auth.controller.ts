import { Controller, Get, Headers, HttpCode, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { MeDto, SessionStartedDto } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RequestUser } from '../common/types/authenticated-request';
import { extractBearerToken } from '../common/bearer-token.util';
import { UsersService } from '../users/users.service';
import { SupabaseAuthService } from './supabase-auth.service';

/**
 * Supabase Auth owns phone OTP, sessions, refresh and sign-out (all done by the
 * web app directly against Supabase). This controller only bridges a verified
 * Supabase session to our own User row.
 */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly supabaseAuth: SupabaseAuthService,
    private readonly usersService: UsersService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Sign-in handshake, called right after a successful OTP verification. Not behind
   * JwtAuthGuard on purpose: it is the one route allowed to reactivate a closed account.
   */
  @Post('session')
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async startSession(@Headers('authorization') authorization?: string): Promise<SessionStartedDto> {
    const token = extractBearerToken(authorization);
    if (!token) {
      throw new UnauthorizedException('Missing access token');
    }
    const identity = await this.supabaseAuth.verifyAccessToken(token);
    const { user, isNewUser } = await this.usersService.signIn(identity);
    return {
      userId: user.id,
      phone: user.phone,
      role: user.role,
      onboardingComplete: user.onboardingComplete,
      isNewUser,
    };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() currentUser: RequestUser): Promise<MeDto> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: currentUser.id } });
    return {
      userId: user.id,
      phone: user.phone,
      role: user.role,
      onboardingComplete: user.onboardingComplete,
    };
  }
}
