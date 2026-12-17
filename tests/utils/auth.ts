import assert from 'assert';
import { createAuth } from '@/server/auth/auth';
import { generateId } from '@/server/db/id';
import type { Db } from '@/server/db/client';

/**
 * Signs up a new user and returns request headers carrying their session cookie.
 * Pass the headers to whatever reads the request, ex: a mocked next/headers `headers()`.
 */
export async function signUpTestUser(db: Db) {
  const username = `user_${generateId(6)}`;
  const email = `${username}@example.com`;
  const auth = createAuth(db, { allowedSignupEmails: [email] });
  const { headers } = await auth.api.signUpEmail({
    body: {
      username,
      displayUsername: username,
      email,
      firstName: 'Test',
      lastName: 'User',
      name: 'Test User',
      password: 'password123',
    },
    returnHeaders: true,
  });
  const setCookie = headers.get('set-cookie');
  assert(setCookie, 'Sign up did not set a session cookie');
  // "name=value; Path=/; ..." -> "name=value"
  return new Headers({ cookie: setCookie.split(';')[0] });
}
