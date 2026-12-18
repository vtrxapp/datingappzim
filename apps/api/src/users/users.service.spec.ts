import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, User } from '@prisma/client';
import { UsersService } from './users.service';
import type { PrismaService } from '../prisma/prisma.service';

/** A tiny in-memory stand-in for prisma.user with the unique constraints that matter here. */
function fakePrisma(seed: Partial<User>[] = []) {
  const rows: User[] = seed.map((u, i) => ({
    id: `user-${i}`,
    phone: '',
    authUserId: null,
    phoneVerifiedAt: null,
    role: 'USER',
    status: 'ACTIVE',
    onboardingComplete: false,
    lastActiveAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    ...u,
  })) as User[];
  const matches =
    (where: any) =>
    (u: User): boolean =>
      Object.entries(where).every(([k, v]) =>
        k === 'OR'
          ? (v as any[]).some((w) => matches(w)(u))
          : v instanceof Date
            ? (u as any)[k] instanceof Date && (u as any)[k].getTime() === v.getTime()
            : (u as any)[k] === v,
      );
  const user = {
    findUnique: jest.fn(async ({ where }: any) => rows.find(matches(where)) ?? null),
    findFirst: jest.fn(async ({ where }: any) => rows.find(matches(where)) ?? null),
    create: jest.fn(async ({ data }: any) => {
      if (rows.some((u) => u.phone === data.phone || (data.authUserId && u.authUserId === data.authUserId))) {
        throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x' });
      }
      const row = { ...rows[0], id: `user-${rows.length}`, authUserId: null, deletedAt: null, onboardingComplete: false, role: 'USER', ...data } as User;
      rows.push(row);
      return row;
    }),
    updateMany: jest.fn(async ({ where, data }: any) => {
      const hits = rows.filter(matches(where));
      hits.forEach((row) => Object.assign(row, data));
      return { count: hits.length };
    }),
    findUniqueOrThrow: jest.fn(async ({ where }: any) => rows.find(matches(where))!),
    update: jest.fn(async ({ where, data }: any) => {
      const row = rows.find(matches(where))!;
      Object.assign(row, data);
      return row;
    }),
  };
  return { prisma: { user } as unknown as PrismaService, rows, user };
}

const config = (adminPhone: string | null = null) => ({ get: () => adminPhone }) as unknown as ConfigService;
const identity = {
  authUserId: '11111111-1111-1111-1111-111111111111',
  phone: '+263771234567',
  authenticatedAtMs: Date.now(), // just verified an OTP
};

describe('UsersService', () => {
  it('creates a new user on first sign-in', async () => {
    const { prisma, rows } = fakePrisma();
    const result = await new UsersService(prisma, config()).signIn(identity);
    expect(result.isNewUser).toBe(true);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ phone: identity.phone, authUserId: identity.authUserId, role: 'USER' });
  });

  it('links an account created before Supabase Auth by phone, keeping its data', async () => {
    const { prisma, rows } = fakePrisma([{ phone: identity.phone, onboardingComplete: true }]);
    const result = await new UsersService(prisma, config()).signIn(identity);
    expect(result.isNewUser).toBe(false);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: 'user-0', authUserId: identity.authUserId, onboardingComplete: true });
  });

  it('grants ADMIN to the bootstrap phone', async () => {
    const { prisma, rows } = fakePrisma();
    await new UsersService(prisma, config(identity.phone)).signIn(identity);
    expect(rows[0].role).toBe('ADMIN');
  });

  it('survives two first requests racing to create the same user', async () => {
    const { prisma, rows, user } = fakePrisma();
    // Simulate the other request winning between our lookups and our insert.
    user.create.mockImplementationOnce(async () => {
      rows.push({ ...({} as User), id: 'winner', phone: identity.phone, authUserId: identity.authUserId, deletedAt: null, role: 'USER' } as User);
      throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'x' });
    });
    const resolved = await new UsersService(prisma, config()).resolveForRequest(identity);
    expect(resolved).toEqual({ id: 'winner', role: 'USER' });
    expect(rows).toHaveLength(1);
  });

  it('rejects a session without a phone number', async () => {
    const { prisma } = fakePrisma();
    await expect(new UsersService(prisma, config()).signIn({ ...identity, phone: null })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('resolves deactivated accounts to null, and stops resolving right after deactivation', async () => {
    const { prisma } = fakePrisma([{ phone: identity.phone, authUserId: identity.authUserId }]);
    const service = new UsersService(prisma, config());
    expect(await service.resolveForRequest(identity)).toEqual({ id: 'user-0', role: 'USER' });
    await service.deactivate('user-0');
    expect(await service.resolveForRequest(identity)).toBeNull();
  });

  it('reactivates a closed account only through an explicit sign-in', async () => {
    const { prisma, rows } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: new Date(Date.now() - 60_000), status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    expect(await service.resolveForRequest(identity)).toBeNull();
    const result = await service.signIn(identity);
    expect(result.user.deletedAt).toBeNull();
    expect(rows[0].status).toBe('ACTIVE');
    expect(await service.resolveForRequest(identity)).toEqual({ id: 'user-0', role: 'USER' });
  });

  it('reuses a resolved user instead of querying on every request', async () => {
    const { prisma, user } = fakePrisma([{ phone: identity.phone, authUserId: identity.authUserId }]);
    const service = new UsersService(prisma, config());
    await service.resolveForRequest(identity);
    await service.resolveForRequest(identity);
    expect(user.findUnique).toHaveBeenCalledTimes(1);
  });

  it('does not reopen a closed account from a session that predates a fresh OTP', async () => {
    const { prisma, rows } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: new Date(), status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    const staleSession = { ...identity, authenticatedAtMs: Date.now() - 60 * 60_000 };
    await expect(service.signIn(staleSession)).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(service.signIn({ ...identity, authenticatedAtMs: null })).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rows[0].deletedAt).not.toBeNull();
  });

  it('never moves an account already linked to a different sign-in', async () => {
    const { prisma, rows } = fakePrisma([
      { phone: identity.phone, authUserId: '22222222-2222-2222-2222-222222222222', onboardingComplete: true },
    ]);
    await expect(new UsersService(prisma, config()).signIn(identity)).rejects.toBeInstanceOf(ConflictException);
    expect(rows[0].authUserId).toBe('22222222-2222-2222-2222-222222222222');
  });

  it('grants ADMIN to the bootstrap phone when linking an existing account', async () => {
    const { prisma, rows } = fakePrisma([{ phone: identity.phone }]);
    await new UsersService(prisma, config(identity.phone)).signIn(identity);
    expect(rows[0]).toMatchObject({ authUserId: identity.authUserId, role: 'ADMIN' });
  });

  it('keeps a deactivation that lands while a lookup is in flight', async () => {
    const { prisma, rows, user } = fakePrisma([{ phone: identity.phone, authUserId: identity.authUserId }]);
    const service = new UsersService(prisma, config());
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const activeSnapshot = { ...rows[0] };
    user.findUnique.mockImplementationOnce(async () => {
      await gate; // the lookup read the row while it was still active...
      return activeSnapshot;
    });
    const inFlight = service.resolveForRequest(identity);
    await service.deactivate('user-0'); // ...and the account was closed before it finished
    release();
    await inFlight;
    expect(await service.resolveForRequest(identity)).toBeNull();
  });

  it('does not undo a closure that lands between reading and reopening the account', async () => {
    const firstClosure = new Date('2026-01-01');
    const { prisma, rows, user } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: firstClosure, status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    user.updateMany.mockImplementationOnce(async (args: any) => {
      rows[0].deletedAt = new Date('2026-02-01'); // a moderator closes it again first
      return { count: rows.filter((u) => u.id === args.where.id && u.deletedAt === args.where.deletedAt).length };
    });
    await expect(service.signIn(identity)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rows[0].deletedAt).not.toBeNull();
  });

  it('does not reopen a closed account with a code entered before it was closed', async () => {
    const { prisma, rows } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: new Date(Date.now() - 60_000), status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    // Verified 5 minutes ago (within the 10-minute window), but the closure came after.
    const codeBeforeClosure = { ...identity, authenticatedAtMs: Date.now() - 5 * 60_000 };
    await expect(service.signIn(codeBeforeClosure)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rows[0].deletedAt).not.toBeNull();
  });

  it('refuses a sign-in whose account is closed while it is in progress', async () => {
    const { prisma, rows, user } = fakePrisma([{ phone: identity.phone, authUserId: identity.authUserId }]);
    const service = new UsersService(prisma, config());
    const activeSnapshot = { ...rows[0] };
    user.findUnique.mockImplementationOnce(async () => {
      // The sign-in read the account while active; it is closed before the sign-in finishes.
      await service.deactivate('user-0');
      return activeSnapshot;
    });
    await expect(service.signIn(identity)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(await service.resolveForRequest(identity)).toBeNull();
  });

  it('lets only the first of two sign-ins racing to link the same account win', async () => {
    const { prisma, rows, user } = fakePrisma([{ phone: identity.phone }]);
    const service = new UsersService(prisma, config());
    const other = { ...identity, authUserId: '22222222-2222-2222-2222-222222222222' };
    const unlinkedSnapshot = { ...rows[0] };
    // Both read the account while it was still unlinked.
    user.findUnique.mockImplementation(async ({ where }: any) =>
      where.authUserId ? (rows.find((u) => u.authUserId === where.authUserId) ?? null) : unlinkedSnapshot,
    );
    await service.signIn(identity);
    await expect(service.signIn(other)).rejects.toBeInstanceOf(ConflictException);
    expect(rows[0].authUserId).toBe(identity.authUserId);
  });

  it('does not reopen with a code verified in the same second as the closure', async () => {
    const closedAt = new Date(Math.floor(Date.now() / 1000) * 1000 - 30_000 + 800); // xx:xx:xx.800
    const { prisma, rows } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: closedAt, status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    // Supabase reports whole seconds: this code may have been entered at .100, before the closure.
    const sameSecond = { ...identity, authenticatedAtMs: closedAt.getTime() - 800 };
    await expect(service.signIn(sameSecond)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(rows[0].deletedAt).not.toBeNull();
    const nextSecond = { ...identity, authenticatedAtMs: closedAt.getTime() - 800 + 1000 };
    await expect(service.signIn(nextSecond)).resolves.toMatchObject({ isNewUser: false });
    expect(rows[0].deletedAt).toBeNull();
  });

  it('re-reads instead of returning a stale answer when a lookup meets an invalidation', async () => {
    const { prisma, rows, user } = fakePrisma([
      { phone: identity.phone, authUserId: identity.authUserId, deletedAt: new Date(Date.now() - 60_000), status: 'DEACTIVATED' },
    ]);
    const service = new UsersService(prisma, config());
    const find = (where: any) => rows.find((u) => Object.entries(where).every(([k, v]) => (u as any)[k] === v)) ?? null;
    let releaseLookup!: () => void;
    const lookupGate = new Promise<void>((resolve) => (releaseLookup = resolve));
    let releaseSignIn!: () => void;
    const signInGate = new Promise<void>((resolve) => (releaseSignIn = resolve));
    let lookupStarted!: () => void;
    const lookupRead = new Promise<void>((resolve) => (lookupStarted = resolve));
    user.findUniqueOrThrow.mockImplementationOnce(async ({ where }: any) => {
      await signInGate; // the sign-in has reopened the account and is about to publish
      return find(where)!;
    });
    const signIn = service.signIn(identity);
    await new Promise((r) => setImmediate(r));
    expect(rows[0].deletedAt).toBeNull(); // reopened in the database
    user.findUnique.mockImplementationOnce(async ({ where }: any) => {
      const snapshot = { ...find(where)! }; // 1. a request's lookup reads it while active...
      lookupStarted();
      await lookupGate; // ...and pauses
      return snapshot;
    });
    const lookup = service.resolveForRequest(identity);
    await lookupRead;
    await service.deactivate('user-0'); // 2. closed again
    releaseSignIn(); // the sign-in finishes: it sees the closure and invalidates
    await signIn;
    releaseLookup(); // 3. the paused lookup resumes and must not answer "active"
    expect(await lookup).toBeNull();
  });
});
