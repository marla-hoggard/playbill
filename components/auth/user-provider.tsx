'use client';

import { createContext, use, type ReactNode } from 'react';
import type { CurrentUser } from '@/types/auth';

const UserContext = createContext<Promise<CurrentUser | null> | null>(null);

/**
 * Shares the signed-in user with Client Components. Takes the promise unawaited, so the
 * page renders without waiting on the session: only the components reading it wait.
 */
export function UserProvider({
  userPromise,
  children,
}: {
  userPromise: Promise<CurrentUser | null>;
  children: ReactNode;
}) {
  return <UserContext value={userPromise}>{children}</UserContext>;
}

/**
 * The signed-in user, or null. Suspends until the session is read, so render the component
 * calling it inside a <Suspense> boundary. Server Components use getCurrentUser() instead.
 */
export function useCurrentUser(): CurrentUser | null {
  const userPromise = use(UserContext);
  if (!userPromise) {
    throw new Error('useCurrentUser must be used within a UserProvider');
  }
  return use(userPromise);
}
