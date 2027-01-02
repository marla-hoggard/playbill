import { describe, it, expect, beforeEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { headers } from 'next/headers';
import { getTestDb } from '@/tests/utils/db';
import { signUpTestUser } from '@/tests/utils/auth';
import { getRedirectUrl } from '@/tests/utils/redirect';
import * as schema from '@/server/db/schema';
import { createPerformanceService } from '@/server/services/performance.service';
import { createCastService } from '@/server/services/cast.service';
import {
  findPossibleMatches,
  importBios,
  importHeadshots,
  readPastedBios,
  saveCast,
  savePersonMatch,
} from '@/actions/cast';
import { createStraightShape } from '@/lib/crop-image';
import type { SaveCastPayload } from '@/types/cast';

// Outside a real request, Next can't supply request headers or revalidate pages.
// Everything else is real: the action checks the session with the real Better Auth.
vi.mock('next/headers', () => ({ headers: vi.fn() }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

const testDb = getTestDb();
const PerformanceService = createPerformanceService(testDb);

let performanceId: string;
let payload: SaveCastPayload;

async function findCastMembers() {
  return testDb
    .select()
    .from(schema.castMembers)
    .where(eq(schema.castMembers.performanceId, performanceId));
}

describe('saveCast', () => {
  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    ({ id: performanceId } = await PerformanceService.createPerformance({
      name: 'Hamlet',
      city: 'Durham',
      state: 'NC',
      country: 'USA',
      datePerformed: '2024-01-15',
      seenBy: [],
    }));
    payload = {
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe' }],
      roles: [
        {
          nameAsBilled: 'Jane Doe',
          role: 'Hamlet',
          isUnderstudy: false,
          performed: true,
        },
      ],
    };
  });

  it('redirects to sign in without saving anything when signed out', async () => {
    const url = await getRedirectUrl(saveCast(payload));

    expect(url).toBe('/signin');
    expect(await findCastMembers()).toEqual([]);
  });

  it('saves the cast when signed in', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    const result = await saveCast(payload);

    expect(result).toEqual({ saved: true });
    const members = await findCastMembers();
    expect(members.map((m) => m.nameAsBilled)).toEqual(['Jane Doe']);
  });
});

describe('importHeadshots', () => {
  const source = {
    version: 1 as const,
    pageUrl: 'https://example.com/page.jpg',
    shape: createStraightShape([
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.4 },
      { x: 0.1, y: 0.4 },
    ]),
  };

  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    ({ id: performanceId } = await PerformanceService.createPerformance({
      name: 'Hamlet',
      city: 'Durham',
      state: 'NC',
      country: 'USA',
      datePerformed: '2024-01-15',
      seenBy: [],
    }));
  });

  const headshot = (nameAsBilled: string) => ({
    nameAsBilled,
    isConfirmedNew: true,
    headshotUrl: `https://example.com/${nameAsBilled}.jpg`,
    headshotSource: source,
  });

  it('redirects to sign in without saving anything when signed out', async () => {
    const url = await getRedirectUrl(
      importHeadshots({ performanceId, members: [headshot('Jane Doe')] }),
    );

    expect(url).toBe('/signin');
    expect(await findCastMembers()).toEqual([]);
  });

  it('saves each headshot with where it was cropped from when signed in', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    const result = await importHeadshots({
      performanceId,
      members: [headshot('Jane Doe'), headshot('Sam Smith')],
    });

    expect(result).toEqual({ saved: true });
    const members = await findCastMembers();
    expect(members.map((m) => [m.nameAsBilled, m.headshotSource])).toEqual([
      ['Jane Doe', source],
      ['Sam Smith', source],
    ]);
  });

  it('explains what is wrong instead of saving an invalid import', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    const result = await importHeadshots({
      performanceId,
      members: [{ ...headshot('Jane Doe'), headshotUrl: undefined }],
    });

    expect(result).toEqual({
      saved: false,
      message: 'Some headshots are missing a name or image',
    });
    expect(await findCastMembers()).toEqual([]);
  });
});

describe('importBios', () => {
  let janeId: string;

  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
    ({ id: performanceId } = await PerformanceService.createPerformance({
      name: 'Hamlet',
      city: 'Durham',
      state: 'NC',
      country: 'USA',
      datePerformed: '2024-01-15',
      seenBy: [],
    }));
    await importHeadshots({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe', isConfirmedNew: true, headshotUrl: 'jane.jpg' }],
    });
    [{ id: janeId }] = await findCastMembers();
  });

  it('redirects to sign in without saving anything when signed out', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());

    const url = await getRedirectUrl(
      importBios({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe', castMemberId: janeId, bio: 'Jane bio' }],
      }),
    );

    expect(url).toBe('/signin');
    expect((await findCastMembers()).map(({ bio }) => bio)).toEqual([null]);
  });

  it('saves bios to the chosen members, adding the confirmed new ones, and keeps their headshots', async () => {
    const result = await importBios({
      performanceId,
      members: [
        // Matched by hand, under a name read differently
        { nameAsBilled: 'Jane Dough', castMemberId: janeId, bio: 'Jane is thrilled.' },
        { nameAsBilled: 'Sam Smith', isConfirmedNew: true, bio: 'Broadway: *Wicked*.' },
      ],
    });

    expect(result).toEqual({ saved: true });
    const members = await findCastMembers();
    expect(
      members.map(({ nameAsBilled, headshotUrl, bio }) => [nameAsBilled, headshotUrl, bio]),
    ).toEqual([
      ['Jane Doe', 'jane.jpg', 'Jane is thrilled.'],
      ['Sam Smith', null, 'Broadway: *Wicked*.'],
    ]);
  });

  it('saves nothing when someone isn’t in the cast and wasn’t confirmed as new', async () => {
    const result = await importBios({
      performanceId,
      members: [
        { nameAsBilled: 'Jane Doe', castMemberId: janeId, bio: 'Jane bio' },
        { nameAsBilled: 'The Director', bio: 'Director bio' },
      ],
    });

    expect(result).toEqual({ saved: false, message: 'Not in the cast yet: The Director' });
    expect((await findCastMembers()).map(({ bio }) => bio)).toEqual([null]);
  });

  it('removes a bio that is saved empty', async () => {
    await importBios({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe', castMemberId: janeId, bio: 'Jane bio' }],
    });

    const result = await importBios({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe', castMemberId: janeId, bio: null }],
    });

    expect(result).toEqual({ saved: true });
    expect((await findCastMembers()).map(({ bio }) => bio)).toEqual([null]);
  });

  it('explains what is wrong instead of saving an import without a name', async () => {
    const result = await importBios({
      performanceId,
      members: [{ nameAsBilled: ' ', bio: 'Bio' }],
    });

    expect(result).toEqual({ saved: false, message: 'Some bios are missing a name' });
  });
});

describe('readPastedBios', () => {
  const pasted = JSON.stringify({
    bios: [
      {
        name: 'Claire Kwon',
        firstName: 'Claire',
        role: 'Claire',
        bio: 'CLAIRE KWON (Claire) is in *Maybe Happy Ending*.',
      },
      {
        name: 'Steven Huynh',
        firstName: 'Steven',
        role: 'Oliver',
        bio: 'STEVEN HUYNH (Oliver). Broadway: *Wicked*.',
      },
    ],
  });
  const bios = [
    { name: 'Claire Kwon', role: 'Claire', bio: 'Claire is in *Maybe Happy Ending*.' },
    { name: 'Steven Huynh', role: 'Oliver', bio: 'Broadway: *Wicked*.' },
  ];

  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
  });

  it('redirects a signed-out caller to sign in', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());

    expect(await getRedirectUrl(readPastedBios(pasted))).toBe('/signin');
  });

  it.each([
    ['plain JSON', pasted],
    ['JSON in a code fence', `\`\`\`json\n${pasted}\n\`\`\`\n`],
  ])('reads %s, tidying each bio as it does the AI’s', async (_, text) => {
    expect(await readPastedBios(text)).toEqual({ read: true, bios });
  });

  it.each([
    ['nothing', '  ', 'Paste the bios first'],
    ['no bios', '{"bios": []}', 'There are no bios in this text'],
    ['text that was cut off', pasted.slice(0, -5), 'invalid JSON'],
    ['another shape', '{"people": []}', 'wrong shape'],
  ])('says what’s wrong with %s', async (_, text, message) => {
    expect(await readPastedBios(text)).toEqual({
      read: false,
      message: expect.stringContaining(message),
    });
  });
});

describe('findPossibleMatches', () => {
  let otherId: string;

  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    const show = { city: 'Durham', state: 'NC', country: 'USA', seenBy: [] };
    ({ id: performanceId } = await PerformanceService.createPerformance({
      ...show,
      name: 'Hamlet',
      datePerformed: '2024-01-15',
    }));
    ({ id: otherId } = await PerformanceService.createPerformance({
      ...show,
      name: 'Macbeth',
      datePerformed: '2023-05-01',
    }));
    await createCastService(testDb).saveCast({
      performanceId: otherId,
      members: [{ nameAsBilled: 'Jane Doe' }],
      roles: [],
    });
  });

  const query = () => findPossibleMatches({ performanceId, names: [{ name: 'Jane Doe' }] });

  it('redirects to sign in when signed out', async () => {
    expect(await getRedirectUrl(query())).toBe('/signin');
  });

  it('returns the people who may match when signed in', async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));

    const [{ matches }] = await query();

    expect(matches.map(({ appearances }) => appearances[0].id)).toEqual([otherId]);
  });
});

describe('savePersonMatch', () => {
  let otherId: string;
  let janeId: string;
  let janePersonId: string;
  let otherPersonId: string;
  let otherMemberId: string;

  beforeEach(async () => {
    vi.mocked(headers).mockResolvedValue(await signUpTestUser(testDb));
    const show = { city: 'Durham', state: 'NC', country: 'USA', seenBy: [] };
    ({ id: performanceId } = await PerformanceService.createPerformance({
      ...show,
      name: 'Hamlet',
      datePerformed: '2024-01-15',
    }));
    ({ id: otherId } = await PerformanceService.createPerformance({
      ...show,
      name: 'Macbeth',
      datePerformed: '2023-05-01',
    }));
    const CastService = createCastService(testDb);
    await CastService.saveCast({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe' }],
      roles: [],
    });
    await CastService.saveCast({
      performanceId: otherId,
      members: [{ nameAsBilled: 'Jane Q. Doe' }],
      roles: [],
    });
    [{ id: janeId, personId: janePersonId }] = await findCastMembers();
    [{ id: otherMemberId, personId: otherPersonId }] = await testDb
      .select()
      .from(schema.castMembers)
      .where(eq(schema.castMembers.performanceId, otherId));
  });

  const jane = { nameAsBilled: 'Jane Doe', castMemberId: '' };

  it('redirects to sign in without saving anything when signed out', async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());

    const url = await getRedirectUrl(
      savePersonMatch({
        performanceId,
        members: [{ ...jane, castMemberId: janeId, personId: otherPersonId }],
      }),
    );

    expect(url).toBe('/signin');
    expect((await findCastMembers())[0].personId).toBe(janePersonId);
  });

  it('merges a saved member’s person into the one they were matched to', async () => {
    const result = await savePersonMatch({
      performanceId,
      members: [{ ...jane, castMemberId: janeId, personId: otherPersonId }],
    });

    expect(result).toEqual({ saved: true });
    expect((await findCastMembers())[0].personId).toBe(otherPersonId);
    const people = await testDb.select().from(schema.people);
    expect(people.map(({ id }) => id)).toEqual([otherPersonId]);
  });

  it('records the people a saved member isn’t, without changing their person', async () => {
    const result = await savePersonMatch({
      performanceId,
      members: [{ ...jane, castMemberId: janeId, rejectedPersonIds: [otherPersonId] }],
    });

    expect(result).toEqual({ saved: true });
    expect((await findCastMembers())[0].personId).toBe(janePersonId);
    expect(await testDb.select().from(schema.personDistinctions)).toHaveLength(1);
    const [{ matches }] = await findPossibleMatches({
      performanceId,
      names: [{ name: 'Jane Doe', personId: janePersonId }],
    });
    expect(matches).toEqual([]);
  });

  it('explains why two people in the same show can’t be merged', async () => {
    await createCastService(testDb).saveCast({
      performanceId: otherId,
      members: [
        { id: otherMemberId, nameAsBilled: 'Jane Q. Doe' },
        { nameAsBilled: 'Jane Doe', personId: janePersonId },
      ],
      roles: [],
    });

    const result = await savePersonMatch({
      performanceId,
      members: [{ ...jane, castMemberId: janeId, personId: otherPersonId }],
    });

    expect(result).toEqual({
      saved: false,
      message: expect.stringContaining('they’re both in the cast of Macbeth'),
    });
    expect((await findCastMembers())[0].personId).toBe(janePersonId);
  });
});
