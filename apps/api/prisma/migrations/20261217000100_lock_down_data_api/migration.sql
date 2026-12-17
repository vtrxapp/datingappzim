-- Defense in depth for Supabase. Every app table already has RLS enabled with
-- no policies (deny-all for the browser-facing anon/authenticated roles); this
-- also removes those roles' table privileges, so a policy added by mistake
-- later still can't expose user data through the Data API. The API itself
-- connects as the table owner and is unaffected.
--
-- Guarded so it is a no-op on plain Postgres (local dev, CI), where the
-- Supabase roles and objects don't exist.
DO $$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon')
     AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    FOREACH t IN ARRAY ARRAY[
      'User', 'Profile', 'ProfilePhoto', 'QuestionnaireResponse', 'Match', 'Message',
      'Report', 'Block', 'SafetyCheckin', 'Subscription', 'PaymentTransaction', '_prisma_migrations'
    ] LOOP
      IF to_regclass(format('public.%I', t)) IS NOT NULL THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', t);
      END IF;
    END LOOP;

    -- Supabase advisor (ERROR, security_definer_view): the waitlist funnel view ran
    -- with its owner's rights, letting anyone with the public key read it. Make it
    -- respect the caller's RLS (the dashboard still sees everything).
    IF to_regclass('public.waitlist_funnel') IS NOT NULL THEN
      ALTER VIEW public.waitlist_funnel SET (security_invoker = true);
    END IF;

    -- Supabase advisor (WARN): the event-trigger helper doesn't need to be callable
    -- through the API. Event triggers still fire regardless of EXECUTE grants.
    IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
      REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
    END IF;
  END IF;
END $$;
