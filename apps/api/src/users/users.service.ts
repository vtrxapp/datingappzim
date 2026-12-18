import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, User } from '@prisma/client';
import { UserRole, UserStatus } from 'shared';
import { PrismaService } from '../prisma/prisma.service';
import type { VerifiedIdentity } from '../auth/supabase-auth.service';

const PRESENCE_TOUCH_INTERVAL_MS = 60_000;
/** How long a resolved authUserId -> user mapping is reused before re-reading the row. */
const RESOLVE_CACHE_MS = 30_000;
const RESOLVE_CACHE_MAX = 5_000;
/**
 * A closed account is only reopened by a session whose OTP was verified this
 * recently. A session that merely stayed alive (or was refreshed) since before
 * the account was closed must sign in again with a new code.
 */
const REACTIVATION_MAX_AUTH_AGE_MS = 10 * 60_000;

interface ResolvedUser {
  id: string;
  role: UserRole;
}

@Injectable()
export class UsersService {
  // Both maps live on a singleton provider, so they persist across requests.
  private readonly lastTouched = new Map<string, number>();
  private readonly resolved = new Map<
    string,
    { user: ResolvedUser | null; expiresAtMs: number; version: number }
  >();
  /** Increases with every cache write; tells whether an entry was written after a lookup began. */
  private resolvedVersion = 0;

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
    const startedAtVersion = this.resolvedVersion;
    const { user, isNewUser } = await this.linkOrCreate(identity);

    if (user.deletedAt) {
      if (!this.mayReopen(identity, user.deletedAt)) {
        throw new UnauthorizedException({
          code: 'ACCOUNT_INACTIVE',
          message: 'This account is closed. Sign in again with a new code to reopen it.',
        });
      }
      // Only reopen the closure we just read: if it was closed again since (e.g. by
      // a moderator), that newer closure wins and this sign-in is refused.
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, deletedAt: user.deletedAt },
        data: { deletedAt: null, status: UserStatus.ACTIVE, phoneVerifiedAt: new Date() },
      });
      if (count === 0) {
        throw new UnauthorizedException({
          code: 'ACCOUNT_INACTIVE',
          message: 'This account was closed. Please contact support.',
        });
      }
      const reactivated = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
      this.publishSignIn(identity.authUserId, { id: reactivated.id, role: reactivated.role as UserRole }, startedAtVersion);
      return { user: reactivated, isNewUser: false };
    }
    if (!isNewUser) {
      // Only while still open: an account closed since we read it stays closed.
      const { count } = await this.prisma.user.updateMany({
        where: { id: user.id, deletedAt: null },
        data: { phoneVerifiedAt: new Date() },
      });
      if (count === 0) {
        throw new UnauthorizedException({
          code: 'ACCOUNT_INACTIVE',
          message: 'This account was closed. Sign in again with a new code to reopen it.',
        });
      }
    }
    this.publishSignIn(identity.authUserId, { id: user.id, role: user.role as UserRole }, startedAtVersion);
    return { user, isNewUser };
  }

  /**
   * Reopening needs proof of a code entered recently AND after the account was
   * closed: a session verified before the closure must not undo it. Supabase
   * records the sign-in time in whole seconds, so the code must fall in a later
   * second than the closure (one entered in that same second could be from just
   * before it, so it doesn't count; the person simply requests another code).
   */
  private mayReopen(identity: VerifiedIdentity, deletedAt: Date): boolean {
    const authAtMs = identity.authenticatedAtMs;
    if (authAtMs === null) return false;
    if (Date.now() - authAtMs > REACTIVATION_MAX_AUTH_AGE_MS) return false;
    return Math.floor(authAtMs / 1000) > Math.floor(deletedAt.getTime() / 1000);
  }

  /**
   * Records a sign-in's "active" answer, unless something else (a closure, or a
   * lookup that saw one) was recorded while the sign-in was in progress. Then
   * the entry is dropped instead, so the next request reads the database.
   */
  private publishSignIn(authUserId: string, user: ResolvedUser, startedAtVersion: number): void {
    const current = this.resolved.get(authUserId);
    if (current && current.version > startedAtVersion) {
      this.invalidateResolution(authUserId);
      return;
    }
    this.cacheResolution(authUserId, user);
  }

  /**
   * Per-request resolution used by JwtAuthGuard: maps a verified Supabase identity
   * to our user, provisioning the row if the sign-in handshake never reached us
   * (e.g. the API was asleep at that moment). Returns null for a deactivated
   * account. Never reactivates; only signIn() does.
   */
  async resolveForRequest(identity: VerifiedIdentity): Promise<ResolvedUser | null> {
    const startedAtVersion = this.resolvedVersion;
    const cached = this.resolved.get(identity.authUserId);
    if (cached && cached.expiresAtMs > Date.now()) {
      return cached.user;
    }

    const { user } = await this.linkOrCreate(identity);
    const result: ResolvedUser | null = user.deletedAt ? null : { id: user.id, role: user.role as UserRole };

    // A sign-in or deactivation that finished while we were reading wins: don't
    // overwrite its fresher answer with what we read before it happened.
    const current = this.resolved.get(identity.authUserId);
    if (current && current.version > startedAtVersion) {
      if (current.expiresAtMs > Date.now()) return current.user;
      // Invalidated while we were reading (e.g. the account was closed): what we
      // read may be stale, so read again. Not cached; the next request caches.
      const { user: fresh } = await this.linkOrCreate(identity);
      return fresh.deletedAt ? null : { id: fresh.id, role: fresh.role as UserRole };
    }
    this.cacheResolution(identity.authUserId, result);
    return result;
  }

  /** Forces the next request to re-read the user, and stops lookups already in flight from caching. */
  private invalidateResolution(authUserId: string): void {
    this.resolved.delete(authUserId);
    this.resolved.set(authUserId, { user: null, expiresAtMs: 0, version: ++this.resolvedVersion });
  }

  private cacheResolution(authUserId: string, user: ResolvedUser | null): void {
    const now = Date.now();
    this.resolved.delete(authUserId); // re-insert at the end, so eviction stays oldest-first
    if (this.resolved.size >= RESOLVE_CACHE_MAX) {
      const oldest = this.resolved.keys().next().value;
      if (oldest !== undefined) this.resolved.delete(oldest);
    }
    this.resolved.set(authUserId, { user, expiresAtMs: now + RESOLVE_CACHE_MS, version: ++this.resolvedVersion });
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
      return { user: await this.linkExisting(byPhone, identity.authUserId), isNewUser: false };
    }

    const role = this.isBootstrapAdminPhone(phone) ? UserRole.ADMIN : UserRole.USER;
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
          if (winner.authUserId === identity.authUserId) {
            return { user: winner, isNewUser: false };
          }
          return { user: await this.linkExisting(winner, identity.authUserId), isNewUser: false };
        }
      }
      throw error;
    }
  }

  /**
   * Links a User row that has no Supabase identity yet (an account created before
   * the move to Supabase Auth). A row already linked to a different identity is
   * never moved: that would hand one person's account, matches and messages to
   * whoever now holds the number. Support resolves those cases by hand.
   */
  private async linkExisting(user: User, authUserId: string): Promise<User> {
    if (user.authUserId && user.authUserId !== authUserId) {
      throw new ConflictException({
        code: 'PHONE_LINKED_ELSEWHERE',
        message: 'This phone number is already linked to another Tariro sign-in. Please contact support.',
      });
    }
    const promoteToAdmin = this.isBootstrapAdminPhone(user.phone) && user.role !== UserRole.ADMIN;
    // Link only if still unlinked (or already ours): of two sign-ins racing for
    // the same row, the first one wins and the other gets the conflict below.
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, OR: [{ authUserId: null }, { authUserId }] },
      data: { authUserId, ...(promoteToAdmin ? { role: UserRole.ADMIN } : {}) },
    });
    if (count === 0) {
      throw new ConflictException({
        code: 'PHONE_LINKED_ELSEWHERE',
        message: 'This phone number is already linked to another Tariro sign-in. Please contact support.',
      });
    }
    return this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  }

  private isBootstrapAdminPhone(phone: string): boolean {
    const adminBootstrapPhone = this.configService.get<string | null>('adminBootstrapPhone');
    return Boolean(adminBootstrapPhone) && phone === adminBootstrapPhone;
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
    // Recorded as "closed" rather than just evicted, so a lookup already in flight
    // can't put the stale "active" answer back.
    if (user.authUserId) this.cacheResolution(user.authUserId, null);
    return user;
  }
}
