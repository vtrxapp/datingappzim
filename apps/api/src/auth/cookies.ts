import { Response } from 'express';
import { IssuedTokens } from './auth.service';

export function setAuthCookies(res: Response, tokens: IssuedTokens): void {
  const secure = process.env.NODE_ENV === 'production';
  // The web app proxies all /api/* requests to this service same-origin (see
  // apps/web/next.config.js), so the browser always sees this as a same-site
  // request and Lax is both sufficient and safer than None.
  const sameSite = 'lax';

  res.cookie('access_token', tokens.accessToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: tokens.accessTtlSeconds * 1000,
  });
  res.cookie('refresh_token', tokens.refreshToken, {
    httpOnly: true,
    secure,
    sameSite,
    path: '/',
    maxAge: tokens.refreshTtlSeconds * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie('access_token', { path: '/' });
  res.clearCookie('refresh_token', { path: '/' });
}
