import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { users } from '@/server/db/schema';

/** The full db schema for a user */
export const ZDbUser = createSelectSchema(users);
export type DbUser = z.infer<typeof ZDbUser>;

/**
 * The public user schema, excluding sensitive information
 * Used for API responses and frontend consumption
 */
export const ZUser = ZDbUser.omit({ passwordHash: true });
export type User = z.infer<typeof ZUser>;

export const ZCreateUserData = z.object({
  username: z
    .string()
    .trim()
    .min(3, 'Username must be at least 3 characters')
    .max(50, 'Username must be at most 50 characters'),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('Please enter a valid email address')),
  firstName: z
    .string()
    .trim()
    .min(1, 'First name is required')
    .max(100, 'First name must be at most 100 characters'),
  lastName: z
    .string()
    .trim()
    .min(1, 'Last name is required')
    .max(100, 'Last name must be at most 100 characters'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(100, 'Password must be at most 100 characters'),
});

export type CreateUserData = z.infer<typeof ZCreateUserData>;

export const ZUpdateUserData = ZCreateUserData.omit({ password: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateUserData = z.infer<typeof ZUpdateUserData>;
