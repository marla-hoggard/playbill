import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { users } from '@/server/db/schema';

/** The full db schema for a user. Holds nothing sensitive: passwords live in the accounts table */
export const ZDbUser = createSelectSchema(users);
export type DbUser = z.infer<typeof ZDbUser>;

/**
 * The public user schema, used for API responses and frontend consumption.
 * Leaves out what the app doesn't show (email, timestamps, auth bookkeeping): add a field here
 * only when something needs it, since anything here can reach the browser.
 */
export const ZUser = ZDbUser.pick({
  id: true,
  username: true,
  displayUsername: true,
  firstName: true,
  lastName: true,
  name: true,
});
export type User = z.infer<typeof ZUser>;

export const ZFirstName = z
  .string()
  .trim()
  .min(1, 'First name is required')
  .max(100, 'First name must be at most 100 characters');

export const ZLastName = z
  .string()
  .trim()
  .min(1, 'Last name is required')
  .max(100, 'Last name must be at most 100 characters');

/**
 * Username, email and password changes go through Better Auth (server/auth/auth.ts),
 * which normalizes and validates them, so only names can be updated directly
 */
export const ZUpdateUserData = z
  .object({ firstName: ZFirstName, lastName: ZLastName })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateUserData = z.infer<typeof ZUpdateUserData>;
