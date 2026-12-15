import type { Metadata } from 'next';

// The page is a Client Component, which can't export metadata
export const metadata: Metadata = { title: 'Create account' };

export default function SignupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
