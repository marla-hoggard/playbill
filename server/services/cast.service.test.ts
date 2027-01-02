import { describe, it, expect, beforeEach } from 'vitest';
import { getTestDb } from '@/tests/utils/db';
import { createPerformanceService } from '@/server/services/performance.service';
import { createCastService } from '@/server/services/cast.service';
import * as schema from '@/server/db/schema';
import { sql } from 'drizzle-orm';
import assert from 'assert';
import { ZodError } from 'zod';
import { DuplicateResourceError, NotFoundError } from '../errors';
import { CompletePerformance } from '@/types/performance';
import {
  type ImportCastMembersPayload,
  type ImportCastRolesPayload,
  ZSaveCastPayload,
} from '@/types/cast';
import {
  createTestCastCredit,
  createTestCastMember,
  createTestPerformance,
  createTestPerson,
} from '@/tests/utils/fixtures';
import { createStraightShape } from '@/lib/crop-image';
import type { HeadshotSource } from '@/types/image';

const testDb = getTestDb();
const PerformanceService = createPerformanceService(testDb);
const CastService = createCastService(testDb);

const toRole = (nameAsBilled: string, role = 'Role') => ({
  nameAsBilled,
  role,
  isUnderstudy: false,
  performed: null,
});

/** A cast where everyone has one role */
const toCast = (...names: string[]) => ({
  members: names.map((nameAsBilled) => ({ nameAsBilled })),
  roles: names.map((name) => toRole(name)),
});

/** The payload that saves a performance's cast exactly as it is */
const toPayload = ({ id, castMembers, castList }: CompletePerformance) => ({
  performanceId: id,
  members: castMembers,
  roles: castList,
});

const addShow = (name = 'Hamlet') =>
  PerformanceService.createPerformance({
    name,
    city: 'New York',
    state: 'NY',
    country: 'USA',
    datePerformed: '2024-01-15',
    seenBy: [],
  });

async function getPersonIds() {
  const people = await testDb
    .select({ id: schema.people.id })
    .from(schema.people);
  return people.map((p) => p.id).sort();
}

const getNames = (rows: { nameAsBilled: string }[]) =>
  rows.map((row) => row.nameAsBilled);

describe('Cast Service - saveCast', () => {
  let performanceId: string;

  beforeEach(async () => {
    performanceId = (await addShow()).id;
  });

  describe('new cast', () => {
    it('should save members and roles, and return the complete performance', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [
          { nameAsBilled: 'Jane Doe', headshotUrl: 'jane.jpg', bio: 'Jane bio' },
          { nameAsBilled: 'Sam Smith' },
        ],
        roles: [
          {
            nameAsBilled: 'Sam Smith',
            role: 'Ghost',
            isUnderstudy: true,
            performed: false,
          },
          toRole('Jane Doe', 'Hamlet'),
          toRole('Sam Smith', 'Gravedigger'),
        ],
      });

      const [jane, sam] = result.castMembers;
      expect(jane).toMatchObject({
        nameAsBilled: 'Jane Doe',
        headshotUrl: 'jane.jpg',
        bio: 'Jane bio',
      });
      expect(sam).toMatchObject({
        nameAsBilled: 'Sam Smith',
        headshotUrl: null,
        bio: null,
      });
      expect(
        result.castList.map((c) => [c.castMemberId, c.role, c.isUnderstudy]),
      ).toEqual([
        [sam.id, 'Ghost', true],
        [jane.id, 'Hamlet', false],
        [sam.id, 'Gravedigger', false],
      ]);
      expect(await PerformanceService.getPerformanceById(performanceId)).toEqual(
        result,
      );
    });

    it('should create one person per member, named as they were billed', async () => {
      await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe' }],
        roles: [toRole('Jane Doe', 'A'), toRole('Jane Doe', 'B')],
      });

      const people = await testDb.select().from(schema.people);
      expect(people.map((p) => p.canonicalName)).toEqual(['Jane Doe']);
    });

    it('should save members without roles', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe' }],
        roles: [],
      });

      expect(getNames(result.castMembers)).toEqual(['Jane Doe']);
      expect(result.castList).toEqual([]);
      expect(await getPersonIds()).toEqual([result.castMembers[0].personId]);
    });

    it('should match roles to members ignoring case and extra spaces', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe' }],
        roles: [toRole(' jane  DOE ')],
      });

      expect(getNames(result.castList)).toEqual(['Jane Doe']);
    });

    it('should accept an empty cast', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [],
        roles: [],
      });
      expect(result.castMembers).toEqual([]);
      expect(result.castList).toEqual([]);
    });
  });

  describe('editing an existing cast', () => {
    let initial: CompletePerformance;

    beforeEach(async () => {
      initial = await CastService.saveCast({
        performanceId,
        members: [
          { nameAsBilled: 'Actor A', headshotUrl: 'a.jpg', bio: 'Bio A' },
          { nameAsBilled: 'Actor B', headshotUrl: 'b.jpg', bio: 'Bio B' },
        ],
        roles: [
          toRole('Actor A', 'Role 1'),
          toRole('Actor B', 'Role 2'),
          toRole('Actor A', 'Role 3'),
        ],
      });
    });

    it('should keep ids and people when updating', async () => {
      const [memberA, memberB] = initial.castMembers;
      const result = await CastService.saveCast({
        performanceId,
        members: [{ id: memberA.id, nameAsBilled: 'Renamed' }, memberB],
        roles: [
          { ...toRole('Renamed', 'New role'), id: initial.castList[0].id },
          ...initial.castList.slice(1, 2),
        ],
      });

      expect(result.castMembers[0]).toEqual({
        ...memberA,
        nameAsBilled: 'Renamed',
      });
      expect(result.castList.map((c) => [c.id, c.role])).toEqual([
        [initial.castList[0].id, 'New role'],
        [initial.castList[1].id, 'Role 2'],
      ]);
      expect(await getPersonIds()).toEqual(
        [memberA.personId, memberB.personId].sort(),
      );
    });

    it('should keep an omitted headshot and bio, and remove null ones', async () => {
      const [memberA, memberB] = initial.castMembers;
      const result = await CastService.saveCast({
        performanceId,
        members: [
          { id: memberA.id, nameAsBilled: 'Actor A', bio: null },
          { id: memberB.id, nameAsBilled: 'Actor B', headshotUrl: null },
        ],
        roles: [],
      });

      expect(
        result.castMembers.map(({ headshotUrl, bio }) => [headshotUrl, bio]),
      ).toEqual([
        ['a.jpg', null],
        [null, 'Bio B'],
      ]);
    });

    it('should reorder members and roles', async () => {
      const payload = toPayload(initial);
      const result = await CastService.saveCast({
        performanceId,
        members: payload.members.toReversed(),
        roles: payload.roles.toReversed(),
      });

      expect(result.castMembers).toEqual(initial.castMembers.toReversed());
      expect(result.castList).toEqual(initial.castList.toReversed());
    });

    it('should let two members swap names', async () => {
      const [memberA, memberB] = initial.castMembers;
      const result = await CastService.saveCast({
        performanceId,
        members: [
          { id: memberA.id, nameAsBilled: 'Actor B' },
          { id: memberB.id, nameAsBilled: 'Actor A' },
        ],
        roles: [],
      });

      expect(result.castMembers).toEqual([
        { ...memberA, nameAsBilled: 'Actor B' },
        { ...memberB, nameAsBilled: 'Actor A' },
      ]);
    });

    it('should remove a member with their roles and person', async () => {
      const [memberA] = initial.castMembers;
      const result = await CastService.saveCast({
        performanceId,
        members: [memberA],
        roles: [initial.castList[0], initial.castList[2]],
      });

      expect(result.castMembers).toEqual([memberA]);
      expect(result.castList.map((c) => c.role)).toEqual(['Role 1', 'Role 3']);
      expect(await getPersonIds()).toEqual([memberA.personId]);
    });

    it('should move a role from a member removed in the same save', async () => {
      const [memberA] = initial.castMembers;
      const result = await CastService.saveCast({
        performanceId,
        members: [memberA],
        roles: [{ ...initial.castList[1], nameAsBilled: 'Actor A' }],
      });

      expect(result.castList).toHaveLength(1);
      expect(result.castList[0]).toMatchObject({
        id: initial.castList[1].id,
        castMemberId: memberA.id,
        role: 'Role 2',
      });
    });

    it('should let a new member take the name of a removed one', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Actor A' }],
        roles: [],
      });

      expect(getNames(result.castMembers)).toEqual(['Actor A']);
      expect(result.castMembers[0].id).not.toBe(initial.castMembers[0].id);
    });

    it('should remove everything when given an empty cast', async () => {
      const result = await CastService.saveCast({
        performanceId,
        members: [],
        roles: [],
      });

      expect(result.castMembers).toEqual([]);
      expect(result.castList).toEqual([]);
      expect(await testDb.select().from(schema.castCredits)).toEqual([]);
      expect(await getPersonIds()).toEqual([]);
    });

    it('should only write rows that changed', async () => {
      // Postgres sets a row's xmin whenever it's written
      const getVersions = async () => {
        const members = await testDb
          .select({ id: schema.castMembers.id, xmin: sql<string>`xmin` })
          .from(schema.castMembers);
        const credits = await testDb
          .select({ id: schema.castCredits.id, xmin: sql<string>`xmin` })
          .from(schema.castCredits);
        return {
          members: new Map(members.map((m) => [m.id, m.xmin])),
          credits: new Map(credits.map((c) => [c.id, c.xmin])),
        };
      };
      const before = await getVersions();
      const { members, roles } = toPayload(initial);

      await CastService.saveCast({
        performanceId,
        members: [members[0], { ...members[1], bio: 'New bio' }],
        roles: [roles[0], { ...roles[1], performed: true }, roles[2]],
      });

      const after = await getVersions();
      const isSame = (type: 'members' | 'credits', id: string) =>
        before[type].get(id) === after[type].get(id);
      expect(members.map((m) => isSame('members', m.id))).toEqual([true, false]);
      expect(roles.map((r) => isSame('credits', r.id))).toEqual([
        true,
        false,
        true,
      ]);
    });

    it('should change nothing when a write fails', async () => {
      const [memberA, memberB] = initial.castMembers;
      // The duplicate person is only caught by the database, partway through the save
      await expect(
        CastService.saveCast({
          performanceId,
          members: [
            { ...memberA, nameAsBilled: 'Renamed' },
            memberB,
            { nameAsBilled: 'New member', personId: memberA.personId },
          ],
          roles: [],
        }),
      ).rejects.toBeInstanceOf(DuplicateResourceError);

      expect(await PerformanceService.getPerformanceById(performanceId)).toEqual(
        initial,
      );
    });
  });

  describe('people in several performances', () => {
    it('should link a new member to an existing person without renaming them', async () => {
      const first = await CastService.saveCast({
        performanceId,
        ...toCast('Jane Doe'),
      });
      const { personId } = first.castMembers[0];
      const other = await addShow('Macbeth');

      const second = await CastService.saveCast({
        performanceId: other.id,
        members: [{ nameAsBilled: 'Jane D. Smith', personId }],
        roles: [],
      });

      expect(second.castMembers[0].personId).toBe(personId);
      const people = await testDb.select().from(schema.people);
      expect(people.map((p) => p.canonicalName)).toEqual(['Jane Doe']);
    });

    it('should not link people just because their names match', async () => {
      const other = await addShow('Macbeth');
      await CastService.saveCast({ performanceId, ...toCast('Jane Doe') });
      await CastService.saveCast({
        performanceId: other.id,
        ...toCast('Jane Doe'),
      });

      expect(await getPersonIds()).toHaveLength(2);
    });

    it('should keep a person until they are removed from their last performance', async () => {
      const first = await CastService.saveCast({
        performanceId,
        ...toCast('Jane Doe'),
      });
      const { personId } = first.castMembers[0];
      const other = await addShow('Macbeth');
      await CastService.saveCast({
        performanceId: other.id,
        members: [{ nameAsBilled: 'Jane Doe', personId }],
        roles: [],
      });

      const empty = { members: [], roles: [] };
      await CastService.saveCast({ performanceId, ...empty });
      expect(await getPersonIds()).toEqual([personId]);

      await CastService.saveCast({ performanceId: other.id, ...empty });
      expect(await getPersonIds()).toEqual([]);
    });

    it('should not affect the cast of another performance', async () => {
      const other = await addShow('Macbeth');
      const otherCast = await CastService.saveCast({
        performanceId: other.id,
        ...toCast('Actor A', 'Actor B'),
      });
      await CastService.saveCast({
        performanceId,
        ...toCast('Actor A', 'Actor B'),
      });
      await CastService.saveCast({ performanceId, members: [], roles: [] });

      expect(await PerformanceService.getPerformanceById(other.id)).toEqual(
        otherCast,
      );
    });
  });

  describe('errors', () => {
    it('should throw NotFoundError for a non-existent performance', async () => {
      await expect(
        CastService.saveCast({ performanceId: 'missing', ...toCast('A') }),
      ).rejects.toMatchObject({
        name: 'NotFoundError',
        message: 'Performance not found',
        data: { id: 'missing' },
      });
    });

    it('should throw NotFoundError for a non-existent person', async () => {
      await expect(
        CastService.saveCast({
          performanceId,
          members: [{ nameAsBilled: 'A', personId: 'missing' }],
          roles: [],
        }),
      ).rejects.toMatchObject({
        name: 'NotFoundError',
        data: { ids: ['missing'] },
      });
    });

    it('should throw NotFoundError for ids from another performance', async () => {
      const other = await addShow('Macbeth');
      const { castMembers, castList } = await CastService.saveCast({
        performanceId: other.id,
        ...toCast('A'),
      });

      await expect(
        CastService.saveCast({ performanceId, members: castMembers, roles: [] }),
      ).rejects.toMatchObject({ message: expect.stringMatching(/member/) });
      await expect(
        CastService.saveCast({
          performanceId,
          members: [{ nameAsBilled: 'A' }],
          roles: castList,
        }),
      ).rejects.toMatchObject({ message: expect.stringMatching(/credit/) });
    });

    it('should point to the fields that are invalid', () => {
      const result = ZSaveCastPayload.safeParse({
        performanceId,
        members: [
          { nameAsBilled: 'Jane Doe' },
          { nameAsBilled: ' ' },
          { nameAsBilled: 'jane  doe' },
        ],
        roles: [toRole('Jane Doe', ' '), toRole('Nobody'), toRole('')],
      });

      assert(result.error);
      expect(
        result.error.issues.map((issue) => issue.path.join('.')).sort(),
      ).toEqual([
        'members.1.nameAsBilled',
        'members.2.nameAsBilled',
        'roles.0.role',
        'roles.1.nameAsBilled',
        'roles.2.nameAsBilled',
      ]);
    });

    it('should reject an id that appears more than once', async () => {
      const initial = await CastService.saveCast({
        performanceId,
        ...toCast('A'),
      });
      const { members, roles } = toPayload(initial);

      await expect(
        CastService.saveCast({
          performanceId,
          members: [...members, { ...members[0], nameAsBilled: 'B' }],
          roles,
        }),
      ).rejects.toBeInstanceOf(ZodError);
      await expect(
        CastService.saveCast({
          performanceId,
          members,
          roles: [...roles, ...roles],
        }),
      ).rejects.toBeInstanceOf(ZodError);
    });
  });
});

describe('Cast Service - imports', () => {
  let performanceId: string;

  beforeEach(async () => {
    performanceId = (await addShow()).id;
  });

  const getShow = () => PerformanceService.getPerformanceById(performanceId);

  async function importMembers(
    members: ImportCastMembersPayload['members'],
  ): Promise<CompletePerformance> {
    const result = await CastService.importCastMembers({
      performanceId,
      members,
    });
    assert(result.saved);
    return result.performance;
  }

  async function importRoles(
    roles: ImportCastRolesPayload['roles'],
  ): Promise<CompletePerformance> {
    const result = await CastService.importCastRoles({ performanceId, roles });
    assert(result.saved);
    return result.performance;
  }

  it('should build the same cast no matter which page is imported first', async () => {
    const names = [{ nameAsBilled: 'Jane Doe' }, { nameAsBilled: 'Sam Smith' }];
    const headshots = names.map((name) => ({
      ...name,
      headshotUrl: `${name.nameAsBilled}.jpg`,
    }));
    const bios = names.map((name) => ({
      ...name,
      bio: `${name.nameAsBilled} bio`,
    }));
    const roles = [toRole('Sam Smith', 'Ghost'), toRole('Jane Doe', 'Hamlet')];
    const steps = {
      names: () => importMembers(names),
      headshots: () => importMembers(headshots),
      bios: () => importMembers(bios),
      roles: () => importRoles(roles),
    };

    for (const order of [
      ['names', 'headshots', 'roles', 'bios'],
      ['headshots', 'roles', 'bios'],
      ['roles', 'bios', 'headshots', 'names'],
      ['bios', 'names', 'roles', 'headshots'],
    ] as const) {
      await CastService.saveCast({ performanceId, members: [], roles: [] });
      for (const step of order) await steps[step]();

      const { castMembers, castList } = await getShow();
      expect(
        castMembers
          .map((m) => [m.nameAsBilled, m.headshotUrl, m.bio])
          .sort(),
      ).toEqual([
        ['Jane Doe', 'Jane Doe.jpg', 'Jane Doe bio'],
        ['Sam Smith', 'Sam Smith.jpg', 'Sam Smith bio'],
      ]);
      expect(castList.map((c) => [c.nameAsBilled, c.role])).toEqual([
        ['Sam Smith', 'Ghost'],
        ['Jane Doe', 'Hamlet'],
      ]);
    }
  });

  it('should add each person once when the first import repeats a name', async () => {
    const result = await importRoles([
      toRole('Jane Doe', 'Ghost'),
      toRole('JANE DOE', 'Gravedigger'),
    ]);

    expect(getNames(result.castMembers)).toEqual(['Jane Doe']);
    expect(result.castList.map((c) => c.role)).toEqual([
      'Ghost',
      'Gravedigger',
    ]);
  });

  it('should match names printed differently, and keep the existing name', async () => {
    const initial = await importMembers([{ nameAsBilled: 'Theo Ramírez' }]);
    const result = await importMembers([
      { nameAsBilled: 'THEO RAMIREZ*', bio: 'Theo bio' },
    ]);

    expect(result.castMembers).toEqual([
      { ...initial.castMembers[0], bio: 'Theo bio' },
    ]);
  });

  it('should replace a bio, and remove it when the new one is null or blank', async () => {
    await importMembers([
      { nameAsBilled: 'Jane Doe', bio: 'Old Jane bio' },
      { nameAsBilled: 'Sam Smith', bio: 'Old Sam bio' },
      { nameAsBilled: 'Robert Roe', bio: 'Old Robert bio' },
    ]);

    const result = await importMembers([
      { nameAsBilled: 'Jane Doe', bio: 'New Jane bio' },
      { nameAsBilled: 'Sam Smith', bio: null },
      { nameAsBilled: 'Robert Roe', bio: '  ' },
    ]);

    expect(result.castMembers.map(({ nameAsBilled, bio }) => [nameAsBilled, bio])).toEqual([
      ['Jane Doe', 'New Jane bio'],
      ['Sam Smith', null],
      ['Robert Roe', null],
    ]);
  });

  describe('headshot sources', () => {
    const source = (pageUrl: string): HeadshotSource => ({
      version: 1,
      pageUrl,
      shape: createStraightShape([
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.1 },
        { x: 0.3, y: 0.4 },
        { x: 0.1, y: 0.4 },
      ]),
    });

    it('should save where each headshot was cropped from, which may be different pages', async () => {
      const result = await importMembers([
        {
          nameAsBilled: 'Jane Doe',
          headshotUrl: 'jane.jpg',
          headshotSource: source('https://example.com/page-1.jpg'),
        },
        {
          nameAsBilled: 'Sam Smith',
          headshotUrl: 'sam.jpg',
          headshotSource: source('https://example.com/insert.jpg'),
        },
      ]);

      expect(result.castMembers.map((m) => m.headshotSource?.pageUrl)).toEqual([
        'https://example.com/page-1.jpg',
        'https://example.com/insert.jpg',
      ]);
    });

    it('should keep the source when a bio is imported or the cast is saved unchanged', async () => {
      const initial = await importMembers([
        {
          nameAsBilled: 'Jane Doe',
          headshotUrl: 'jane.jpg',
          headshotSource: source('https://example.com/page.jpg'),
        },
      ]);

      await importMembers([{ nameAsBilled: 'Jane Doe', bio: 'Jane bio' }]);
      const saved = await CastService.saveCast(toPayload(await getShow()));

      expect(saved.castMembers[0].headshotSource).toEqual(
        initial.castMembers[0].headshotSource,
      );
    });

    it('should clear the source when the headshot is replaced without one', async () => {
      await importMembers([
        {
          nameAsBilled: 'Jane Doe',
          headshotUrl: 'jane.jpg',
          headshotSource: source('https://example.com/page.jpg'),
        },
      ]);

      const imported = await importMembers([
        { nameAsBilled: 'Jane Doe', headshotUrl: 'jane-2.jpg' },
      ]);
      expect(imported.castMembers[0].headshotSource).toBeNull();

      await importMembers([
        {
          nameAsBilled: 'Jane Doe',
          headshotUrl: 'jane-3.jpg',
          headshotSource: source('https://example.com/page.jpg'),
        },
      ]);
      const show = await getShow();
      const saved = await CastService.saveCast({
        ...toPayload(show),
        members: [{ ...show.castMembers[0], headshotUrl: 'uploaded.jpg' }],
      });
      expect(saved.castMembers[0].headshotSource).toBeNull();
    });

    it('should reject a source without a headshot', async () => {
      await expect(
        CastService.importCastMembers({
          performanceId,
          members: [
            {
              nameAsBilled: 'Jane Doe',
              headshotSource: source('https://example.com/page.jpg'),
            },
          ],
        }),
      ).rejects.toThrow(ZodError);
    });
  });

  describe('names that are not in an existing cast', () => {
    let initial: CompletePerformance;

    beforeEach(async () => {
      initial = await importMembers([{ nameAsBilled: 'Robert Roe' }]);
      initial = await importRoles([toRole('Robert Roe', 'Ghost')]);
    });

    it('should return them without saving anything', async () => {
      const members = await CastService.importCastMembers({
        performanceId,
        members: [
          { nameAsBilled: 'Robert Roe', bio: 'Robert bio' },
          { nameAsBilled: 'The Director', bio: 'Director bio' },
        ],
      });
      const roles = await CastService.importCastRoles({
        performanceId,
        roles: [toRole('Rob Roe', 'A'), toRole('Rob Roe', 'B')],
      });

      expect(members).toEqual({
        saved: false,
        unmatchedNames: ['The Director'],
      });
      expect(roles).toEqual({ saved: false, unmatchedNames: ['Rob Roe'] });
      expect(await getShow()).toEqual(initial);
    });

    it('should add them after the others once confirmed', async () => {
      const result = await importMembers([
        { nameAsBilled: 'New Person', isConfirmedNew: true },
        { nameAsBilled: 'Robert Roe' },
      ]);

      expect(getNames(result.castMembers)).toEqual(['Robert Roe', 'New Person']);
    });

    it('should use the member they were matched to by hand', async () => {
      const result = await importRoles([
        {
          ...toRole('Rob Roe', 'King'),
          castMemberId: initial.castMembers[0].id,
        },
      ]);

      expect(result.castMembers).toEqual(initial.castMembers);
      expect(result.castList.map((c) => [c.nameAsBilled, c.role])).toEqual([
        ['Robert Roe', 'King'],
      ]);
    });

    it('should throw NotFoundError for a member of another performance', async () => {
      const other = await addShow('Macbeth');
      const { castMembers } = await CastService.saveCast({
        performanceId: other.id,
        ...toCast('Robert Roe'),
      });

      await expect(
        CastService.importCastMembers({
          performanceId,
          members: [
            { nameAsBilled: 'Robert Roe', castMemberId: castMembers[0].id },
          ],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('should replace roles without changing members missing from the list', async () => {
    const initial = await CastService.saveCast({
      performanceId,
      members: [
        { nameAsBilled: 'Jane Doe', headshotUrl: 'jane.jpg', bio: 'Jane bio' },
        { nameAsBilled: 'Sam Smith', headshotUrl: 'sam.jpg' },
      ],
      roles: [toRole('Jane Doe', 'Old 1'), toRole('Sam Smith', 'Old 2')],
    });

    const result = await importRoles([toRole('Sam Smith', 'New')]);

    expect(result.castMembers).toEqual(initial.castMembers);
    expect(result.castList.map((c) => c.role)).toEqual(['New']);
  });

  it('should throw NotFoundError for a non-existent performance', async () => {
    const missing = { performanceId: 'missing' };
    await expect(
      CastService.importCastMembers({ ...missing, members: [] }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      CastService.importCastRoles({ ...missing, roles: [] }),
    ).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Cast Service - getHeadshotUrl', () => {
  it('returns the member’s headshot, or null without one', async () => {
    const performance = createTestPerformance();
    await testDb.insert(schema.performances).values(performance);
    const [person, other] = [createTestPerson(), createTestPerson()];
    await testDb.insert(schema.people).values([person, other]);
    const withHeadshot = createTestCastMember(performance.id, person.id, {
      headshotUrl: 'https://res.cloudinary.com/c/image/upload/v1/a.jpg',
    });
    const without = createTestCastMember(performance.id, other.id);
    await testDb.insert(schema.castMembers).values([withHeadshot, without]);

    expect(await CastService.getHeadshotUrl(withHeadshot.id)).toBe(
      'https://res.cloudinary.com/c/image/upload/v1/a.jpg',
    );
    expect(await CastService.getHeadshotUrl(without.id)).toBeNull();
  });

  it('throws NotFoundError for an unknown member', async () => {
    await expect(CastService.getHeadshotUrl('missing')).rejects.toThrow(NotFoundError);
  });
});

describe('Cast Service - getPerformerById', () => {
  const person = createTestPerson({ canonicalName: 'Jane Doe' });

  async function addPerformance(
    overrides: Parameters<typeof createTestPerformance>[0],
    credits: Parameters<typeof createTestCastCredit>[1][] = [{}],
    memberOverrides: Parameters<typeof createTestCastMember>[2] = {},
    personId = person.id,
  ) {
    const performance = createTestPerformance(overrides);
    await testDb.insert(schema.performances).values(performance);
    const member = createTestCastMember(
      performance.id,
      personId,
      memberOverrides,
    );
    await testDb.insert(schema.castMembers).values(member);
    if (credits.length) {
      await testDb.insert(schema.castCredits).values(
        credits.map((credit, billingOrder) =>
          createTestCastCredit(member.id, { billingOrder, ...credit }),
        ),
      );
    }
    return performance;
  }

  beforeEach(async () => {
    await testDb.insert(schema.people).values(person);
  });

  it('should return the person with the details of their performance and role', async () => {
    const performance = await addPerformance(
      {
        name: 'Hamlet',
        city: 'London',
        state: 'NA',
        country: 'UK',
        datePerformed: '2024-01-15',
        timePerformed: '19:30',
      },
      [
        {
          id: 'credit-1',
          role: 'Ophelia',
          isUnderstudy: true,
          performed: false,
        },
      ],
      {
        nameAsBilled: 'Jane Q. Doe',
        bio: 'Jane bio',
        headshotUrl: 'http://example.com/jane.jpg',
      },
    );

    // toEqual on the whole result also guards against leaking extra columns
    expect(await CastService.getPerformerById(person.id)).toEqual({
      id: person.id,
      canonicalName: 'Jane Doe',
      headshotUrl: 'http://example.com/jane.jpg',
      performances: [
        {
          id: performance.id,
          name: 'Hamlet',
          city: 'London',
          state: 'NA',
          country: 'UK',
          datePerformed: '2024-01-15',
          timePerformed: '19:30:00',
          nameAsBilled: 'Jane Q. Doe',
          headshotUrl: 'http://example.com/jane.jpg',
          bio: 'Jane bio',
          roles: [
            {
              id: 'credit-1',
              role: 'Ophelia',
              isUnderstudy: true,
              performed: false,
            },
          ],
        },
      ],
    });
  });

  it('should throw NotFoundError for a non-existent person', async () => {
    await expect(
      CastService.getPerformerById('nonexistent'),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it("should return no performances for a person who isn't in any", async () => {
    expect(await CastService.getPerformerById(person.id)).toEqual({
      id: person.id,
      canonicalName: 'Jane Doe',
      headshotUrl: null,
      performances: [],
    });
  });

  it('should exclude other people and performances they are not in', async () => {
    const otherPerson = createTestPerson();
    await testDb.insert(schema.people).values(otherPerson);

    const shared = await addPerformance({ name: 'Shared' }, [
      { role: 'Jane role', billingOrder: 1 },
    ]);
    // Billed first and with a headshot and bio, so any leak would change the result
    const otherMember = createTestCastMember(shared.id, otherPerson.id, {
      bio: 'Other bio',
      headshotUrl: 'http://example.com/other.jpg',
    });
    await testDb.insert(schema.castMembers).values(otherMember);
    await testDb
      .insert(schema.castCredits)
      .values(createTestCastCredit(otherMember.id, { role: 'Other role' }));
    await addPerformance(
      { name: 'Without Jane' },
      [{ role: 'Other role' }],
      {},
      otherPerson.id,
    );

    const result = await CastService.getPerformerById(person.id);

    expect(result.headshotUrl).toBeNull();
    expect(result.performances.map((p) => p.name)).toEqual(['Shared']);
    expect(result.performances[0].roles.map((r) => r.role)).toEqual([
      'Jane role',
    ]);
    expect(result.performances[0].bio).toBeNull();
  });

  it('should order by latest date, then earliest time with unknown first, then id', async () => {
    // Inserted out of order so insertion order can't produce the expected result
    const performances = [
      { id: 'evening-b', datePerformed: '2024-12-24', timePerformed: '19:30' },
      { id: 'oldest', datePerformed: '2023-12-31', timePerformed: '10:00' },
      { id: 'matinee', datePerformed: '2024-12-24', timePerformed: '14:00' },
      { id: 'evening-a', datePerformed: '2024-12-24', timePerformed: '19:30' },
      { id: 'newest', datePerformed: '2024-12-25', timePerformed: '20:00' },
      { id: 'no-time', datePerformed: '2024-12-24', timePerformed: null },
    ];
    for (const performance of performances) {
      await addPerformance(performance, [{}]);
    }

    const result = await CastService.getPerformerById(person.id);
    const ids = result.performances.map((p) => p.id);

    expect(ids).toEqual([
      'newest',
      'no-time',
      'matinee',
      'evening-a',
      'evening-b',
      'oldest',
    ]);
    const allPerformances = await PerformanceService.getPerformances();
    expect(ids).toEqual(allPerformances.map((p) => p.id));
  });

  describe('roles in one performance', () => {
    it('should group the roles under the performance in billing order', async () => {
      await addPerformance({ name: 'Hamlet' }, [
        { role: 'Gravedigger', billingOrder: 2 },
        { role: 'Ghost', billingOrder: 0 },
        { role: 'Player King', billingOrder: 1 },
      ]);

      const result = await CastService.getPerformerById(person.id);

      expect(result.performances).toHaveLength(1);
      expect(result.performances[0].roles.map((r) => r.role)).toEqual([
        'Ghost',
        'Player King',
        'Gravedigger',
      ]);
    });

    it('should include a performance where they have no roles yet', async () => {
      await addPerformance({ name: 'Hamlet' }, []);

      const result = await CastService.getPerformerById(person.id);

      expect(result.performances.map((p) => [p.name, p.roles])).toEqual([
        ['Hamlet', []],
      ]);
    });
  });

  describe('main headshot', () => {
    it('should use the most recent performance that has one, regardless of insertion order', async () => {
      await addPerformance({ datePerformed: '2023-01-01' }, undefined, { headshotUrl: 'http://example.com/middle.jpg' });
      await addPerformance({ datePerformed: '2024-01-01' }, undefined, { headshotUrl: null });
      await addPerformance({ datePerformed: '2022-01-01' }, undefined, { headshotUrl: 'http://example.com/oldest.jpg' });

      const result = await CastService.getPerformerById(person.id);

      expect(result.headshotUrl).toBe('http://example.com/middle.jpg');
      // The fallback is only for the main headshot, not for the performance missing one
      expect(result.performances[0].headshotUrl).toBeNull();
    });

    it('should be null when no performance has one', async () => {
      await addPerformance({ datePerformed: '2023-01-01' }, [{}]);
      await addPerformance({ datePerformed: '2024-01-01' }, [{}]);

      const result = await CastService.getPerformerById(person.id);

      expect(result.performances).toHaveLength(2);
      expect(result.headshotUrl).toBeNull();
    });
  });
});

describe('Cast Service - getPerformers', () => {
  async function addPerson(canonicalName: string, id?: string) {
    const person = createTestPerson({ canonicalName, ...(id && { id }) });
    await testDb.insert(schema.people).values(person);
    return person;
  }

  async function addPerformance(
    overrides: Parameters<typeof createTestPerformance>[0],
  ) {
    const performance = createTestPerformance(overrides);
    await testDb.insert(schema.performances).values(performance);
    return performance;
  }

  async function addMember(
    performanceId: string,
    personId: string,
    { headshotUrl, roles = ['Role'] }: {
      headshotUrl?: string;
      roles?: string[];
    } = {},
  ): Promise<void> {
    const member = createTestCastMember(performanceId, personId, {
      headshotUrl,
    });
    await testDb.insert(schema.castMembers).values(member);
    for (const role of roles) {
      await testDb
        .insert(schema.castCredits)
        .values(createTestCastCredit(member.id, { role }));
    }
  }

  async function getNames(args?: { limit?: number; offset?: number }) {
    const performers = await CastService.getPerformers(args);
    return performers.map((p) => p.canonicalName);
  }

  it('should return an empty array when there are no people', async () => {
    expect(await CastService.getPerformers()).toEqual([]);
  });

  it('should return each person with only their own headshot and performances', async () => {
    const jane = await addPerson('Jane Doe');
    const sam = await addPerson('Sam Smith');
    const uncredited = await addPerson('Una Zed');
    const hamlet = await addPerformance({
      name: 'Hamlet',
      datePerformed: '2024-01-15',
    });
    const macbeth = await addPerformance({
      name: 'Macbeth',
      datePerformed: '2023-01-15',
    });
    await addMember(hamlet.id, jane.id, {
      headshotUrl: 'http://example.com/jane.jpg',
    });
    await addMember(hamlet.id, sam.id);
    await addMember(macbeth.id, sam.id);

    const hamletSummary = {
      id: hamlet.id,
      name: 'Hamlet',
      datePerformed: '2024-01-15',
    };
    // toEqual on the whole result also guards against leaking extra columns
    expect(await CastService.getPerformers()).toEqual([
      {
        id: jane.id,
        canonicalName: 'Jane Doe',
        headshotUrl: 'http://example.com/jane.jpg',
        performances: [hamletSummary],
      },
      {
        id: sam.id,
        canonicalName: 'Sam Smith',
        headshotUrl: null,
        performances: [
          hamletSummary,
          { id: macbeth.id, name: 'Macbeth', datePerformed: '2023-01-15' },
        ],
      },
      {
        id: uncredited.id,
        canonicalName: 'Una Zed',
        headshotUrl: null,
        performances: [],
      },
    ]);
  });

  it('should list a performance once for someone with multiple roles in it', async () => {
    const person = await addPerson('Jane Doe');
    const performance = await addPerformance({});
    await addMember(performance.id, person.id, {
      roles: ['Ghost', 'Gravedigger'],
    });

    const [performer] = await CastService.getPerformers();

    expect(performer.performances.map((p) => p.id)).toEqual([performance.id]);
  });

  it('should match the headshot and performance order of getPerformerById', async () => {
    const person = await addPerson('Jane Doe');
    const performances = [
      { id: 'evening', datePerformed: '2024-12-24', timePerformed: '19:30' },
      { id: 'oldest', datePerformed: '2023-12-31', timePerformed: '10:00' },
      { id: 'matinee', datePerformed: '2024-12-24', timePerformed: '14:00' },
      { id: 'newest', datePerformed: '2024-12-25', timePerformed: '20:00' },
    ];
    for (const performance of performances) {
      await addPerformance(performance);
    }
    await addMember('newest', person.id);
    await addMember('oldest', person.id, { headshotUrl: 'oldest.jpg' });
    await addMember('evening', person.id, { headshotUrl: 'evening.jpg' });
    await addMember('matinee', person.id, { headshotUrl: 'matinee.jpg' });

    const [performer] = await CastService.getPerformers();

    expect(performer.headshotUrl).toBe('matinee.jpg');
    expect(performer.performances.map((p) => p.id)).toEqual([
      'newest',
      'matinee',
      'evening',
      'oldest',
    ]);
    const individual = await CastService.getPerformerById(person.id);
    expect(performer.headshotUrl).toBe(individual.headshotUrl);
    expect(performer.performances.map((p) => p.id)).toEqual(
      individual.performances.map((p) => p.id),
    );
  });

  describe('sorting', () => {
    it('should sort by last name, then full name', async () => {
      for (const name of ['Zoe Adams', 'Amy Young', 'Ben Adams', 'Bex']) {
        await addPerson(name);
      }

      expect(await getNames()).toEqual([
        'Ben Adams',
        'Zoe Adams',
        'Bex',
        'Amy Young',
      ]);
    });

    it('should ignore case, accents, and surrounding spaces', async () => {
      for (const name of [
        'Al Zed',
        'Al Évans',
        'Al adams',
        'Al Foster ',
        'Al Dunn',
      ]) {
        await addPerson(name);
      }

      expect(await getNames()).toEqual([
        'Al adams',
        'Al Dunn',
        'Al Évans',
        'Al Foster ',
        'Al Zed',
      ]);
    });

    it('should ignore suffixes', async () => {
      for (const name of [
        'Al Evans',
        'Al Dunn III',
        'Al Carter, Jr.',
        'Al Baker Sr',
        'Al Adams',
      ]) {
        await addPerson(name);
      }

      expect(await getNames()).toEqual([
        'Al Adams',
        'Al Baker Sr',
        'Al Carter, Jr.',
        'Al Dunn III',
        'Al Evans',
      ]);
    });

    it('should use the last word of a surname with spaces', async () => {
      for (const name of ['Al Dunn', 'Ana de la Cruz', 'Al Baker']) {
        await addPerson(name);
      }

      expect(await getNames()).toEqual([
        'Al Baker',
        'Ana de la Cruz',
        'Al Dunn',
      ]);
    });

    it('should sort people with the same name by id', async () => {
      for (const id of ['person-b', 'person-c', 'person-a']) {
        await addPerson('Jane Doe', id);
      }

      const performers = await CastService.getPerformers();

      expect(performers.map((p) => p.id)).toEqual([
        'person-a',
        'person-b',
        'person-c',
      ]);
    });
  });

  it('should respect limit and offset', async () => {
    for (const name of ['Al Evans', 'Al Adams', 'Al Carter', 'Al Baker']) {
      const person = await addPerson(name);
      // Two performances each, so limiting members instead of people would change the result
      for (const { id } of [await addPerformance({}), await addPerformance({})]) {
        await addMember(id, person.id);
      }
    }

    expect(await getNames({ limit: 2 })).toEqual(['Al Adams', 'Al Baker']);
    expect(await getNames({ limit: 2, offset: 2 })).toEqual([
      'Al Carter',
      'Al Evans',
    ]);
    expect(await getNames({ offset: 3 })).toEqual(['Al Evans']);
    expect(await getNames({ limit: 2, offset: 4 })).toEqual([]);
  });
});

describe('Cast Service - getCastNames', () => {
  it('should return the names in one performance, in the order they were added', async () => {
    const [{ id: performanceId }, { id: otherId }] = [await addShow(), await addShow('Macbeth')];
    await CastService.saveCast({ performanceId, ...toCast('Zoë Quill', 'Al Carter, Jr.') });
    await CastService.saveCast({ performanceId: otherId, ...toCast('Someone Else') });

    expect(await CastService.getCastNames(performanceId)).toEqual(['Zoë Quill', 'Al Carter, Jr.']);
  });

  it('should return no names for a performance without a cast', async () => {
    const { id } = await addShow();

    expect(await CastService.getCastNames(id)).toEqual([]);
  });

  it('should throw for a performance that does not exist', async () => {
    await expect(CastService.getCastNames('missing')).rejects.toThrow(NotFoundError);
  });
});

describe('Cast Service - linking and merging people', () => {
  let performanceId: string;

  beforeEach(async () => {
    performanceId = (await addShow()).id;
  });

  /** Saves a show whose cast is these names, returning each member's person */
  async function addCast(show: string, ...names: string[]) {
    const { castMembers } = await CastService.saveCast({
      performanceId: (await addShow(show)).id,
      ...toCast(...names),
    });
    return castMembers;
  }

  async function getDistinctions() {
    const rows = await testDb.select().from(schema.personDistinctions);
    return rows.map(({ personId, otherPersonId }) => [personId, otherPersonId]);
  }

  const sorted = (a: string, b: string) => [a, b].sort();

  describe('saveCast', () => {
    it('should move every member of the old person when a saved member is linked to another', async () => {
      const [jane] = await addCast('Macbeth', 'Jane Doe');
      const [duplicate] = await addCast('Othello', 'Jane Doh');
      const { castMembers } = await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doh', personId: duplicate.personId }],
        roles: [],
      });

      const result = await CastService.saveCast({
        performanceId,
        members: [{ ...castMembers[0], personId: jane.personId }],
        roles: [],
      });

      expect(result.castMembers[0].personId).toBe(jane.personId);
      expect(await getPersonIds()).toEqual([jane.personId]);
      const performer = await CastService.getPerformerById(jane.personId);
      expect(performer.performances.map(({ name }) => name).sort()).toEqual([
        'Hamlet',
        'Macbeth',
        'Othello',
      ]);
    });

    it('should keep who the old person was marked as different from', async () => {
      const [jane, sam, other] = await addCast(
        'Macbeth',
        'Jane Doe',
        'Sam Smith',
        'Pat Lee',
      );
      const [duplicate] = await CastService.saveCast({
        performanceId,
        members: [
          {
            nameAsBilled: 'Jane Doh',
            rejectedPersonIds: [sam.personId, jane.personId],
          },
        ],
        roles: [],
      }).then(({ castMembers }) => castMembers);
      // Marked as different from Pat Lee too, from Jane's side
      await CastService.saveCast({
        performanceId: (await addShow('Othello')).id,
        members: [
          {
            nameAsBilled: 'Jane Doe',
            personId: jane.personId,
            rejectedPersonIds: [other.personId],
          },
        ],
        roles: [],
      });

      await CastService.saveCast({
        performanceId,
        members: [{ ...duplicate, personId: jane.personId }],
        roles: [],
      });

      // The pair of Jane with her own duplicate is dropped
      expect((await getDistinctions()).sort()).toEqual(
        [
          sorted(jane.personId, sam.personId),
          sorted(jane.personId, other.personId),
        ].sort(),
      );
    });

    it('should keep the smaller id first when a merge reverses a pair', async () => {
      // Ids chosen so that "b" and "c" are stored as (b, c), and merging c into a makes (a, b)
      const people = ['a', 'b', 'c'].map((id) =>
        createTestPerson({ id, canonicalName: `Person ${id}` }),
      );
      await testDb.insert(schema.people).values(people);
      const shows = await Promise.all(['Macbeth', 'Othello'].map(addShow));
      const [memberC] = await testDb
        .insert(schema.castMembers)
        .values([
          createTestCastMember(shows[0].id, 'a', { nameAsBilled: 'Jane Doe' }),
          createTestCastMember(shows[1].id, 'b', { nameAsBilled: 'Sam Smith' }),
          createTestCastMember(performanceId, 'c', { nameAsBilled: 'Jane Doh' }),
        ])
        .returning()
        .then((rows) => rows.slice(2));
      await testDb
        .insert(schema.personDistinctions)
        .values({ personId: 'b', otherPersonId: 'c' });

      await CastService.saveCast({
        performanceId,
        members: [{ id: memberC.id, nameAsBilled: 'Jane Doh', personId: 'a' }],
        roles: [],
      });

      expect(await getDistinctions()).toEqual([['a', 'b']]);
    });

    it('should refuse to merge people who are both in another cast, and change nothing', async () => {
      const [jane, duplicate] = await addCast('Macbeth', 'Jane Doe', 'Jane Doh');
      const initial = await CastService.saveCast({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doh', personId: duplicate.personId }],
        roles: [],
      });

      const save = CastService.saveCast({
        performanceId,
        members: [{ ...initial.castMembers[0], personId: jane.personId }],
        roles: [],
      });

      await expect(save).rejects.toBeInstanceOf(DuplicateResourceError);
      await expect(save).rejects.toThrow(
        'both in the cast of Macbeth (Jan 15, 2024)',
      );
      expect(await PerformanceService.getPerformanceById(performanceId)).toEqual(
        initial,
      );
    });

    it('should save who a member was marked as different from, once they have a person', async () => {
      const [jane, sam] = await addCast('Macbeth', 'Jane Doe', 'Sam Smith');

      const { castMembers } = await CastService.saveCast({
        performanceId,
        members: [
          {
            nameAsBilled: 'Jane Doh',
            rejectedPersonIds: [jane.personId, 'missing'],
          },
          {
            nameAsBilled: 'Sam Smith',
            personId: sam.personId,
            // Contradicts the link, so there's nothing to save
            rejectedPersonIds: [sam.personId],
          },
        ],
        roles: [],
      });

      expect(await getDistinctions()).toEqual([
        sorted(castMembers[0].personId, jane.personId),
      ]);
    });
  });

  describe('importCastMembers', () => {
    it('should link a new member to an existing person', async () => {
      const [jane] = await addCast('Macbeth', 'Jane Doe');

      const result = await CastService.importCastMembers({
        performanceId,
        members: [
          { nameAsBilled: 'Jane Doe', personId: jane.personId, headshotUrl: 'jane.jpg' },
          { nameAsBilled: 'Sam Smith' },
        ],
      });

      assert(result.saved);
      expect(result.performance.castMembers.map((m) => m.personId)).toEqual([
        jane.personId,
        expect.not.stringMatching(jane.personId),
      ]);
    });

    it('should merge the person of a member already in the cast', async () => {
      const [jane] = await addCast('Macbeth', 'Jane Doe');
      await CastService.importCastMembers({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe' }],
      });

      const result = await CastService.importCastMembers({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe', personId: jane.personId }],
      });

      assert(result.saved);
      expect(result.performance.castMembers[0].personId).toBe(jane.personId);
      expect(await getPersonIds()).toEqual([jane.personId]);
    });

    it('should save who a new member was marked as different from', async () => {
      const [jane] = await addCast('Macbeth', 'Jane Doe');

      const result = await CastService.importCastMembers({
        performanceId,
        members: [{ nameAsBilled: 'Jane Doe', rejectedPersonIds: [jane.personId] }],
      });

      assert(result.saved);
      expect(await getDistinctions()).toEqual([
        sorted(result.performance.castMembers[0].personId, jane.personId),
      ]);
    });

    it('should throw NotFoundError for a person who does not exist', async () => {
      await expect(
        CastService.importCastMembers({
          performanceId,
          members: [{ nameAsBilled: 'Jane Doe', personId: 'missing' }],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });
});

describe('Cast Service - findPossibleMatches', () => {
  let performanceId: string;

  beforeEach(async () => {
    performanceId = (await addShow()).id;
  });

  /** Adds a performance with these members, each with one role */
  async function addCast(
    name: string,
    datePerformed: string,
    members: { nameAsBilled: string; personId?: string; headshotUrl?: string; bio?: string }[],
  ) {
    const show = await PerformanceService.createPerformance({
      name,
      city: 'New York',
      state: 'NY',
      country: 'USA',
      datePerformed,
      seenBy: [],
    });
    const { castMembers } = await CastService.saveCast({
      performanceId: show.id,
      members,
      roles: members.map(({ nameAsBilled }) => toRole(nameAsBilled, `${name} role`)),
    });
    return castMembers;
  }

  const find = (...names: (string | { name: string; personId?: string })[]) =>
    CastService.findPossibleMatches({
      performanceId,
      names: names.map((name) => (typeof name === 'string' ? { name } : name)),
    });

  /** Each name's matches, as the name they were last billed as and how strongly it matched */
  const summarize = (results: Awaited<ReturnType<typeof find>>) =>
    results.map(({ matches }) =>
      matches.map(({ strength, appearances }) => [
        appearances[0].nameAsBilled,
        strength,
      ]),
    );

  it('should return nothing when given no names', async () => {
    expect(await find()).toEqual([]);
  });

  it('should return every performance of a match, most recent first, with roles, headshots and bios', async () => {
    const [jane] = await addCast('Othello', '2022-03-01', [
      { nameAsBilled: 'Jane A. Doe', headshotUrl: 'old.jpg' },
    ]);
    await addCast('Macbeth', '2023-05-01', [
      { nameAsBilled: 'Jane Doe', personId: jane.personId, headshotUrl: 'new.jpg', bio: 'Broadway: *Othello*.' },
    ]);

    const [result] = await find('Jane Doe');

    expect(result).toEqual({
      name: 'Jane Doe',
      matches: [
        {
          personId: jane.personId,
          strength: 'exact',
          appearances: [
            {
              id: expect.any(String),
              name: 'Macbeth',
              datePerformed: '2023-05-01',
              nameAsBilled: 'Jane Doe',
              headshotUrl: 'new.jpg',
              bio: 'Broadway: *Othello*.',
              roles: [
                {
                  id: expect.any(String),
                  role: 'Macbeth role',
                  isUnderstudy: false,
                  performed: null,
                },
              ],
            },
            expect.objectContaining({ name: 'Othello', headshotUrl: 'old.jpg', bio: null }),
          ],
        },
      ],
    });
  });

  it('should match names printed differently, including by accents on every word', async () => {
    await addCast('Macbeth', '2023-05-01', [
      { nameAsBilled: 'Chloë Jésus' },
      { nameAsBilled: 'José Ellery-Vance' },
      { nameAsBilled: 'Christopher Jefferson Lee' },
      { nameAsBilled: 'Jen Gray Green' },
      { nameAsBilled: 'Søren Kierkegaard' },
    ]);

    expect(
      summarize(
        await find(
          'CHLOË JÉSUS',
          'Chloe Jesus',
          'Jose Ellery Vance',
          'Chris Lee',
          'Jennifer Grey',
          'Soren Kierkegaard',
        ),
      ),
    ).toEqual([
      [['Chloë Jésus', 'exact']],
      [['Chloë Jésus', 'loose']],
      [['José Ellery-Vance', 'loose']],
      [['Christopher Jefferson Lee', 'similar']],
      [['Jen Gray Green', 'similar']],
      [['Søren Kierkegaard', 'loose']],
    ]);
  });

  it('should find a nickname even when the surname is misspelled', async () => {
    // Neither word is close to "Bob Gray", so only the nickname finds them
    await addCast('Macbeth', '2023-05-01', [{ nameAsBilled: 'Robert Grey' }]);

    expect(summarize(await find('Bob Gray'))).toEqual([
      [['Robert Grey', 'similar']],
    ]);
  });

  it('should not match people who only share a last name, or no name at all', async () => {
    await addCast('Macbeth', '2023-05-01', [
      { nameAsBilled: 'Jane Smith' },
      { nameAsBilled: 'Jennifer Green' },
      { nameAsBilled: 'Robert Roe' },
    ]);

    expect(summarize(await find('John Smith', 'Jennifer Grey', 'Pat Lee'))).toEqual([
      [],
      [],
      [],
    ]);
  });

  it('should rank closer matches first, and return at most five', async () => {
    await addCast('Macbeth', '2023-05-01', [
      { nameAsBilled: 'Jonathan Smyth' },
      { nameAsBilled: 'Jon Smyth' },
      { nameAsBilled: 'Jon Smith' },
      { nameAsBilled: 'Jön Smith' },
    ]);
    await addCast('Othello', '2022-05-01', [
      { nameAsBilled: 'Jonathan Smith' },
      { nameAsBilled: 'Jon Smith Jr.' },
    ]);

    const [{ matches }] = await find('Jon Smith');

    expect(matches.map(({ appearances }) => appearances[0].nameAsBilled)).toEqual([
      'Jon Smith',
      'Jön Smith',
      'Jon Smith Jr.',
      'Jonathan Smith',
      'Jon Smyth',
    ]);
  });

  it('should use the closest of the names a person was billed as', async () => {
    const [person] = await addCast('Othello', '2022-03-01', [
      { nameAsBilled: 'Jane Doh' },
    ]);
    await addCast('Macbeth', '2023-05-01', [
      { nameAsBilled: 'Jane Doe', personId: person.personId },
    ]);

    const [{ matches }] = await find('Jane Doe');

    expect(matches.map(({ personId, strength }) => [personId, strength])).toEqual([
      [person.personId, 'exact'],
    ]);
  });

  it('should leave out anyone already in this cast', async () => {
    const [jane] = await addCast('Macbeth', '2023-05-01', [{ nameAsBilled: 'Jane Doe' }]);
    await CastService.saveCast({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doe', personId: jane.personId }],
      roles: [],
    });

    expect(summarize(await find('Jane Doe'))).toEqual([[]]);
  });

  it('should leave out people marked as different from a saved member, but not from a new name', async () => {
    const [jane] = await addCast('Macbeth', '2023-05-01', [{ nameAsBilled: 'Jane Doe' }]);
    const { castMembers } = await CastService.saveCast({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doh', rejectedPersonIds: [jane.personId] }],
      roles: [],
    });

    expect(
      summarize(
        await find(
          { name: 'Jane Doe', personId: castMembers[0].personId },
          'Jane Doe',
        ),
      ),
    ).toEqual([[], [['Jane Doe', 'exact']]]);
  });

  it('should include people marked as different, marked as such, only when asked to', async () => {
    const [jane] = await addCast('Macbeth', '2023-05-01', [{ nameAsBilled: 'Jane Doe' }]);
    const [jan] = await addCast('Othello', '2022-03-01', [{ nameAsBilled: 'Jan Doe' }]);
    const { castMembers } = await CastService.saveCast({
      performanceId,
      members: [{ nameAsBilled: 'Jane Doh', rejectedPersonIds: [jane.personId] }],
      roles: [],
    });

    const [{ matches }] = await CastService.findPossibleMatches({
      performanceId,
      names: [{ name: 'Jane Doe', personId: castMembers[0].personId }],
      includeRejected: true,
    });

    expect(matches.map(({ personId, wasRejected }) => [personId, wasRejected])).toEqual([
      [jane.personId, true],
      [jan.personId, undefined],
    ]);
  });
});
