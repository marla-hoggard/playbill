import { betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { username } from 'better-auth/plugins/username';
import { nextCookies } from 'better-auth/next-js';
import * as schema from '@/server/db/schema';
import { getDb, type Db } from '@/server/db/client';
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

function createAuth(db: Db) {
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
