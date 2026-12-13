'use server';

import { z } from 'zod';
import { revalidateTag } from 'next/cache';
import { type CreateUserData } from '@/types/user';
import { ZSignupData, type SignupData } from '@/types/auth';
import { type FormActionState } from '@/actions/types';
import { DuplicateResourceError } from '@/server/errors';
import userService from '@/server/services/user.service';

const DUPLICATE_MESSAGES: Record<keyof SignupData, string> = {
  username: 'This username is already taken.',
  email: 'An account with this email already exists.',
  firstName: '',
  lastName: '',
  password: '',
  confirmPassword: '',
};

export async function signup(
  _prevState: FormActionState<SignupData>,
  formData: FormData,
): Promise<FormActionState<SignupData>> {
  const result = ZSignupData.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    const { fieldErrors } = z.flattenError(result.error);
    return {
      message: null,
      fieldErrors,
      success: false,
    };
  }

  const createData: CreateUserData = {
    username: result.data.username,
    email: result.data.email,
    firstName: result.data.firstName,
    lastName: result.data.lastName,
    password: result.data.password,
  };

  try {
    await userService.createUser(createData);
    revalidateTag('playbill-users', { expire: 0 });
  } catch (error) {
    if (error instanceof DuplicateResourceError) {
      const field = error.field as keyof SignupData;
      return {
        message: null,
        fieldErrors: { [field]: [DUPLICATE_MESSAGES[field]] },
        success: false,
      };
    }
    const message =
      error instanceof Error ? error.message : 'Could not create account';
    return {
      message,
      fieldErrors: {},
      success: false,
    };
  }

  return {
    message: null,
    fieldErrors: {},
    success: true,
  };
}
