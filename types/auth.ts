import { z } from 'zod';
import { ZCreateUserData } from './user';

export const ZSignupData = ZCreateUserData.extend({
  confirmPassword: z.string(),
}).refine((data) => data.password === data.confirmPassword, {
  message: 'Passwords do not match',
  path: ['confirmPassword'],
});

export type SignupData = z.infer<typeof ZSignupData>;
