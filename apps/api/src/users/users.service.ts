import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, User } from '@prisma/client';
import { UserRole, UserStatus } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import type { VerifiedIdentity } from '../auth/supabase-auth.service';

const PRESENCE_TOUCH_INTERVAL_MS = 60_000;
/** How long a resolved authUserId -> user mapping is reused before re-reading the row. */
const RESOLVE_CACHE_MS = 30_000;
const RESOLVE_CACHE_MAX = 5_000;

interface ResolvedUser {
  id: string;
  role: UserRole;
}

@Injectable()
export class UsersService {
  // Both maps live on a singleton provider, so they persist across requests.
  private readonly lastTouched = new Map<string, number>();
  private readonly resolved = new Map<string, { user: ResolvedUser | null; expiresAtMs: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {}

  findById(id: string) {
    return this.prisma.user.findFirst({ where: { id, deletedAt: null } });
  }

  /**
   * Explicit sign-in handshake, called once by the web app right after Supabase
   * verifies the OTP. Links the Supabase auth user to our User row (creating
   * one for a brand-new phone number), and reactivates a closed account, per
   * the "never hard-delete on account closure" rule.
   */
  async signIn(identity: VerifiedIdentity): Promise<{ user: User; isNewUser: boolean }> {
    const { user, isNewUser } = await this.linkOrCreate(identity);
    this.resolved.delete(identity.authUserId);

    if (user.deletedAt) {
      const reactivated = await this.prisma.user.update({
        where: { id: user.id },
        data: { deletedAt: null, status: UserStatus.ACTIVE, phoneVerifiedAt: new Date() },
      });
      return { user: reactivated, isNewUser: false };
    }
    if (!isNewUser) {
      await this.prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
    }
    return { user, isNewUser };
  }

  /**
   * Per-request resolution used by JwtAuthGuard: maps a verified Supabase identity
   * to our user, provisioning the row if the sign-in handshake never reached us
   * (e.g. the API was asleep at that moment). Returns null for a deactivated
   * account. Never reactivates; only signIn() does.
   */
  async resolveForRequest(identity: VerifiedIdentity): Promise<ResolvedUser | null> {
    const now = Date.now();
    const cached = this.resolved.get(identity.authUserId);
    if (cached && cached.expiresAtMs > now) {
      return cached.user;
    }

    const { user } = await this.linkOrCreate(identity);
    const result: ResolvedUser | null = user.deletedAt ? null : { id: user.id, role: user.role as UserRole };

    if (this.resolved.size >= RESOLVE_CACHE_MAX) {
      const oldest = this.resolved.keys().next().value;
      if (oldest !== undefined) this.resolved.delete(oldest);
    }
    this.resolved.set(identity.authUserId, { user: result, expiresAtMs: now + RESOLVE_CACHE_MS });
    return result;
  }

  /**
   * Finds the User for a Supabase auth user, linking a pre-existing row by phone
   * (accounts created before the move to Supabase Auth) or creating a new one.
   * Safe under concurrent first requests: a unique-constraint race re-reads the
   * row the other request created instead of failing.
   */
  private async linkOrCreate(identity: VerifiedIdentity): Promise<{ user: User; isNewUser: boolean }> {
    const linked = await this.prisma.user.findUnique({ where: { authUserId: identity.authUserId } });
    if (linked) {
      return { user: linked, isNewUser: false };
    }

    if (!identity.phone) {
      // Phone OTP is the only sign-in method, so every legitimate session carries a phone.
      throw new UnauthorizedException('This session has no verified phone number. Please sign in again.');
    }
    const phone = identity.phone;

    const byPhone = await this.prisma.user.findUnique({ where: { phone } });
    if (byPhone) {
      // Supabase enforces one auth user per phone, so if this row points at a
      // different (since-deleted) auth user, the phone's current owner is this one.
      const relinked = await this.prisma.user.update({
        where: { id: byPhone.id },
        data: { authUserId: identity.authUserId },
      });
      return { user: relinked, isNewUser: false };
    }

    const adminBootstrapPhone = this.configService.get<string | null>('adminBootstrapPhone');
    const role = adminBootstrapPhone && phone === adminBootstrapPhone ? UserRole.ADMIN : UserRole.USER;
    try {
      const created = await this.prisma.user.create({
        data: { phone, authUserId: identity.authUserId, role, phoneVerifiedAt: new Date() },
      });
      return { user: created, isNewUser: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const winner = await this.prisma.user.findFirst({
          where: { OR: [{ authUserId: identity.authUserId }, { phone }] },
        });
        if (winner) {
          if (winner.authUserId !== identity.authUserId) {
            return {
              user: await this.prisma.user.update({
                where: { id: winner.id },
                data: { authUserId: identity.authUserId },
              }),
              isNewUser: false,
            };
          }
          return { user: winner, isNewUser: false };
        }
      }
      throw error;
    }
  }

  /** Fire-and-forget presence tracking; must never slow down or fail the request it rides on. */
  touchLastActive(userId: string): void {
    const now = Date.now();
    if (now - (this.lastTouched.get(userId) ?? 0) < PRESENCE_TOUCH_INTERVAL_MS) {
      return;
    }
    this.lastTouched.set(userId, now);
    this.prisma.user.update({ where: { id: userId }, data: { lastActiveAt: new Date() } }).catch(() => {});
  }

  markOnboardingComplete(userId: string) {
    return this.prisma.user.update({ where: { id: userId }, data: { onboardingComplete: true } });
  }

  /** Soft-delete only. Message/match/report history is preserved for safety and audit purposes. */
  async deactivate(userId: string) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { deletedAt: new Date(), status: UserStatus.DEACTIVATED },
    });
    if (user.authUserId) this.resolved.delete(user.authUserId);
    return user;
  }
}
