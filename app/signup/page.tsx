'use client';

import { useCallback, useState } from 'react';
import { z } from 'zod';
import { signup } from '@/actions/auth';
import { useToast } from '@/components/ui/Toast/toast';
import Input from '@/components/ui/Input/input';
import Button from '@/components/ui/Button/button';
import type { FormActionState } from '@/actions/types';
import { ZSignupData, type SignupData } from '@/types/auth';
import styles from './signup.module.css';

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
  const { toast } = useToast();
  const [values, setValues] = useState<SignupData>(EMPTY);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [errors, setErrors] = useState<
    Partial<Record<keyof SignupData, string>>
  >({});
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  const allRequiredFilled = Object.values(values).every(
    (value) => value !== '',
  );

  const handleChange = useCallback(
    (name: keyof SignupData, value: string) => {
      setValues((prev) => ({ ...prev, [name]: value }));

      if (!submitAttempted) return;

      // Backend errors clear immediately on any change
      setServerMessage(null);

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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitAttempted(true);
    setErrors({});
    setServerMessage(null);
    setIsPending(true);

    const formData = new FormData(event.currentTarget as HTMLFormElement);
    const result: FormActionState<SignupData> = await signup(
      initialState,
      formData,
    );

    setIsPending(false);

    if (result.success) {
      setValues(EMPTY);
      setErrors({});
      setServerMessage(null);
      toast({
        title: 'Account created',
        description: 'Welcome to Playbill!',
        type: 'success',
      });
      return;
    }

    const next: Partial<Record<keyof SignupData, string>> = {};
    for (const [key, messages] of Object.entries(result.fieldErrors ?? {})) {
      if (messages?.[0]) {
        next[key as keyof SignupData] = messages[0];
      }
    }
    setErrors(next);
    setServerMessage(result.message ?? null);
  };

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
          error={errors.username}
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
          error={errors.email}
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
          error={errors.firstName}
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
          error={errors.lastName}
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
          error={errors.password}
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
          error={errors.confirmPassword}
        />

        <Button type="submit" disabled={isPending || !allRequiredFilled}>
          {isPending ? 'Creating account...' : 'Create account'}
        </Button>
      </form>
    </section>
  );
}
