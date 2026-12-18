import { describe, it, expect, vi } from 'vitest';
import { headers } from 'next/headers';
import { getTestDb } from '@/tests/utils/db';
import { signUpTestUser } from '@/tests/utils/auth';
import { POST } from '@/app/api/images/route';

// Outside a real request, Next can't supply request headers.
// Everything else is real: the route checks the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));

const testDb = getTestDb();

function uploadRequest(body: unknown) {
  return new Request('http://localhost:3000/api/images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('POST /api/images', () => {
  it('rejects a signed-out caller with 401', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());

    const response = await POST(uploadRequest({}));

    expect(response.status).toBe(401);
  });

  it('lets a signed-in caller through to validation', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    // An empty body is invalid, so a 400 shows the request got past the sign-in check
    // without needing Cloudinary credentials to sign a real upload
    const response = await POST(uploadRequest({}));

    expect(response.status).toBe(400);
  });

  it('returns 404 when replacing the headshot of an unknown member', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    const response = await POST(
      uploadRequest({
        kind: 'headshot',
        hash: 'a'.repeat(64),
        labels: {},
        replaceHeadshotOf: 'missing',
      }),
    );

    expect(response.status).toBe(404);
  });
});
