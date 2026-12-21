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
import aiService, {
  AiUnavailableError,
  PRECISE_HEADSHOTS_MODEL,
} from '@/server/services/ai.service';
import { POST } from '@/app/api/ai/headshots/route';
import type { FindHeadshotsResult } from '@/types/ai';

// Outside a real request, Next can't supply request headers.
// Everything else is real: the route checks the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));

const testDb = getTestDb();

function headshotsRequest({
  image = new File([new Uint8Array([1, 2, 3])], 'page.jpg', { type: 'image/jpeg' }),
  performanceId,
  precise = false,
}: {
  image?: File | string;
  performanceId?: string;
  precise?: boolean;
}) {
  const body = new FormData();
  body.append('image', image);
  if (performanceId) body.append('performanceId', performanceId);
  if (precise) body.append('precise', 'true');
  return new Request('http://localhost:3000/api/ai/headshots', {
    method: 'POST',
    body,
  });
}

describe('POST /api/ai/headshots', () => {
  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
  });

  it('rejects a signed-out caller with 401', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());

    const response = await POST(headshotsRequest({ performanceId: 'any' }));

    expect(response.status).toBe(401);
  });

  it('rejects a request without a photo with 400', async () => {
    const response = await POST(
      headshotsRequest({ image: 'not a file', performanceId: 'any' }),
    );

    expect(response.status).toBe(400);
  });

  it('rejects a file that is not a supported image with 400', async () => {
    const image = new File(['%PDF'], 'page.pdf', { type: 'application/pdf' });

    const response = await POST(headshotsRequest({ image, performanceId: 'any' }));

    expect(response.status).toBe(400);
  });

  it('returns 404 for a performance that does not exist', async () => {
    const response = await POST(headshotsRequest({ performanceId: 'missing' }));

    expect(response.status).toBe(404);
  });

  it('sends the photo and the cast’s names to the AI, and returns what it found', async () => {
    const [performance] = await testDb
      .insert(performances)
      .values(createTestPerformance())
      .returning();
    const [person] = await testDb.insert(people).values(createTestPerson()).returning();
    await testDb
      .insert(castMembers)
      .values(
        createTestCastMember(performance.id, person.id, { nameAsBilled: 'McKinley Knuckle' }),
      );
    const result: FindHeadshotsResult = {
      headshots: [
        {
          name: 'McKinley Knuckle',
          corners: [
            { x: 0.1, y: 0.1 },
            { x: 0.3, y: 0.1 },
            { x: 0.3, y: 0.3 },
            { x: 0.1, y: 0.3 },
          ],
        },
      ],
      model: 'test-model',
    };
    const findHeadshots = vi
      .spyOn(aiService, 'findHeadshots')
      .mockResolvedValue(result);

    const response = await POST(headshotsRequest({ performanceId: performance.id }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(findHeadshots).toHaveBeenCalledWith(
      { data: new Uint8Array([1, 2, 3]), mimeType: 'image/jpeg' },
      { knownNames: ['McKinley Knuckle'], signal: expect.any(AbortSignal) },
    );
  });

  it('passes on the AI’s error message and status', async () => {
    const [performance] = await testDb
      .insert(performances)
      .values(createTestPerformance())
      .returning();
    vi.spyOn(aiService, 'findHeadshots').mockRejectedValue(new AiUnavailableError('overloaded'));

    const response = await POST(headshotsRequest({ performanceId: performance.id }));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      message: 'The AI is overloaded right now. Please try again in a few minutes.',
    });
  });

  it('uses the precise model only when asked to', async () => {
    const [performance] = await testDb
      .insert(performances)
      .values(createTestPerformance())
      .returning();
    const findHeadshots = vi
      .spyOn(aiService, 'findHeadshots')
      .mockResolvedValue({ headshots: [], model: PRECISE_HEADSHOTS_MODEL });

    await POST(headshotsRequest({ performanceId: performance.id, precise: true }));

    expect(findHeadshots).toHaveBeenCalledWith(expect.anything(), {
      knownNames: [],
      signal: expect.any(AbortSignal),
      model: PRECISE_HEADSHOTS_MODEL,
    });
  });
});
