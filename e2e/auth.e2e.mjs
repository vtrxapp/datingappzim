// End-to-end auth journey tests: real browser (Playwright/Chromium), real
// Next.js production build, real NestJS API, real Postgres. Only Supabase Auth
// is simulated (./fake-supabase-auth.mjs), because a live project can't be
// driven by automated tests without sending real SMS.
//
// Run with `npm run test:e2e` (builds first). Needs E2E_DATABASE_URL pointing at
// a disposable Postgres database: the User table is wiped between tests, so the
// suite refuses to run against anything you haven't explicitly handed it.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PrismaClient } from '@prisma/client';
import { startFakeSupabaseAuth } from './fake-supabase-auth.mjs';

const ROOT = new URL('..', import.meta.url).pathname;
const SUPABASE_PORT = 54329;
const API_PORT = 4100;
const WEB_PORT = 3100;
const WEB = `http://localhost:${WEB_PORT}`;
const CODE = '123456';
const DATABASE_URL = process.env.E2E_DATABASE_URL;
if (!DATABASE_URL) {
  console.error(
    'E2E_DATABASE_URL is not set. These tests delete every user in the database they run against,\n' +
      'so point it at a throwaway database (with migrations applied), never your development data:\n' +
      '  E2E_DATABASE_URL=postgresql://tariro:tariro@localhost:5432/tariro_e2e?schema=public npm run test:e2e',
  );
  process.exit(1);
}

const children = [];
/** Stops the API and web servers. Also runs when the script dies early (failed start-up, browser launch). */
function stopChildren() {
  for (const child of children.splice(0)) {
    try {
      process.kill(-child.pid); // the whole process group (npm -> next)
    } catch {}
  }
}
process.on('exit', stopChildren);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));

function run(cmd, args, env) {
  const child = spawn(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  child.output = () => output;
  children.push(child);
  return child;
}
async function waitFor(url, label, child) {
  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {}
    await sleep(500);
  }
  throw new Error(`${label} did not start (${url})\n${child?.output().slice(-3000) ?? ''}`);
}

const { state: supabase } = await startFakeSupabaseAuth({ port: SUPABASE_PORT, code: CODE });
const control = (body) =>
  fetch(`http://localhost:${SUPABASE_PORT}/__control`, { method: 'POST', body: JSON.stringify(body) }).then((r) => r.json());

const db = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } });

const api = run('node', ['apps/api/dist/main.js'], {
  PORT: String(API_PORT),
  NODE_ENV: 'production',
  DATABASE_URL,
  SUPABASE_URL: `http://localhost:${SUPABASE_PORT}`,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
  STORAGE_PROVIDER: 'local',
});
run('npm', ['run', 'start', '--workspace', 'apps/web'], {
  WEB_PORT: String(WEB_PORT),
  API_PROXY_ORIGIN: `http://localhost:${API_PORT}`,
});

await waitFor(`http://localhost:${API_PORT}/api/health`, 'API', api);
await waitFor(WEB, 'web app');

const browser = await chromium.launch();
let phoneCounter = 0;
const newPhone = () => `+26377${String(Date.now()).slice(-5)}${String(++phoneCounter).padStart(2, '0')}`;

async function newPage(context) {
  const ctx = context ?? (await browser.newContext({ serviceWorkers: 'block' }));
  const page = await ctx.newPage();
  if (process.env.E2E_DEBUG) {
    page.on('console', (m) => console.log('    [browser]', m.text()));
    page.on('response', (r) => /\/api\/|\/auth\/v1/.test(r.url()) && console.log('    [net]', r.status(), r.request().method(), r.url()));
  }
  return { ctx, page };
}

/** What finishing onboarding leaves behind: the flag plus a profile. */
async function completeOnboarding(phone) {
  const user = await db.user.update({ where: { phone }, data: { onboardingComplete: true } });
  await db.profile.create({
    data: {
      userId: user.id,
      displayName: 'Test',
      dateOfBirth: new Date('1995-01-01'),
      gender: 'FEMALE',
      seekingGender: 'MALE',
      city: 'HARARE',
      seekingAgeMin: 25,
      seekingAgeMax: 40,
    },
  });
}

async function signIn(page, phone, code = CODE) {
  await page.goto(`${WEB}/signup`);
  await page.fill('input[type="tel"]', phone);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/signup\/verify/);
  await page.fill('input[aria-label="Verification code"]', code);
  await page.click('button[type="submit"]');
}

const results = [];
async function test(name, fn) {
  if (process.env.E2E_ONLY && !name.includes(process.env.E2E_ONLY)) return;
  await db.$executeRawUnsafe('TRUNCATE "User" CASCADE');
  await control({ set: { down: false, accessTtlSeconds: 3600 }, reset: true });
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  ✗ ${name}\n    ${error.message.split('\n')[0]}\n    ${error.stack?.split('\n').filter((l) => l.includes('auth.e2e')).join('\n    ')}`);
  }
}

console.log('Auth journey (real browser + API + Postgres, simulated Supabase Auth)');

await test('new user: phone -> wrong code error -> right code -> onboarding, account created', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await page.goto(WEB);
  await page.click('text=Get started');
  await page.waitForURL(/\/signup$/);
  await page.fill('input[type="tel"]', phone);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/signup\/verify/);
  await page.fill('input[aria-label="Verification code"]', '000000');
  await page.click('button[type="submit"]');
  await page.getByRole('alert').filter({ hasText: 'wrong or has expired' }).waitFor();
  await page.fill('input[aria-label="Verification code"]', CODE);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/onboarding/);
  const user = await db.user.findUnique({ where: { phone } });
  assert.ok(user?.authUserId, 'user row linked to the Supabase auth user');
  assert.equal(user.onboardingComplete, false);
  await ctx.close();
});

await test('session survives reloads and reopening the app; onboarded users land on /matches', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  const sessionCalls = [];
  page.on('request', (r) => r.url().endsWith('/api/auth/session') && sessionCalls.push(r.url()));
  await page.reload();
  await page.waitForURL(/\/matches/);
  // A reload only reads the account; it must never re-run the (reactivating) sign-in handshake.
  assert.equal(sessionCalls.length, 0, 'no POST /auth/session on reload');
  // "Reopen the app": a brand-new tab in the same browser profile, starting at /.
  const reopened = await ctx.newPage();
  await reopened.goto(WEB);
  await reopened.waitForURL(/\/matches/);
  await ctx.close();
});

await test('expired access token is refreshed transparently, no logout', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  // Age the stored session so it's expired on next load.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('tariro-auth'));
    s.expires_at = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem('tariro-auth', JSON.stringify(s));
  });
  await control({ reset: true });
  await page.reload();
  await page.waitForURL(/\/matches/);
  const { calls } = await control({});
  assert.ok(calls.some((c) => c.includes('grant_type=refresh_token')), 'refresh grant was used');
  await ctx.close();
});

await test('protected route while signed out redirects to /signup', async () => {
  const { ctx, page } = await newPage();
  await page.goto(`${WEB}/matches`);
  await page.waitForURL(/\/signup$/);
  await page.goto(`${WEB}/settings`);
  await page.waitForURL(/\/signup$/);
  await ctx.close();
});

await test('signed-in user opening /signup is sent into the app', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  await page.goto(`${WEB}/signup`);
  await page.waitForURL(/\/matches/);
  await ctx.close();
});

await test('API cold start: shows "Waking up", stays signed in, then continues', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  let failures = 2;
  await page.route('**/api/auth/me', (route) => (failures-- > 0 ? route.fulfill({ status: 503, body: '' }) : route.continue()));
  await page.goto(`${WEB}/matches`);
  await page.getByText('Waking up Tariro').waitFor();
  assert.ok(!page.url().includes('/signup'), 'never bounced to /signup');
  // Recovered into the real page, not the "Can't reach" screen (which also hides "Waking up").
  await page.getByRole('heading', { name: "Today's introductions" }).waitFor();
  assert.ok(page.url().endsWith('/matches'), `still on /matches, got ${page.url()}`);
  await ctx.close();
});

await test('API unreachable for good: "Try again" screen, never /signup; recovers on retry', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  await page.route('**/api/**', (route) => route.abort('connectionrefused'));
  await page.goto(`${WEB}/matches`);
  await page.getByText("Can't reach Tariro right now").waitFor({ timeout: 90_000 });
  assert.ok(page.url().endsWith('/matches'), `still on /matches, got ${page.url()}`);
  await page.unroute('**/api/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.locator('nav, main').first().waitFor();
  await page.getByText("Can't reach Tariro right now").waitFor({ state: 'detached' });
  await ctx.close();
});

await test('reopening with an expired session while Supabase is down: "Try again", not signed out', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  // The stored access token has expired, so opening the app must refresh it,
  // and Supabase can't be reached to do that.
  await page.evaluate(() => {
    const stored = JSON.parse(localStorage.getItem('tariro-auth'));
    stored.expires_at = Math.floor(Date.now() / 1000) - 60;
    localStorage.setItem('tariro-auth', JSON.stringify(stored));
  });
  await control({ set: { down: true } });
  await page.goto(`${WEB}/matches`);
  await page.getByText("Can't reach Tariro right now").waitFor();
  assert.ok(page.url().endsWith('/matches'), `still on /matches, got ${page.url()}`);
  assert.notEqual(await page.evaluate(() => localStorage.getItem('tariro-auth')), null, 'session kept');
  await control({ set: { down: false } });
  await page.getByRole('button', { name: 'Try again' }).click();
  // Supabase's client may still be backing off from the failed refresh; its next
  // successful background refresh (up to ~a minute) brings the app back by itself.
  await page.getByRole('heading', { name: "Today's introductions" }).waitFor({ timeout: 120_000 });
  await ctx.close();
});

await test('logout signs out everywhere: other tab follows, refresh token revoked', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  await page.goto(`${WEB}/settings`);
  const other = await ctx.newPage();
  if (process.env.E2E_DEBUG) other.on('console', (m) => console.log('    [other]', m.text()));
  await other.goto(`${WEB}/matches`);
  await other.waitForURL(/\/matches/);
  const before = await control({});
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /log out/i }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await other.waitForURL(/\/signup$/, { timeout: 15_000 });
  const after = await control({});
  assert.ok(after.refreshTokens < before.refreshTokens, 'refresh token revoked at Supabase');
  await page.goto(`${WEB}/matches`);
  await page.waitForURL(/\/signup$/);
  await ctx.close();
});

await test('logout still works while Supabase is unreachable', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  await page.goto(`${WEB}/settings`);
  await control({ set: { down: true } });
  page.on('dialog', (d) => d.accept());
  await page.getByRole('button', { name: /log out/i }).click();
  await page.waitForURL((u) => u.pathname === '/');
  assert.equal(await page.evaluate(() => localStorage.getItem('tariro-auth')), null);
  await ctx.close();
});

await test('Supabase unreachable at sign-in: clear message, no crash', async () => {
  const { ctx, page } = await newPage();
  await control({ set: { down: true } });
  await page.goto(`${WEB}/signup`);
  await page.fill('input[type="tel"]', newPhone());
  await page.click('button[type="submit"]');
  await page.getByRole('alert').filter({ hasText: "Couldn't reach the sign-in service" }).waitFor();
  await ctx.close();
});

await test('resend too soon: rate-limit message', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await page.goto(`${WEB}/signup`);
  await page.fill('input[type="tel"]', phone);
  await page.click('button[type="submit"]');
  await page.waitForURL(/\/signup\/verify/);
  await page.getByRole('button', { name: 'Resend code' }).click();
  await page.getByRole('alert').filter({ hasText: 'Too many attempts' }).waitFor();
  await ctx.close();
});

await test('returning user from before Supabase Auth is linked by phone and keeps their account', async () => {
  const phone = newPhone();
  const legacy = await db.user.create({ data: { phone, onboardingComplete: true } });
  const { ctx, page } = await newPage();
  await signIn(page, phone);
  await page.waitForURL(/\/matches/);
  const linked = await db.user.findUnique({ where: { phone } });
  assert.equal(linked.id, legacy.id, 'same account, not a duplicate');
  assert.ok(linked.authUserId);
  assert.equal(await db.user.count({ where: { phone } }), 1);
  await ctx.close();
});

await test('deactivated account is signed out; signing in again reactivates it', async () => {
  const { ctx, page } = await newPage();
  const phone = newPhone();
  await signIn(page, phone);
  await page.waitForURL(/\/onboarding/);
  await completeOnboarding(phone);
  await page.goto(`${WEB}/matches`);
  await page.waitForURL(/\/matches/);
  // Moderator action from elsewhere: the live session must stop working.
  await db.user.update({ where: { phone }, data: { deletedAt: new Date(), status: 'DEACTIVATED' } });
  await sleep(31_000); // the API caches resolved users for 30s
  await page.reload();
  await page.waitForURL(/\/signup$/);
  await control({ reset: true }); // clear the per-phone 60s resend limit
  await signIn(page, phone);
  await page.waitForURL(/\/matches/);
  const user = await db.user.findUnique({ where: { phone } });
  assert.equal(user.deletedAt, null);
  await ctx.close();
});

await browser.close();
await db.$disconnect();
stopChildren();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
if (failed.length) {
  console.log('\n--- API output (tail) ---\n' + api.output().split('\n').slice(-30).join('\n'));
}
process.exit(failed.length ? 1 : 0);
