'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { signin } from '@/actions/auth';
import Input from '@/components/ui/Input/input';
import Button from '@/components/ui/Button/button';
import type { FormActionState } from '@/actions/types';
import type { SigninData } from '@/types/auth';
import styles from '@/components/auth/auth-form.module.css';

const initialState: FormActionState<SigninData> = {
  message: null,
  fieldErrors: {},
  success: false,
};

export default function SigninPage() {
  const [values, setValues] = useState<SigninData>({
    username: '',
    password: '',
  });
  // On success the action redirects home, so state only ever holds errors
  const [state, formAction, isPending] = useActionState(signin, initialState);

  const handleChange = (name: keyof SigninData, value: string) => {
    setValues((prev) => ({ ...prev, [name]: value }));
  };

  return (
    <section className={styles.section}>
      <form action={formAction} className={styles.form} noValidate>
        <h1 className={styles.title}>Sign in</h1>

        {state.message && <p className={styles.serverError}>{state.message}</p>}

        <Input
          id="username"
          name="username"
          label="Username"
          value={values.username}
          onChange={(value) => handleChange('username', value)}
          required
          autoComplete="username"
          error={state.fieldErrors.username?.[0]}
        />

        <Input
          id="password"
          name="password"
          label="Password"
          type="password"
          value={values.password}
          onChange={(value) => handleChange('password', value)}
          required
          autoComplete="current-password"
          error={state.fieldErrors.password?.[0]}
        />

        <Button
          type="submit"
          loading={isPending}
          disabled={!values.username || !values.password}
        >
          Sign in
        </Button>

        <p className={styles.footer}>
          New to Playbill? <Link href="/signup">Create an account</Link>
        </p>
      </form>
    </section>
  );
}
