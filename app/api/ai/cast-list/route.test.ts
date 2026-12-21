import { describe, it, expect, vi, beforeEach } from 'vitest';
import { headers } from 'next/headers';
import { getTestDb } from '@/tests/utils/db';
import { signUpTestUser } from '@/tests/utils/auth';
import {
  createTestCastMember,
  createTestPerformance,
  createTestPerson,
} from '@/tests/utils/fixtures';
import { castMembers, people, performances } from '@/server/db/schema';
import aiService, { AiUnavailableError } from '@/server/services/ai.service';
import { POST } from '@/app/api/ai/cast-list/route';
import type { FindCastListResult } from '@/types/ai';

// Outside a real request, Next can't supply request headers.
// Everything else is real: the route checks the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));

const testDb = getTestDb();

function castListRequest(performanceId: string) {
  const body = new FormData();
  body.append('image', new File([new Uint8Array([1, 2, 3])], 'page.jpg', { type: 'image/jpeg' }));
  body.append('performanceId', performanceId);
  return new Request('http://localhost:3000/api/ai/cast-list', { method: 'POST', body });
}

async function insertPerformance() {
  const [performance] = await testDb
    .insert(performances)
    .values(createTestPerformance())
    .returning();
  return performance;
}

// How a photo is checked is shared with the headshots route, and tested there
describe('POST /api/ai/cast-list', () => {
  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
  });

  it('rejects a signed-out caller with 401', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    const findCastList = vi.spyOn(aiService, 'findCastList');

    const response = await POST(castListRequest('any'));

    expect(response.status).toBe(401);
    expect(findCastList).not.toHaveBeenCalled();
  });

  it('sends the photo and the saved cast’s names to the AI, and returns what it read', async () => {
    const performance = await insertPerformance();
    const [person] = await testDb.insert(people).values(createTestPerson()).returning();
    await testDb
      .insert(castMembers)
      .values(createTestCastMember(performance.id, person.id, { nameAsBilled: 'Chloë Cheers' }));
    const result: FindCastListResult = {
      roles: [{ role: 'Younger Allie', name: 'Chloë Cheers' }],
      skipped: ['Understudies'],
      model: 'test-model',
    };
    const findCastList = vi.spyOn(aiService, 'findCastList').mockResolvedValue(result);

    const response = await POST(castListRequest(performance.id));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(findCastList).toHaveBeenCalledWith(
      { data: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' },
      { knownNames: ['Chloë Cheers'], signal: expect.any(AbortSignal) },
    );
  });

  it('passes on the AI’s error message and status', async () => {
    const performance = await insertPerformance();
    vi.spyOn(aiService, 'findCastList').mockRejectedValue(new AiUnavailableError('overloaded'));

    const response = await POST(castListRequest(performance.id));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      message: 'The AI is overloaded right now. Please try again in a few minutes.',
    });
  });
});
