// Next's own helpers for its redirect errors, so tests don't depend on the error's format
import { getURLFromRedirectError } from 'next/dist/client/components/redirect';
import { isRedirectError } from 'next/dist/client/components/redirect-error';

/**
 * Where a call redirected to. Next's redirect() works by throwing, so this awaits the call
 * and reads the URL from the error. Returns null when the call didn't redirect.
 * Rethrows any other error.
 */
export async function getRedirectUrl(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    if (!isRedirectError(error)) throw error;
    return getURLFromRedirectError(error);
  }
}
