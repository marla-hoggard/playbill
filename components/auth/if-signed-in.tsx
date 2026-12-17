'use client';

import { Suspense, type ReactNode } from 'react';
import { useCurrentUser } from '@/components/auth/user-provider';

/**
 * Renders its children only when someone is signed in. Use it for edit controls: signed-out
 * visitors see a read-only app. This only hides UI: every write must also call redirectIfNotAuthed()
 * on the server.
 * Reuses the user the root layout already loaded, so it adds no request on navigation.
 */
export default function IfSignedIn({ children }: { children: ReactNode }) {
  return (
    // Renders nothing while the session loads, so controls never flash for signed-out visitors
    <Suspense fallback={null}>
      <SignedInContent>{children}</SignedInContent>
    </Suspense>
  );
}

function SignedInContent({ children }: { children: ReactNode }) {
  const user = useCurrentUser();
  return user ? children : null;
}
