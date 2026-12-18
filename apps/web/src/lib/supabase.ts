import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Both values are public by design (the publishable key only grants what RLS
// allows, and every app table denies the anon/authenticated roles), so they are
// safe to ship in the browser bundle. Never put a service-role key here.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const isSupabaseConfigured = Boolean(url && publishableKey);

let client: SupabaseClient | null = null;

/**
 * The single Supabase client for the app. Supabase Auth owns the session: it
 * persists it in localStorage, refreshes the access token before it expires,
 * and broadcasts sign-in/sign-out to every open tab.
 */
export function getSupabase(): SupabaseClient {
  if (!url || !publishableKey) {
    throw new Error('Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).');
  }
  if (!client) {
    client = createClient(url, publishableKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
        storageKey: 'tariro-auth',
      },
    });
  }
  return client;
}
