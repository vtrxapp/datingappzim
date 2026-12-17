// A minimal stand-in for Supabase Auth (GoTrue) used by the end-to-end tests.
// It implements just the endpoints supabase-js and the API touch for phone OTP:
// /otp, /verify, /token?grant_type=refresh_token, /logout, /user and the JWKS,
// and signs ES256 access tokens exactly like a project with asymmetric keys.
// A control endpoint lets tests simulate outages and inspect what happened.
import { createServer } from 'node:http';
import { createSign, generateKeyPairSync, randomUUID } from 'node:crypto';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const kid = randomUUID();
const jwk = { ...publicKey.export({ format: 'jwk' }), kid, alg: 'ES256', use: 'sig', key_ops: ['verify'] };

const b64url = (input) => Buffer.from(input).toString('base64url');

export function startFakeSupabaseAuth({ port, code = '123456' }) {
  const state = {
    down: false,
    accessTtlSeconds: 3600,
    usersByPhone: new Map(), // phone(no +) -> user
    refreshTokens: new Map(), // token -> { userId, authTime }
    lastOtpAt: new Map(),
    otpRequested: new Set(), // phones a code was actually sent to
    calls: [],
  };

  // authTime: when this session's OTP was verified (seconds). Like real Supabase,
  // refreshed tokens keep the original time in their `amr` claim.
  function sign(user, authTime) {
    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid }));
    const payload = b64url(
      JSON.stringify({
        iss: `http://localhost:${port}/auth/v1`,
        sub: user.id,
        aud: 'authenticated',
        role: 'authenticated',
        phone: user.phone,
        iat: now,
        exp: now + state.accessTtlSeconds,
        session_id: randomUUID(),
        amr: [{ method: 'otp', timestamp: authTime }],
      }),
    );
    const signer = createSign('SHA256');
    signer.update(`${header}.${payload}`);
    const signature = signer.sign({ key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    return `${header}.${payload}.${signature}`;
  }

  function session(user, authTime = Math.floor(Date.now() / 1000)) {
    const refresh = randomUUID();
    state.refreshTokens.set(refresh, { userId: user.id, authTime });
    return {
      access_token: sign(user, authTime),
      token_type: 'bearer',
      expires_in: state.accessTtlSeconds,
      expires_at: Math.floor(Date.now() / 1000) + state.accessTtlSeconds,
      refresh_token: refresh,
      user,
    };
  }

  function userFromToken(header) {
    const token = header?.replace(/^Bearer /i, '');
    try {
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      return [...state.usersByPhone.values()].find((u) => u.id === claims.sub) ?? null;
    } catch {
      return null;
    }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors).end();
      return;
    }
    const body = await new Promise((resolve) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => resolve(raw ? JSON.parse(raw) : {}));
    });
    const send = (status, json) => {
      res.writeHead(status, { ...cors, 'Content-Type': 'application/json' });
      res.end(json === undefined ? '' : JSON.stringify(json));
    };
    const fail = (status, errorCode, msg) => send(status, { code: errorCode, error_code: errorCode, msg, message: msg });

    if (url.pathname === '/__control') {
      Object.assign(state, body.set ?? {});
      if (body.reset) {
        state.calls = [];
        state.lastOtpAt.clear();
      }
      send(200, { calls: state.calls, refreshTokens: state.refreshTokens.size });
      return;
    }

    state.calls.push(`${req.method} ${url.pathname}${url.search}`);
    if (state.down) {
      req.socket.destroy(); // as if Supabase were unreachable
      return;
    }

    switch (url.pathname) {
      case '/auth/v1/.well-known/jwks.json':
        return send(200, { keys: [jwk] });
      case '/auth/v1/otp': {
        const phone = String(body.phone ?? '').replace(/^\+/, '');
        if (!/^\d{8,15}$/.test(phone)) return fail(400, 'validation_failed', 'Invalid phone number format');
        if (Date.now() - (state.lastOtpAt.get(phone) ?? 0) < 60_000) {
          return fail(429, 'over_sms_send_rate_limit', 'For security purposes, you can only request this after 60 seconds.');
        }
        state.lastOtpAt.set(phone, Date.now());
        state.otpRequested.add(phone);
        return send(200, {});
      }
      case '/auth/v1/verify': {
        const phone = String(body.phone ?? '').replace(/^\+/, '');
        // Like real Supabase: no code was ever sent to this phone, so nothing can match.
        if (!state.otpRequested.has(phone) || body.token !== code) {
          return fail(403, 'otp_expired', 'Token has expired or is invalid');
        }
        state.otpRequested.delete(phone); // a code works once
        let user = state.usersByPhone.get(phone);
        if (!user) {
          const now = new Date().toISOString();
          user = { id: randomUUID(), aud: 'authenticated', role: 'authenticated', phone, app_metadata: { provider: 'phone' }, user_metadata: {}, created_at: now, updated_at: now };
          state.usersByPhone.set(phone, user);
        }
        return send(200, session(user));
      }
      case '/auth/v1/token': {
        const stored = state.refreshTokens.get(body.refresh_token);
        if (!stored) return fail(400, 'refresh_token_not_found', 'Invalid Refresh Token: Refresh Token Not Found');
        state.refreshTokens.delete(body.refresh_token);
        const user = [...state.usersByPhone.values()].find((u) => u.id === stored.userId);
        return send(200, session(user, stored.authTime));
      }
      case '/auth/v1/logout': {
        const user = userFromToken(req.headers.authorization);
        if (user) for (const [t, s] of state.refreshTokens) if (s.userId === user.id) state.refreshTokens.delete(t);
        res.writeHead(204, cors).end();
        return;
      }
      case '/auth/v1/user': {
        const user = userFromToken(req.headers.authorization);
        return user ? send(200, user) : fail(401, 'bad_jwt', 'invalid JWT');
      }
      default:
        return fail(404, 'not_found', `Not found: ${url.pathname}`);
    }
  });

  return new Promise((resolve) => server.listen(port, () => resolve({ server, state })));
}
