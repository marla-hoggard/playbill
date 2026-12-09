import { z } from 'zod';

export const ZUser = z.object({
  id: z.string(),
  username: z.string(),
  email: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  createdAt: z.date(),
  updatedAt: z.date(),
});

export type User = z.infer<typeof ZUser>;

export const ZCreateUserData = z.object({
  username: z.string().trim().min(3).max(50),
  email: z.string().trim().toLowerCase().pipe(z.email()),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  password: z.string().min(8).max(100),
});

export type CreateUserData = z.infer<typeof ZCreateUserData>;

export const ZUpdateUserData = z
  .object({
    username: ZCreateUserData.shape.username.optional(),
    email: ZCreateUserData.shape.email.optional(),
    firstName: ZCreateUserData.shape.firstName.optional(),
    lastName: ZCreateUserData.shape.lastName.optional(),
    password: ZCreateUserData.shape.password.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type UpdateUserData = z.infer<typeof ZUpdateUserData>;
