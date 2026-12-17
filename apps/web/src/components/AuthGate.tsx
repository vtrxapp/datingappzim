'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { AuthStatusScreen } from './AuthStatusScreen';

/**
 * Wrap any page that requires a signed-in (and, by default, onboarded) user.
 * Only a definite sign-out redirects to /signup; a slow or unreachable API shows
 * a waiting/retry screen instead, so a cold server never looks like a logout.
 */
export function AuthGate({
  children,
  requireOnboarding = true,
}: {
  children: React.ReactNode;
  requireOnboarding?: boolean;
}) {
  const { status, me } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === 'signed_out') {
      router.replace('/signup');
    } else if (status === 'signed_in' && me && requireOnboarding && !me.onboardingComplete) {
      router.replace('/onboarding');
    }
  }, [status, me, requireOnboarding, router]);

  if (status !== 'signed_in' || !me || (requireOnboarding && !me.onboardingComplete)) {
    return <AuthStatusScreen />;
  }

  return <>{children}</>;
}
