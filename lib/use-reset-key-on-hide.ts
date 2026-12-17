'use client';

import { useLayoutEffect, useState } from 'react';

/**
 * A React key that changes whenever the component is hidden, so whatever it keys starts fresh
 * the next time it's shown.
 *
 * With Cache Components, Next.js keeps recently visited pages mounted but hidden (React's
 * <Activity>) rather than unmounting them, so their state survives navigating away and back.
 * Use this for state that must not survive, ex: passwords typed into a form that wasn't sent.
 * Activity runs layout effect cleanups on hide, which is when the key changes.
 */
export function useResetKeyOnHide(): number {
  const [key, setKey] = useState(0);
  useLayoutEffect(() => () => setKey((current) => current + 1), []);
  return key;
}
