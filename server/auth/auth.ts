import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { username } from 'better-auth/plugins/username';
import { nextCookies } from 'better-auth/next-js';
import * as schema from '@/server/db/schema';
import { getDb, type Db } from '@/server/db/client';
import { hideQueryValues } from '@/server/db/hide-query-values';
import { generateId } from '@/server/db/id';
import { formatFullName } from '@/lib/format';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from '@/types/auth';

/**
 * The URL Better Auth builds links from and accepts requests from.
 * BETTER_AUTH_URL wins when set (local dev). On Vercel it's left unset and the URLs Vercel
 * provides are allowed instead: the production domain (which follows a custom domain once one
 * is added), plus each preview's branch and deployment URLs, which change per preview.
 */
function getBaseURL(): BetterAuthOptions['baseURL'] {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;

  const vercelHosts = [
    process.env.VERCEL_PROJECT_PRODUCTION_URL,
    process.env.VERCEL_BRANCH_URL,
    process.env.VERCEL_URL,
  ].filter((host): host is string => !!host);
  if (vercelHosts.length === 0) return undefined;

  return { allowedHosts: vercelHosts, protocol: 'https' };
}

/** Error code Better Auth returns when sign up is refused for an email not on the allowlist */
export const EMAIL_NOT_ALLOWED = 'EMAIL_NOT_ALLOWED';

/** An allowlist entry that lets anyone sign up, ex: ALLOWED_SIGNUP_EMAILS=* for local dev */
const ALLOW_ANY_EMAIL = '*';

/** Parses a comma-separated email list, ex: "a@example.com, B@example.com" */
function parseEmailList(list: string | undefined): string[] {
  return (list ?? '')
    .split(',')
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email !== '');
}

interface CreateAuthOptions {
  /**
   * Who may create an account: emails, or '*' for anyone. Defaults to the ALLOWED_SIGNUP_EMAILS
   * env var, read on each sign up so changing it needs no deploy. Tests pass their own list.
   */
  allowedSignupEmails?: string[];
}

function createAuth(db: Db, { allowedSignupEmails }: CreateAuthOptions = {}) {
  return betterAuth({
    appName: 'Playbill',
    baseURL: getBaseURL(),
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
      // Our tables are plural (users, sessions...), Better Auth's models are singular
      usePlural: true,
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    user: {
      additionalFields: {
        firstName: { type: 'string', required: true },
        lastName: { type: 'string', required: true },
      },
      /*
       * Sign up is invite-only. Better Auth runs this before creating any user, whatever the sign
       * in method (Google included, once added), so it's the one place to gate new accounts.
       * '*' lets anyone sign up (for local dev). An empty or missing allowlist lets no one sign up,
       * so forgetting to set it in production closes sign up rather than opening it.
       * Existing users sign in as normal.
       */
      validateUserInfo({ user, source }) {
        if (source.action !== 'create-user') return;

        const allowed =
          allowedSignupEmails?.map((email) => email.toLowerCase()) ??
          parseEmailList(process.env.ALLOWED_SIGNUP_EMAILS);
        if (allowed.includes(ALLOW_ANY_EMAIL)) return;
        // Better Auth lowercases the email before this runs
        if (user.email && allowed.includes(user.email)) return;

        return {
          error: EMAIL_NOT_ALLOWED,
          errorDescription: 'Sign up is invite-only',
        };
      },
    },
    databaseHooks: {
      user: {
        create: {
          // Better Auth requires a name: keep it derived from first and last names
          async before(user) {
            const { firstName, lastName } = user;
            if (typeof firstName !== 'string' || typeof lastName !== 'string') {
              return false;
            }
            return { data: { ...user, name: formatFullName(firstName, lastName) } };
          },
        },
      },
    },
    logger: {
      // Better Auth logs failed queries whole, which would put session tokens in the logs
      log(level, message, ...details) {
        console[level](
          `[Better Auth] ${hideQueryValues(message)}`,
          ...details.map(hideQueryValues),
        );
      },
    },
    advanced: {
      database: { generateId: () => generateId() },
    },
    plugins: [
      username({
        minUsernameLength: USERNAME_MIN_LENGTH,
        maxUsernameLength: USERNAME_MAX_LENGTH,
      }),
      // Lets Server Actions set and clear the session cookie. Must be the last plugin
      nextCookies(),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * The primary export, the production singleton, used by Server Actions, the auth route, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 */
export default createAuth(getDb());

/**
 * Factory function to create a new auth instance with a custom database connection
 * Use this for testing
 */
export { createAuth };
