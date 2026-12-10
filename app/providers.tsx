'use client';

import { ToastProvider } from '@/components/ui/Toast/toast';
import { type ReactNode } from 'react';

export function Providers({ children }: { children: ReactNode }) {
  return <ToastProvider>{children}</ToastProvider>;
}
