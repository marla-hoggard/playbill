'use client';

import { startTransition, useActionState, useCallback, useState } from 'react';
import Link from 'next/link';
import { z } from 'zod';
import { signup } from '@/actions/auth';
import Input from '@/components/ui/Input/input';
import Button from '@/components/ui/Button/button';
import type { FormActionState } from '@/actions/types';
import { ZSignupData, type SignupData } from '@/types/auth';
import styles from '@/components/auth/auth-form.module.css';
import { useResetKeyOnHide } from '@/lib/use-reset-key-on-hide';

const EMPTY: SignupData = {
  username: '',
  email: '',
  firstName: '',
  lastName: '',
  password: '',
  confirmPassword: '',
};

const initialState: FormActionState<SignupData> = {
  message: null,
  fieldErrors: {},
  success: false,
};

export default function SignupPage() {
  // Clears typed values (including the password) and errors when the user leaves without
  // submitting, since Next.js keeps visited pages alive in the background
  const formKey = useResetKeyOnHide();
  return <SignupForm key={formKey} />;
}

function SignupForm() {
  const [values, setValues] = useState<SignupData>(EMPTY);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // Client-side validation errors, refreshed on every change after the first submit
  const [errors, setErrors] = useState<
    Partial<Record<keyof SignupData, string>>
  >({});
  // On success the action signs the user in and redirects home, so state only ever holds errors
  const [state, dispatch, isPending] = useActionState(signup, initialState);
  const [showServerErrors, setShowServerErrors] = useState(false);

  const allRequiredFilled = Object.values(values).every(
    (value) => value !== '',
  );

  const handleChange = useCallback(
    (name: keyof SignupData, value: string) => {
      setValues((prev) => ({ ...prev, [name]: value }));

      if (!submitAttempted) return;

      // Backend errors clear immediately on any change
      setShowServerErrors(false);

      // Re-validate the whole form with zod so errors clear/update on change
      const result = ZSignupData.safeParse({ ...values, [name]: value });
      if (result.success) {
        setErrors({});
      } else {
        const { fieldErrors } = z.flattenError(result.error);
        const next: Partial<Record<keyof SignupData, string>> = {};
        for (const [key, messages] of Object.entries(fieldErrors ?? {})) {
          if (messages?.[0]) {
            next[key as keyof SignupData] = messages[0];
          }
        }
        setErrors(next);
      }
    },
    [submitAttempted, values],
  );

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    setErrors({});
    setShowServerErrors(true);

    const formData = new FormData(event.currentTarget);
    // Dispatching through the action state (rather than awaiting the action directly) lets
    // the action's redirect navigate, which brings back a header showing the new user
    startTransition(() => dispatch(formData));
  };

  const fieldError = (name: keyof SignupData) =>
    errors[name] ??
    (showServerErrors ? state.fieldErrors[name]?.[0] : undefined);
  const serverMessage = showServerErrors ? state.message : null;

  return (
    <section className={styles.section}>
      <form
        id="signup-form"
        onSubmit={handleSubmit}
        className={styles.form}
        noValidate
      >
        <h1 className={styles.title}>Create an account</h1>
        <p className={styles.subtitle}>
          Join Playbill to track the performances you&rsquo;ve seen.
        </p>

        {serverMessage && <p className={styles.serverError}>{serverMessage}</p>}

        <Input
          id="username"
          name="username"
          label="Username"
          type="text"
          value={values.username}
          onChange={(value) => handleChange('username', value)}
          required
          autoComplete="username"
          minLength={3}
          maxLength={50}
          error={fieldError('username')}
        />

        <Input
          id="email"
          name="email"
          label="Email"
          type="email"
          value={values.email}
          onChange={(value) => handleChange('email', value)}
          required
          autoComplete="email"
          error={fieldError('email')}
        />

        <Input
          id="firstName"
          name="firstName"
          label="First name"
          type="text"
          value={values.firstName}
          onChange={(value) => handleChange('firstName', value)}
          required
          autoComplete="given-name"
          minLength={1}
          maxLength={100}
          error={fieldError('firstName')}
        />

        <Input
          id="lastName"
          name="lastName"
          label="Last name"
          type="text"
          value={values.lastName}
          onChange={(value) => handleChange('lastName', value)}
          required
          autoComplete="family-name"
          minLength={1}
          maxLength={100}
          error={fieldError('lastName')}
        />

        <Input
          id="password"
          name="password"
          label="Password"
          type="password"
          value={values.password}
          onChange={(value) => handleChange('password', value)}
          required
          autoComplete="new-password"
          minLength={8}
          maxLength={100}
          error={fieldError('password')}
        />

        <Input
          id="confirmPassword"
          name="confirmPassword"
          label="Confirm password"
          type="password"
          value={values.confirmPassword}
          onChange={(value) => handleChange('confirmPassword', value)}
          required
          autoComplete="new-password"
          error={fieldError('confirmPassword')}
        />

        <Button type="submit" disabled={isPending || !allRequiredFilled}>
          {isPending ? 'Creating account...' : 'Create account'}
        </Button>

        <p className={styles.footer}>
          Already have an account? <Link href="/signin">Sign in</Link>
        </p>
      </form>
    </section>
  );
}
