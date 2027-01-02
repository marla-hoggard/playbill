import { inspect } from 'util';
import { describe, it, expect } from 'vitest';
import { eq } from 'drizzle-orm';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { getTestDb } from '@/tests/utils/db';
import { insertTestUser } from '@/tests/utils/fixtures';
import * as schema from '@/server/db/schema';
import { hideQueryValues } from './hide-query-values';

const testDb = getTestDb();
const SECRET = 'secret-session-token';

const createQueryError = () =>
  new DrizzleQueryError(
    'select "id" from "sessions" where "token" = $1',
    [SECRET, 'two\nlines'],
    new Error('Authentication timed out'),
  );

describe('hideQueryValues', () => {
  it('hides the values wherever the error holds them, keeping the query and cause', () => {
    const error = createQueryError();

    hideQueryValues(error);

    // What `console.error` prints
    const printed = inspect(error, { depth: null });
    expect(printed).not.toContain(SECRET);
    expect(printed).not.toContain('two');
    expect(printed).toContain('where "token" = $1');
    expect(printed).toContain('Authentication timed out');
    expect(printed).toContain('hide-query-values.test.ts');
  });

  it('describes each value, the same way however many times it’s logged', () => {
    const error = new DrizzleQueryError('select $1', [
      SECRET,
      '',
      null,
      5,
      true,
      new Date(),
      ['a'],
    ]);
    const described = [
      '[string, length 20]',
      '[string, length 0]',
      '[null]',
      '[number]',
      '[boolean]',
      '[date]',
      '[array, length 1]',
    ];

    hideQueryValues(error);
    hideQueryValues(error);

    expect(error.params).toEqual(described);
    expect(error.message).toBe(`Failed query: select $1\nparams: ${described.join(', ')}`);
    expect(error.stack).toContain(`params: ${described.join(', ')}`);
  });

  it('hides the values of an error that caused another', () => {
    const error = new Error('Failed to get session', { cause: createQueryError() });

    expect(inspect(hideQueryValues(error), { depth: null })).not.toContain(SECRET);
  });

  it('hides the row that Postgres quotes in a real error', async () => {
    const user = await insertTestUser(testDb);
    const error = await testDb
      .update(schema.users)
      .set({ email: 'NOT-LOWERCASE@example.com' })
      .where(eq(schema.users.id, user.id))
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(inspect(error, { depth: null })).toContain('Failing row contains');

    const printed = inspect(hideQueryValues(error), { depth: null });

    expect(printed).not.toContain('NOT-LOWERCASE');
    expect(printed).not.toContain('Failing row contains');
    expect(printed).toContain('violates check constraint');
  });

  it('hides the values in an error’s message on its own', () => {
    expect(hideQueryValues(createQueryError().message)).toBe(
      'Failed query: select "id" from "sessions" where "token" = $1\nparams: [hidden]',
    );
  });

  it.each([
    ['text', 'Just a message'],
    ['nothing', undefined],
    ['an object', { a: 1 }],
  ])('leaves %s as it is', (_, value) => {
    expect(hideQueryValues(value)).toEqual(value);
  });
});
