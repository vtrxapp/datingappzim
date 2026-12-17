import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { getSupabase } from './supabase';

export class ApiError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the server could not be reached at all. */
    public status: number,
  ) {
    super(message);
  }

  /** True when the request never got a real answer (offline, timeout, API asleep or restarting). */
  get isUnavailable(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

const UNREACHABLE_MESSAGE = 'Could not reach Tariro. Check your connection and try again.';
/** Render's free tier can take ~a minute to wake; one request waits this long before giving up. */
const REQUEST_TIMEOUT_MS = 30_000;

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

/** AuthProvider registers here to re-check the session when the API rejects a request with 401. */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

/**
 * The current access token. getSession() reads local storage and only goes to
 * the network when the token has expired and must be refreshed; a refresh that
 * fails because Supabase is unreachable, overloaded (5xx) or rate limiting (429)
 * surfaces as "unavailable", never as a sign-out. Only a definite rejection of
 * the session (e.g. a revoked refresh token) returns null.
 */
export function isTransientAuthError(error: unknown): boolean {
  if (isAuthRetryableFetchError(error)) return true;
  const status = (error as { status?: number } | null)?.status;
  return typeof status === 'number' && (status >= 500 || status === 429);
}

async function getAccessToken(forceRefresh = false): Promise<string | null> {
  const auth = getSupabase().auth;
  const { data, error } = forceRefresh ? await auth.refreshSession() : await auth.getSession();
  if (error) {
    if (isTransientAuthError(error)) {
      throw new ApiError(UNREACHABLE_MESSAGE, 0);
    }
    return null;
  }
  return data.session?.access_token ?? null;
}

async function send(path: string, init: RequestInit | undefined, token: string | null): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    // Always same-origin: next.config.js rewrites /api/* to the real API.
    return await fetch(`/api${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        ...(init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init?.headers,
      },
    });
  } catch {
    // Network failure or our own timeout: the server gave no answer at all.
    throw new ApiError(UNREACHABLE_MESSAGE, 0);
  } finally {
    clearTimeout(timer);
  }
}

interface RequestOptions {
  /** Don't call the global 401 handler; for AuthProvider's own requests, which handle 401 themselves. */
  skipUnauthorizedHandler?: boolean;
}

async function request<T>(path: string, init?: RequestInit, options?: RequestOptions): Promise<T> {
  let token = await getAccessToken();
  let res = await send(path, init, token);

  // A 401 with a token can mean it expired between getSession() and the API
  // checking it. Force one refresh and retry once before believing it.
  if (res.status === 401 && token) {
    token = await getAccessToken(true);
    if (token) {
      res = await send(path, init, token);
    }
  }

  if (res.status === 401 && !options?.skipUnauthorizedHandler) {
    onUnauthorized?.();
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const message =
      res.status === 502 || res.status === 503 || res.status === 504
        ? 'Tariro is waking up. Please try again in a moment.'
        : (body?.message ?? 'Something went wrong');
    throw new ApiError(Array.isArray(message) ? message.join(', ') : message, res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>(path, undefined, options),
  post: <T>(path: string, data?: unknown, options?: RequestOptions) =>
    request<T>(path, { method: 'POST', body: data !== undefined ? JSON.stringify(data) : undefined }, options),
  postForm: <T>(path: string, formData: FormData) => request<T>(path, { method: 'POST', body: formData }),
  delete: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'DELETE', body: data !== undefined ? JSON.stringify(data) : undefined }),
};
