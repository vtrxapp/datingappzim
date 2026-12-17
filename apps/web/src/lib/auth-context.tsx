'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { MeDto, SessionStartedDto } from 'shared';
import { api, ApiError, isTransientAuthError, setUnauthorizedHandler } from './api-client';
import { getSupabase, isSupabaseConfigured } from './supabase';

/**
 * - loading:       working out who you are (reading the stored session, asking the API).
 * - signed_out:    no Supabase session. The only state that sends anyone to /signup.
 * - signed_in:     valid session, and the API has answered with your account (`me`).
 * - unavailable:   you ARE signed in, but the API could not be reached after several
 *                  tries (offline, or the server is still waking up). Never a logout.
 * - misconfigured: this build is missing its Supabase settings.
 */
export type AuthStatus = 'loading' | 'signed_out' | 'signed_in' | 'unavailable' | 'misconfigured';

interface AuthState {
  status: AuthStatus;
  me: MeDto | null;
  /** True while loading once at least one attempt to reach the API has failed. */
  reconnecting: boolean;
  /** Shorthand for status === 'loading'. */
  loading: boolean;
  /** Re-reads your account from the API (e.g. after onboarding completes). */
  refresh: () => Promise<void>;
  /** Retry after `unavailable`. */
  retry: () => void;
  /**
   * Call right after a successful OTP verification with the session it returned.
   * The only path to POST /auth/session, which may reactivate a closed account.
   */
  startSession: (session: Session) => void;
  logout: () => Promise<void>;
  /** Why the last sign-out happened: an explicit logout lands on the welcome page. */
  signedOutBy: 'logout' | 'session_ended' | null;
}

const AuthContext = createContext<AuthState | undefined>(undefined);

/**
 * Delays between attempts to reach the API. Together with each request's own
 * timeout this outlasts a Render free-tier cold start (~30-60s), then stops at a
 * "Try again" screen rather than retrying forever.
 */
const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 20_000];

/** AuthProvider's own requests handle 401 themselves; don't loop back into the global handler. */
const OWN_REQUEST = { skipUnauthorizedHandler: true };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>(isSupabaseConfigured ? 'loading' : 'misconfigured');
  const [me, setMe] = useState<MeDto | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [signedOutBy, setSignedOutBy] = useState<'logout' | 'session_ended' | null>(null);

  // Every load gets a generation number; results from a superseded load (a newer
  // sign-in, a sign-out, another tab) are dropped instead of overwriting state.
  const generation = useRef(0);
  const authUserId = useRef<string | null>(null);
  // Set when an OTP was just verified and the sign-in handshake hasn't completed
  // yet, so a retry after "unavailable" finishes that handshake rather than
  // falling back to a plain read.
  const pendingHandshakeFor = useRef<string | null>(null);
  // Read by the auth event listener, which is registered once.
  const statusRef = useRef(status);
  statusRef.current = status;

  const markSignedOut = useCallback((by: 'logout' | 'session_ended' = 'session_ended') => {
    generation.current += 1;
    authUserId.current = null;
    pendingHandshakeFor.current = null;
    setMe(null);
    setReconnecting(false);
    setSignedOutBy(by);
    setStatus('signed_out');
  }, []);

  /**
   * Resolves the signed-in Supabase user to their Tariro account. 'startSession'
   * is the post-OTP handshake (the only call that may reactivate a closed
   * account); 'me' is a plain read. Transient failures retry with backoff. A 401
   * means the session really is unusable, so the local session is cleared.
   */
  const load = useCallback(
    async (session: Session, mode: 'startSession' | 'me') => {
      const gen = ++generation.current;
      const sameUser = authUserId.current === session.user.id;
      authUserId.current = session.user.id;
      if (mode === 'startSession') pendingHandshakeFor.current = session.user.id;
      setSignedOutBy(null);
      if (sameUser) {
        // Re-checking the same account: keep showing it while we do.
        setStatus((s) => (s === 'signed_in' ? s : 'loading'));
      } else {
        // A different person: never leave the previous account's data on screen.
        setMe(null);
        setStatus('loading');
      }
      setReconnecting(false);

      for (let attempt = 0; ; attempt++) {
        try {
          const result: MeDto =
            mode === 'startSession'
              ? await api.post<SessionStartedDto>('/auth/session', undefined, OWN_REQUEST)
              : await api.get<MeDto>('/auth/me', OWN_REQUEST);
          if (gen !== generation.current) return;
          if (pendingHandshakeFor.current === session.user.id) pendingHandshakeFor.current = null;
          setMe({
            userId: result.userId,
            phone: result.phone,
            role: result.role,
            onboardingComplete: result.onboardingComplete,
          });
          setReconnecting(false);
          setStatus('signed_in');
          return;
        } catch (err) {
          if (gen !== generation.current) return;
          if (err instanceof ApiError && err.status === 401) {
            // Rejected even after a forced token refresh, or the account is
            // deactivated: drop the local session (no network needed).
            await getSupabase().auth.signOut({ scope: 'local' });
            if (gen === generation.current) markSignedOut();
            return;
          }
          const retryable = !(err instanceof ApiError) || err.isUnavailable || err.status >= 500;
          if (!retryable || attempt >= RETRY_DELAYS_MS.length) {
            setReconnecting(false);
            setStatus('unavailable');
            return;
          }
          setReconnecting(true);
          await sleep(RETRY_DELAYS_MS[attempt]);
          if (gen !== generation.current) return;
        }
      }
    },
    [markSignedOut],
  );

  const retry = useCallback(() => {
    const gen = generation.current;
    void getSupabase()
      .auth.getSession()
      .then(({ data, error }) => {
        // A logout or another sign-in happened meanwhile: it already set the state
        // (and the logout reason), so this stale check must not overwrite it.
        if (gen !== generation.current) return;
        if (error && isTransientAuthError(error)) {
          // Supabase couldn't refresh the session right now. That is not a sign-out.
          setReconnecting(false);
          setStatus('unavailable');
          return;
        }
        if (!data.session) {
          markSignedOut();
          return;
        }
        const mode = pendingHandshakeFor.current === data.session.user.id ? 'startSession' : 'me';
        void load(data.session, mode);
      });
  }, [load, markSignedOut]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const {
      data: { subscription },
    } = getSupabase().auth.onAuthStateChange((event, session) => {
      // Supabase warns against awaiting its own calls inside this callback, so
      // defer the work to the next tick.
      setTimeout(() => {
        if (event === 'INITIAL_SESSION') {
          if (session) void load(session, 'me');
          // No session can also mean the stored one couldn't be refreshed because
          // Supabase was unreachable. retry() asks again and tells the two apart:
          // "unavailable" for an outage, signed out only when there is no session.
          else retry();
        } else if (event === 'SIGNED_OUT') {
          // Another tab logged out, or Supabase rejected the refresh token. (Our
          // own logout already marked us signed out; don't overwrite its reason.)
          if (authUserId.current !== null) markSignedOut();
        } else if (event === 'SIGNED_IN' && session && session.user.id !== authUserId.current) {
          // Signed in from another tab (this tab's own sign-in already called
          // startSession). Supabase also re-emits SIGNED_IN on reload and refocus,
          // so this must never be the reactivating handshake: a plain read only.
          void load(session, 'me');
        } else if (
          (event === 'TOKEN_REFRESHED' || event === 'SIGNED_IN') &&
          session &&
          statusRef.current === 'unavailable'
        ) {
          // Supabase is reachable again (a background refresh just succeeded) while
          // we're showing "Can't reach Tariro": pick up where we left off.
          void load(session, pendingHandshakeFor.current === session.user.id ? 'startSession' : 'me');
        }
        // Otherwise TOKEN_REFRESHED / USER_UPDATED: same user, nothing to reload.
      }, 0);
    });
    return () => subscription.unsubscribe();
  }, [load, markSignedOut, retry]);

  // Any page's request got a 401: re-check the account (this signs out if the
  // session is no longer valid or the account was deactivated).
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    setUnauthorizedHandler(retry);
    return () => setUnauthorizedHandler(null);
  }, [retry]);

  // After giving up, try again by itself when the device comes back online or
  // the person returns to the app.
  useEffect(() => {
    if (status !== 'unavailable') return;
    const onWake = () => {
      if (document.visibilityState === 'visible') retry();
    };
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    return () => {
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
    };
  }, [status, retry]);

  const refresh = useCallback(async () => {
    const gen = generation.current;
    const result = await api.get<MeDto>('/auth/me', OWN_REQUEST);
    // Signed out (or switched account) while this was in flight: drop the answer.
    if (gen !== generation.current || authUserId.current === null) return;
    setMe(result);
    setStatus('signed_in');
  }, []);

  const startSession = useCallback((session: Session) => void load(session, 'startSession'), [load]);

  const logout = useCallback(async () => {
    const auth = getSupabase().auth;
    // Global sign-out also revokes the refresh token server-side. If Supabase
    // can't be reached, still drop the local session so "Log out" always works.
    const { error } = await auth.signOut();
    if (error) await auth.signOut({ scope: 'local' });
    markSignedOut('logout');
  }, [markSignedOut]);

  return (
    <AuthContext.Provider
      value={{
        status,
        me,
        reconnecting,
        loading: status === 'loading',
        refresh,
        retry,
        startSession,
        logout,
        signedOutBy,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
