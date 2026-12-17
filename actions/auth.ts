'use server';

import { z } from 'zod';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { APIError } from 'better-auth/api';
import {
  ZSigninData,
  ZSignupData,
  type SigninData,
  type SignupData,
} from '@/types/auth';
import { type FormActionState } from '@/actions/types';
import auth, { EMAIL_NOT_ALLOWED } from '@/server/auth/auth';
import { formatFullName } from '@/lib/format';

/**
 * Rebuilds every page for the new signed-in state. Setting the cookie alone re-renders the
 * current page, but the header lives in the root layout, which client navigation keeps, and
 * pages the browser already prefetched would still show the old state.
 */
function refreshForAuthChange() {
  revalidatePath('/', 'layout');
}

/** Better Auth error codes that belong to a specific signup field */
const SIGNUP_FIELD_ERRORS: Record<
  string,
  { field: keyof SignupData; message: string }
> = {
  USERNAME_IS_ALREADY_TAKEN: {
    field: 'username',
    message: 'This username is already taken.',
  },
  // What sign up throws for a taken email. If email verification is turned on, Better Auth can be
  // set to return a normal response instead, so the form doesn't reveal which emails have accounts
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: {
    field: 'email',
    message: 'An account with this email already exists.',
  },
  // From the allowlist in server/auth/auth.ts
  [EMAIL_NOT_ALLOWED]: {
    field: 'email',
    message: 'Playbill is invite-only, and this email is not on the list.',
  },
  // Only thrown by Better Auth's admin plugin (an admin creating a user), which isn't enabled.
  // Sign up never throws it
  USER_ALREADY_EXISTS: {
    field: 'email',
    message: 'An account with this email already exists.',
  },
};

/** Creates the account, signs the new user in, and redirects home */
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

  const { username, email, firstName, lastName, password } = result.data;

  try {
    // Signing up also creates a session, and nextCookies() sets its cookie
    await auth.api.signUpEmail({
      body: {
        username, // Better Auth automatically downcases this
        displayUsername: username, // Preserves the user-specified case, for display
        email,
        firstName,
        lastName,
        // Required by Better Auth. The user create hook in server/auth/auth.ts derives it too
        name: formatFullName(firstName, lastName),
        password,
      },
      headers: await headers(),
    });
  } catch (error) {
    const fieldError =
      error instanceof APIError && error.body?.code
        ? SIGNUP_FIELD_ERRORS[error.body.code]
        : undefined;
    if (fieldError) {
      return {
        message: null,
        fieldErrors: { [fieldError.field]: [fieldError.message] },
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

  refreshForAuthChange();
  // Outside the try: redirect() works by throwing
  redirect('/');
}

export async function signin(
  _prevState: FormActionState<SigninData>,
  formData: FormData,
): Promise<FormActionState<SigninData>> {
  const result = ZSigninData.safeParse(Object.fromEntries(formData));
  if (!result.success) {
    const { fieldErrors } = z.flattenError(result.error);
    return {
      message: null,
      fieldErrors,
      success: false,
    };
  }

  try {
    await auth.api.signInUsername({
      body: result.data,
      headers: await headers(),
    });
  } catch (error) {
    // Better Auth gives the same error for an unknown username and a wrong password, so
    // the form doesn't reveal which usernames exist
    const message =
      error instanceof APIError && error.statusCode === 401
        ? 'Invalid username or password.'
        : 'Could not sign in. Please try again.';
    return {
      message,
      fieldErrors: {},
      success: false,
    };
  }

  refreshForAuthChange();
  // Outside the try: redirect() works by throwing
  redirect('/');
}

/** Ends the session and re-renders the current page as signed out */
export async function signout(): Promise<void> {
  await auth.api.signOut({ headers: await headers() });
  refreshForAuthChange();
}
