import { describe, it, expect, beforeEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { getTestDb } from '@/tests/utils/db';
import { signUpTestUser } from '@/tests/utils/auth';
import { getRedirectUrl } from '@/tests/utils/redirect';
import * as schema from '@/server/db/schema';
import { createPerformanceService } from '@/server/services/performance.service';
import {
  createPerformance,
  deletePerformance,
  updatePerformance,
} from '@/actions/performances';

// Outside a real request, Next can't supply request headers or revalidate pages.
// Everything else is real: the actions check the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const testDb = getTestDb();
const PerformanceService = createPerformanceService(testDb);

const PERFORMANCE_FIELDS = {
  name: 'Hamlet',
  venue: 'Globe Theatre',
  city: 'Durham',
  state: 'NC',
  country: 'USA',
  level: 'Broadway',
  datePerformed: '2024-01-15',
  timePerformed: '19:30',
};

function toFormData(fields: Record<string, string>) {
  const formData = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    formData.append(name, value);
  }
  return formData;
}

const signOut = () => vi.mocked(headers).mockResolvedValue(new Headers());
const signIn = async () =>
  vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

async function addPerformance() {
  return PerformanceService.createPerformance({
    ...PERFORMANCE_FIELDS,
    level: 'Broadway',
    seenBy: [],
  });
}

async function findPerformance(id: string) {
  const [performance] = await testDb
    .select()
    .from(schema.performances)
    .where(eq(schema.performances.id, id));
  return performance;
}

describe('performance actions', () => {
  beforeEach(signOut);

  describe('createPerformance', () => {
    it('redirects to sign in without creating anything when signed out', async () => {
      const url = await getRedirectUrl(
        createPerformance(toFormData(PERFORMANCE_FIELDS)),
      );

      expect(url).toBe('/signin');
      expect(await testDb.select().from(schema.performances)).toEqual([]);
    });

    it('creates the performance when signed in', async () => {
      await signIn();

      const url = await getRedirectUrl(
        createPerformance(toFormData(PERFORMANCE_FIELDS)),
      );

      const performances = await testDb.select().from(schema.performances);
      expect(performances).toHaveLength(1);
      expect(performances[0].name).toBe('Hamlet');
      expect(url).toBe(`/performances/${performances[0].id}`);
    });
  });

  describe('updatePerformance', () => {
    it('redirects to sign in without changing anything when signed out', async () => {
      const { id } = await addPerformance();

      const url = await getRedirectUrl(
        updatePerformance(id, toFormData({ ...PERFORMANCE_FIELDS, name: 'Macbeth' })),
      );

      expect(url).toBe('/signin');
      expect((await findPerformance(id)).name).toBe('Hamlet');
    });

    it('updates the performance when signed in', async () => {
      const { id } = await addPerformance();
      await signIn();

      const url = await getRedirectUrl(
        updatePerformance(id, toFormData({ ...PERFORMANCE_FIELDS, name: 'Macbeth' })),
      );

      expect(url).toBe(`/performances/${id}`);
      expect((await findPerformance(id)).name).toBe('Macbeth');
    });
  });

  describe('deletePerformance', () => {
    const initialState = { message: null, fieldErrors: {}, success: false };

    it('redirects to sign in without deleting anything when signed out', async () => {
      const { id } = await addPerformance();

      const url = await getRedirectUrl(
        deletePerformance(initialState, toFormData({ id })),
      );

      expect(url).toBe('/signin');
      expect(await findPerformance(id)).toBeDefined();
    });

    it('deletes the performance when signed in', async () => {
      const { id } = await addPerformance();
      await signIn();

      const url = await getRedirectUrl(
        deletePerformance(initialState, toFormData({ id })),
      );

      expect(url).toBe('/performances');
      expect(await findPerformance(id)).toBeUndefined();
    });
  });
});
