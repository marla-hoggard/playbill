import { inspect } from 'util';
import { describe, it, expect, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { APIError } from 'better-auth/api';
import assert from 'assert';
import { getTestDb } from '@/tests/utils/db';
import { createAuth, EMAIL_NOT_ALLOWED } from '@/server/auth/auth';
import { schemaWithRelations } from '@/server/db/client';
import * as schema from '@/server/db/schema';

const testDb = getTestDb();
const auth = createAuth(testDb, {
  allowedSignupEmails: ['jane@example.com', 'other@example.com'],
});

const SIGNUP = {
  username: 'JaneDoe',
  displayUsername: 'JaneDoe',
  email: 'jane@example.com',
  firstName: 'Jane',
  lastName: 'Doe',
  name: 'Jane Doe',
  password: 'password123',
};

/** Signs in and returns request headers carrying the session cookie */
async function signInHeaders(username: string, password: string) {
  const { headers } = await auth.api.signInUsername({
    body: { username, password },
    returnHeaders: true,
  });
  const setCookie = headers.get('set-cookie');
  assert(setCookie);
  // "name=value; Path=/; ..." -> "name=value"
  return new Headers({ cookie: setCookie.split(';')[0] });
}

async function getErrorCode(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  assert(error instanceof APIError);
  return error.body?.code;
}

describe('auth', () => {
  describe('sign up', () => {
    it('creates the user with a lowercase username and derived name', async () => {
      const { user } = await auth.api.signUpEmail({
        body: { ...SIGNUP, name: 'Ignored Name' },
      });

      const [dbUser] = await testDb
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, user.id));
      assert(dbUser);
      expect(dbUser.username).toBe('janedoe');
      expect(dbUser.displayUsername).toBe('JaneDoe');
      expect(dbUser.name).toBe('Jane Doe');
      expect(dbUser.firstName).toBe('Jane');
      expect(dbUser.emailVerified).toBe(false);
      expect(dbUser.id).toMatch(/^[a-z0-9]{8}$/);
    });

    it('stores a hashed password in a credential account', async () => {
      const { user } = await auth.api.signUpEmail({ body: SIGNUP });

      const accounts = await testDb
        .select()
        .from(schema.accounts)
        .where(eq(schema.accounts.userId, user.id));
      expect(accounts).toHaveLength(1);
      expect(accounts[0].providerId).toBe('credential');
      expect(accounts[0].password).toBeTruthy();
      expect(accounts[0].password).not.toBe(SIGNUP.password);
    });

    it('rejects a username taken in different casing', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });

      const code = await getErrorCode(
        auth.api.signUpEmail({
          body: {
            ...SIGNUP,
            username: 'janedoe',
            email: 'other@example.com',
          },
        }),
      );
      expect(code).toBe('USERNAME_IS_ALREADY_TAKEN');
    });

    it('rejects an email that is already used', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });

      const code = await getErrorCode(
        auth.api.signUpEmail({
          body: { ...SIGNUP, username: 'someoneelse' },
        }),
      );
      expect(code).toBe('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL');
    });
  });

  describe('sign up allowlist', () => {
    it('lets an allowed email sign up in any casing', async () => {
      const result = await auth.api.signUpEmail({
        body: { ...SIGNUP, email: 'Jane@Example.com' },
      });
      expect(result.user.email).toBe('jane@example.com');
    });

    it('refuses an email that is not on the allowlist', async () => {
      const code = await getErrorCode(
        auth.api.signUpEmail({
          body: { ...SIGNUP, email: 'stranger@example.com' },
        }),
      );
      expect(code).toBe(EMAIL_NOT_ALLOWED);
      expect(await testDb.select().from(schema.users)).toEqual([]);
    });

    it('matches allowlist entries regardless of their casing', async () => {
      const caseyAuth = createAuth(testDb, {
        allowedSignupEmails: ['Casey@Example.COM'],
      });
      const result = await caseyAuth.api.signUpEmail({
        body: { ...SIGNUP, email: 'casey@example.com' },
      });
      expect(result.user.email).toBe('casey@example.com');
    });

    describe('from ALLOWED_SIGNUP_EMAILS', () => {
      const envAuth = createAuth(testDb);

      afterEach(() => {
        vi.unstubAllEnvs();
      });

      it('allows the listed emails, ignoring spaces and casing', async () => {
        vi.stubEnv('ALLOWED_SIGNUP_EMAILS', 'other@example.com, JANE@example.com ,');
        const result = await envAuth.api.signUpEmail({ body: SIGNUP });
        expect(result.user.email).toBe('jane@example.com');
      });

      it('lets anyone sign up when it is *', async () => {
        vi.stubEnv('ALLOWED_SIGNUP_EMAILS', '*');
        const result = await envAuth.api.signUpEmail({
          body: { ...SIGNUP, email: 'anyone@example.com' },
        });
        expect(result.user.email).toBe('anyone@example.com');
      });

      it('lets no one sign up when it is empty', async () => {
        vi.stubEnv('ALLOWED_SIGNUP_EMAILS', '');
        const code = await getErrorCode(
          envAuth.api.signUpEmail({ body: SIGNUP }),
        );
        expect(code).toBe(EMAIL_NOT_ALLOWED);
      });
    });

    it('still lets an existing user sign in after they leave the allowlist', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });
      const closedAuth = createAuth(testDb, { allowedSignupEmails: [] });

      const result = await closedAuth.api.signInUsername({
        body: { username: 'janedoe', password: SIGNUP.password },
      });
      assert(result);
      expect(result.user.username).toBe('janedoe');
    });
  });

  describe('sign in', () => {
    it('signs in with any casing of the username', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });

      const result = await auth.api.signInUsername({
        body: { username: 'JANEDOE', password: SIGNUP.password },
      });
      assert(result);
      expect(result.user.displayUsername).toBe('JaneDoe');
    });

    it('rejects a wrong password and an unknown username the same way', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });

      const wrongPassword = await getErrorCode(
        auth.api.signInUsername({
          body: { username: 'janedoe', password: 'wrongpassword' },
        }),
      );
      const unknownUser = await getErrorCode(
        auth.api.signInUsername({
          body: { username: 'nobody', password: 'wrongpassword' },
        }),
      );
      expect(wrongPassword).toBe('INVALID_USERNAME_OR_PASSWORD');
      expect(unknownUser).toBe('INVALID_USERNAME_OR_PASSWORD');
    });
  });

  describe('sessions', () => {
    it('finds the signed-in user from the session cookie', async () => {
      await auth.api.signUpEmail({ body: SIGNUP });
      const headers = await signInHeaders('janedoe', SIGNUP.password);

      const session = await auth.api.getSession({ headers });

      assert(session);
      expect(session.user.username).toBe('janedoe');
      expect(session.user.firstName).toBe('Jane');
      expect(session.user.lastName).toBe('Doe');
    });

    it('has no session without a cookie', async () => {
      const session = await auth.api.getSession({ headers: new Headers() });
      expect(session).toBeNull();
    });

    it('deletes the session on sign out', async () => {
      const { user } = await auth.api.signUpEmail({ body: SIGNUP });
      const headers = await signInHeaders('janedoe', SIGNUP.password);

      await auth.api.signOut({ headers });

      expect(await auth.api.getSession({ headers })).toBeNull();
      const sessions = await testDb
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, user.id));
      // Only the session from sign up remains
      expect(sessions).toHaveLength(1);
    });
  });

  describe('logging', () => {
    it('never puts the session token in the logs or the error when its query fails', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      await auth.api.signUpEmail({ body: SIGNUP });
      const headers = await signInHeaders('janedoe', SIGNUP.password);
      const cookie = headers.get('cookie');
      assert(cookie);
      const realToken = decodeURIComponent(cookie.split('=')[1]).split('.')[0];
      const failing = createAuth(
        drizzle({
          client: new Pool({ connectionString: 'postgres://nobody@127.0.0.1:1/none' }),
          schema: schemaWithRelations,
        }),
      );

      const error = await failing.api.getSession({ headers }).then(
        () => null,
        (e: unknown) => e,
      );

      assert(error instanceof APIError);
      expect(logged).toHaveBeenCalled();
      const output = inspect([logged.mock.calls, error], { depth: null });
      expect(output).toContain('Failed query');
      expect(output).not.toContain(realToken);
      logged.mockRestore();
    });
  });
});
