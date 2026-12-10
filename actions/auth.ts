'use server';

import { z } from 'zod';
import { type CreateUserData } from '@/types/user';
import { ZSignupData, type SignupData } from '@/types/auth';
import { type FormActionState } from '@/actions/types';
import userService from '@/server/services/user.service';

export async function signup(
  _prevState: FormActionState<SignupData>,
  formData: FormData,
): Promise<FormActionState<SignupData>> {
  const result = ZSignupData.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    const { fieldErrors, formErrors } = z.flattenError(result.error);
    return {
      message: formErrors.length ? formErrors[0] : null,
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
  } catch (error) {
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
