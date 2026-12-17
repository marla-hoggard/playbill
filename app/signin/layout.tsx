import type { Metadata } from 'next';

// The page is a Client Component, which can't export metadata
export const metadata: Metadata = { title: 'Sign in' };

export default function SigninLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
