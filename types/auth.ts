import { z } from 'zod';
import { ZFirstName, ZLastName, type User } from './user';

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 50;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 100;

export const ZSignupData = z
  .object({
    username: z
      .string()
      .trim()
      .min(
        USERNAME_MIN_LENGTH,
        `Username must be at least ${USERNAME_MIN_LENGTH} characters`,
      )
      .max(
        USERNAME_MAX_LENGTH,
        `Username must be at most ${USERNAME_MAX_LENGTH} characters`,
      )
      // Matches the default validator of Better Auth's username plugin, so errors show inline
      .regex(
        /^[a-zA-Z0-9_.]+$/,
        'Username can only contain letters, numbers, underscores and periods',
      ),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email('Please enter a valid email address')),
    firstName: ZFirstName,
    lastName: ZLastName,
    password: z
      .string()
      .min(
        PASSWORD_MIN_LENGTH,
        `Password must be at least ${PASSWORD_MIN_LENGTH} characters`,
      )
      .max(
        PASSWORD_MAX_LENGTH,
        `Password must be at most ${PASSWORD_MAX_LENGTH} characters`,
      ),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export type SignupData = z.infer<typeof ZSignupData>;

export const ZSigninData = z.object({
  username: z.string().trim().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
});

export type SigninData = z.infer<typeof ZSigninData>;

/** The signed-in user */
export type CurrentUser = User;
