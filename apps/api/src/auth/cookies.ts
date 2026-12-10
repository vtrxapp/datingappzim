import { Response } from 'express';
import { IssuedTokens } from './auth.service';

export function setAuthCookies(res: Response, tokens: IssuedTokens): void {
  const secure = process.env.NODE_ENV === 'production';
  // The web app and API are on different registrable domains in production
  // (e.g. vercel.app vs onrender.com), so the cookie needs SameSite=None to
  // survive cross-site fetch/XHR requests; SameSite=None requires Secure.
  // Locally, web and api share the same site (localhost) under Lax.
  const sameSite = secure ? 'none' : 'lax';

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
