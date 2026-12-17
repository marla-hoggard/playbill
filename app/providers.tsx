'use client';

import { ToastProvider } from '@/components/ui/Toast/toast';
import { UserProvider } from '@/components/auth/user-provider';
import type { CurrentUser } from '@/types/auth';
import { type ReactNode } from 'react';

export function Providers({
  userPromise,
  children,
}: {
  userPromise: Promise<CurrentUser | null>;
  children: ReactNode;
}) {
  return (
    <UserProvider userPromise={userPromise}>
      <ToastProvider>{children}</ToastProvider>
    </UserProvider>
  );
}
