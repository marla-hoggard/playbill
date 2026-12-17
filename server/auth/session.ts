import 'server-only';

import { cache } from 'react';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import auth from '@/server/auth/auth';
import type { CurrentUser } from '@/types/auth';

/**
 * The signed-in user, or null. The only place app code reads the session.
 * Reads request headers, so a Server Component calling it must sit behind a <Suspense> boundary.
 * Deduplicated per render, so components can each call it freely.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return null;

  const { id, username, displayUsername, firstName, lastName, name } =
    session.user;
  // The users table requires both, but Better Auth types them optional because its username plugin
  // allows users without one (ex: social sign in)
  if (!username || !displayUsername) {
    throw new Error(`User ${id} has no username`);
  }
  return { id, username, displayUsername, firstName, lastName, name };
});

/** The signed-in user. Redirects to the sign in page when no one is signed in */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect('/signin');
  return user;
}
