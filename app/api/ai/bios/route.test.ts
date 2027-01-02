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
import { POST } from '@/app/api/ai/bios/route';
import { type FindBiosResult, MAX_BIO_PHOTOS } from '@/types/ai';

// Outside a real request, Next can't supply request headers.
// Everything else is real: the route checks the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));

const testDb = getTestDb();

/** A request with a photo for each of `pages`, whose bytes are the page's number */
function biosRequest(performanceId: string, pages = [1]) {
  const body = new FormData();
  for (const page of pages) {
    body.append(
      'image',
      new File([new Uint8Array([page])], `page-${page}.jpg`, { type: 'image/jpeg' }),
    );
  }
  body.append('performanceId', performanceId);
  return new Request('http://localhost:3000/api/ai/bios', { method: 'POST', body });
}

async function insertPerformance() {
  const [performance] = await testDb
    .insert(performances)
    .values(createTestPerformance())
    .returning();
  return performance;
}

// How a single photo is checked is shared with the headshots route, and tested there
describe('POST /api/ai/bios', () => {
  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
  });

  it('rejects a signed-out caller with 401', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    const findBios = vi.spyOn(aiService, 'findBios');

    const response = await POST(biosRequest('any'));

    expect(response.status).toBe(401);
    expect(findBios).not.toHaveBeenCalled();
  });

  it('sends every photo in order and the saved cast’s names to the AI, and returns what it read', async () => {
    const performance = await insertPerformance();
    const [person] = await testDb.insert(people).values(createTestPerson()).returning();
    await testDb
      .insert(castMembers)
      .values(createTestCastMember(performance.id, person.id, { nameAsBilled: 'Chloë Cheers' }));
    const result: FindBiosResult = {
      bios: [{ name: 'Chloë Cheers', role: 'Younger Allie', bio: 'NYC native.' }],
      model: 'test-model',
      isBackupModel: false,
    };
    const findBios = vi.spyOn(aiService, 'findBios').mockResolvedValue(result);

    const response = await POST(biosRequest(performance.id, [1, 2]));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(result);
    expect(findBios).toHaveBeenCalledWith(
      [
        { data: new Uint8Array([1]), mimeType: 'image/jpeg' },
        { data: new Uint8Array([2]), mimeType: 'image/jpeg' },
      ],
      { knownNames: ['Chloë Cheers'], signal: expect.any(AbortSignal) },
    );
  });

  it('rejects too many photos with 400', async () => {
    const findBios = vi.spyOn(aiService, 'findBios');
    const pages = Array.from({ length: MAX_BIO_PHOTOS + 1 }, (_, i) => i);

    const response = await POST(biosRequest('any', pages));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ message: `Choose up to ${MAX_BIO_PHOTOS} photos` });
    expect(findBios).not.toHaveBeenCalled();
  });

  it('rejects a request where one of the photos isn’t an image', async () => {
    const body = new FormData();
    body.append('image', new File([new Uint8Array([1])], 'page.jpg', { type: 'image/jpeg' }));
    body.append('image', new File(['hi'], 'notes.txt', { type: 'text/plain' }));
    body.append('performanceId', 'any');

    const response = await POST(
      new Request('http://localhost:3000/api/ai/bios', { method: 'POST', body }),
    );

    expect(response.status).toBe(400);
  });

  it('passes on the AI’s error message and status', async () => {
    const performance = await insertPerformance();
    vi.spyOn(aiService, 'findBios').mockRejectedValue(new AiUnavailableError('overloaded'));

    const response = await POST(biosRequest(performance.id));

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      message: 'The AI is overloaded right now. Please try again in a few minutes.',
    });
  });
});
