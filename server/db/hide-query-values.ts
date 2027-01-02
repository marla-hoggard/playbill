import { DrizzleQueryError } from 'drizzle-orm/errors';
import { DatabaseError } from 'pg';

const HIDDEN = '[hidden]';

/** Errors already done, since an error can be logged twice and its descriptions aren't values */
const done = new WeakSet<Error>();

/** What a value is without what it says, to spot a missing, empty or cut-off one: "[string, length 32]" */
function describeValue(value: unknown): string {
  if (value === null || value === undefined) return `[${value}]`;
  if (typeof value === 'string') return `[string, length ${value.length}]`;
  if (Array.isArray(value)) return `[array, length ${value.length}]`;
  if (value instanceof Date) return '[date]';
  return `[${typeof value}]`;
}

/** Drizzle ends a failed query's message with the values it was run with */
const replaceParams = (message: string, replacement: string) =>
  message.replace(/(Failed query: [\s\S]*?\nparams: )[\s\S]*/, `$1${replacement}`);

/**
 * Takes the values a failed query was run with out of an error, so it can be logged: the auth
 * tables' queries carry session tokens, emails and password hashes. Keeps the SQL, the cause, and
 * each value's type and length.
 *
 * Changes the error itself rather than a copy, because Better Auth logs an error and then throws
 * another one with it as the `cause`, which Next.js may log as well.
 *
 * Better Auth sometimes logs only an error's message. Its values can't be told apart in text, as they
 * may contain commas themselves, so they're hidden without their types.
 */
export function hideQueryValues<T>(value: T): T | string {
  if (typeof value === 'string') return replaceParams(value, HIDDEN);

  const seen = new Set<Error>();
  for (
    let error: unknown = value;
    error instanceof Error && !seen.has(error);
    error = error.cause
  ) {
    seen.add(error);
    if (error instanceof DrizzleQueryError && !done.has(error)) {
      done.add(error);
      const original = error.message;
      const params = error.params.map(describeValue);
      const message = replaceParams(original, params.join(', '));
      // The stack starts with a copy of the message. A function, as SQL's "$1" is special in a string.
      error.stack = error.stack?.replace(original, () => message);
      error.message = message;
      error.params = params;
    }
    // Can quote the whole row: "Failing row contains (…)", "Key (email)=(…) already exists."
    if (error instanceof DatabaseError && error.detail) error.detail = HIDDEN;
  }
  return value;
}
