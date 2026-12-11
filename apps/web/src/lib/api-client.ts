export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let refreshPromise: Promise<'refreshed' | 'unauthenticated' | 'unavailable'> | null = null;

/**
 * Coalesces concurrent 401s into a single refresh call instead of one per request.
 * Distinguishes a definitive "refresh token is invalid/expired" (401 from the API --
 * the user is genuinely logged out) from a transient failure (network error, 5xx):
 * the latter must not be treated as a logout, or a brief API blip would bounce a
 * still-valid session back to the phone entry screen exactly like the bug this fixes.
 */
function refreshAccessToken(): Promise<'refreshed' | 'unauthenticated' | 'unavailable'> {
  if (!refreshPromise) {
    refreshPromise = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then((res) => {
        if (res.ok) return 'refreshed' as const;
        if (res.status === 401) return 'unauthenticated' as const;
        return 'unavailable' as const;
      })
      .catch(() => 'unavailable' as const)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function request<T>(path: string, init?: RequestInit, isRetry = false): Promise<T> {
  // Always same-origin: next.config.js rewrites /api/* to the real API, so the
  // browser never makes a cross-site request (see the rewrite's own comment).
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });

  // The access-token cookie is short-lived (15 min by default). Without this, every
  // request made after it expires 401s and bounces the user back to the phone entry
  // screen even though their 30-day refresh token is still good. Refresh once and
  // retry instead of surfacing the 401.
  if (res.status === 401 && !isRetry && path !== '/auth/refresh') {
    const outcome = await refreshAccessToken();
    if (outcome === 'refreshed') {
      return request<T>(path, init, true);
    }
    if (outcome === 'unavailable') {
      // The refresh endpoint itself is unreachable or erroring -- not proof the
      // session is invalid. Surface a distinct, retryable error instead of the
      // original 401, so callers don't treat a network blip as a logout.
      throw new ApiError('Could not reach the server. Check your connection and try again.', 0);
    }
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }));
    throw new ApiError(body.message ?? 'Something went wrong', res.status);
  }

  if (res.status === 204) {
    return undefined as T;
  }
  return res.json() as Promise<T>;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'POST', body: data !== undefined ? JSON.stringify(data) : undefined }),
  postForm: <T>(path: string, formData: FormData) => request<T>(path, { method: 'POST', body: formData }),
  delete: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'DELETE', body: data !== undefined ? JSON.stringify(data) : undefined }),
};
