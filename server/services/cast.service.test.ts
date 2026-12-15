import { describe, it, expect, beforeEach } from 'vitest';
import { getTestDb } from '@/tests/utils/db';
import { createUserService } from '@/server/services/user.service';
import { createPerformanceService } from '@/server/services/performance.service';
import { createCastService } from '@/server/services/cast.service';
import * as schema from '@/server/db/schema';
import { eq, sql } from 'drizzle-orm';
import assert from 'assert';
import { ZodError } from 'zod';
import { NotFoundError } from '../errors';
import { User } from '@/types/user';
import { CompletePerformance } from '@/types/performance';
import {
  createTestCastCredit,
  createTestPerformance,
  createTestPerson,
} from '@/tests/utils/fixtures';

const testDb = getTestDb();
const UserService = createUserService(testDb);
const PerformanceService = createPerformanceService(testDb);
const CastService = createCastService(testDb);

describe('Cast Service - setCastList', () => {
  let user1: User;
  let performance: CompletePerformance;

  beforeEach(async () => {
    user1 = await UserService.createUser({
      username: 'user1',
      email: 'user1@example.com',
      firstName: 'User',
      lastName: 'One',
      password: 'password123',
    });

    performance = await PerformanceService.createPerformance({
      name: 'Hamlet',
      venue: 'Globe Theatre',
      city: 'London',
      state: 'LN',
      country: 'UK',
      level: 'Broadway',
      datePerformed: '2024-01-15',
      timePerformed: '19:30',
      seenBy: [],
    });
  });

  describe('starting with no cast', () => {
    it('should add new cast and return complete performance with castList', async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Lead Actor',
            role: 'Hamlet',
            bio: 'Lead bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/lead.jpg',
          },
          {
            nameAsBilled: 'Supporting Actor',
            role: 'Claudius',
            bio: 'Supporting bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/supporting.jpg',
          },
        ],
      });

      expect(result.castList).toHaveLength(2);
      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'Lead Actor',
        'Supporting Actor',
      ]);
      expect(result.castList[0]).not.toHaveProperty('billingOrder');
      expect(result.castList[0]).not.toHaveProperty('performanceId');
    });
  });

  it('should create new people records with canonicalName from nameAsBilled', async () => {
    await CastService.setCastList({
      performanceId: performance.id,
      castList: [
        {
          nameAsBilled: 'New Actor',
          role: 'Role',
          isUnderstudy: false,
          performed: null,
        },
      ],
    });

    const people = await testDb.select().from(schema.people);
    expect(people).toHaveLength(1);
    expect(people[0].canonicalName).toBe('New Actor');
  });

  it('should handle minimal cast credit (only required fields)', async () => {
    const result = await CastService.setCastList({
      performanceId: performance.id,
      castList: [
        {
          nameAsBilled: 'Minimal Actor',
          role: 'Minimal Role',
          isUnderstudy: false,
          performed: null,
        },
      ],
    });

    expect(result.castList).toHaveLength(1);
    const credit = result.castList[0];
    expect(credit.nameAsBilled).toBe('Minimal Actor');
    expect(credit.role).toBe('Minimal Role');
    expect(credit.bio).toBeNull();
    expect(credit.isUnderstudy).toBe(false);
    expect(credit.performed).toBeNull();
    expect(credit.headshotUrl).toBeNull();
  });

  it('should assign billingOrder based on array index', async () => {
    await CastService.setCastList({
      performanceId: performance.id,
      castList: [
        {
          nameAsBilled: 'First',
          role: 'Role 1',
          isUnderstudy: false,
          performed: null,
        },
        {
          nameAsBilled: 'Second',
          role: 'Role 2',
          isUnderstudy: false,
          performed: null,
        },
        {
          nameAsBilled: 'Third',
          role: 'Role 3',
          isUnderstudy: false,
          performed: null,
        },
      ],
    });

    const credits = await testDb
      .select({
        nameAsBilled: schema.castCredits.nameAsBilled,
        billingOrder: schema.castCredits.billingOrder,
      })
      .from(schema.castCredits)
      .where(eq(schema.castCredits.performanceId, performance.id))
      .orderBy(schema.castCredits.billingOrder);

    expect(credits.map((c) => c.billingOrder)).toEqual([0, 1, 2]);
  });

  describe('starting with cast, replacing with new cast', () => {
    it('should remove old cast and add new cast', async () => {
      // Set initial cast
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Old Actor 1',
            role: 'Old Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'Old Actor 2',
            role: 'Old Role 2',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      // Replace with new cast
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'New Actor 1',
            role: 'New Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'New Actor 2',
            role: 'New Role 2',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'New Actor 3',
            role: 'New Role 3',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      expect(result.castList).toHaveLength(3);
      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'New Actor 1',
        'New Actor 2',
        'New Actor 3',
      ]);

      const credits = await testDb
        .select()
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));
      expect(credits).toHaveLength(3);
    });

    it('should create new people for new cast and delete the people it replaced', async () => {
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Minimal Actor',
            role: 'Minimal Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const oldPeople = await testDb.select().from(schema.people);
      expect(oldPeople).toHaveLength(1);

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Minimal Actor',
            role: 'Minimal Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const newPeople = await testDb.select().from(schema.people);
      // The same name without a personId is a new person, not a match to the old one
      expect(result.castList[0].personId).not.toBe(oldPeople[0].id);
      expect(newPeople.map((p) => p.id)).toEqual([result.castList[0].personId]);
    });
  });

  describe('starting with cast, updating existing cast credits', () => {
    let initialCredits: CompletePerformance['castList'];

    beforeEach(async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Actor One',
            role: 'Role A',
            bio: 'Original bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/1.jpg',
          },
          {
            nameAsBilled: 'Actor Two',
            role: 'Role B',
            bio: 'Original bio 2',
            isUnderstudy: true,
            performed: false,
            headshotUrl: 'http://example.com/2.jpg',
          },
        ],
      });
      initialCredits = result.castList;
    });

    it('should update existing credit when id is provided', async () => {
      const creditToUpdate = initialCredits[0];

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: creditToUpdate.id,
            nameAsBilled: 'Actor One Updated',
            role: 'Role A Updated',
            bio: 'Updated bio',
            isUnderstudy: true,
            performed: false,
            headshotUrl: 'http://example.com/updated.jpg',
          },
          {
            nameAsBilled: 'Actor Three',
            role: 'Role C',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'Actor One Updated',
        'Actor Three',
      ]);
      // Actor Two was omitted from the new list, so their credit is removed
      expect(result.castList.map((c) => c.id)).not.toContain(
        initialCredits[1].id,
      );
      const updated = result.castList.find((c) => c.id === creditToUpdate.id);
      assert(updated);
      expect(updated.nameAsBilled).toBe('Actor One Updated');
      expect(updated.role).toBe('Role A Updated');
      expect(updated.bio).toBe('Updated bio');
      expect(updated.isUnderstudy).toBe(true);
      expect(updated.performed).toBe(false);
      expect(updated.headshotUrl).toBe('http://example.com/updated.jpg');
    });

    it('should generate new personId when updating without providing personId', async () => {
      const creditToUpdate = initialCredits[0];
      const originalPersonId = creditToUpdate.personId;

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: creditToUpdate.id,
            nameAsBilled: 'Actor One Updated',
            role: 'Role A Updated',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const updated = result.castList.find((c) => c.id === creditToUpdate.id);
      assert(updated);
      // Implementation generates new personId when not provided
      expect(updated.personId).not.toBe(originalPersonId);
    });

    it('should preserve personId when explicitly provided in update', async () => {
      const creditToUpdate = initialCredits[0];
      const originalPersonId = creditToUpdate.personId;

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: creditToUpdate.id,
            nameAsBilled: 'Actor One Updated',
            role: 'Role A Updated',
            personId: originalPersonId,
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const updated = result.castList.find((c) => c.id === creditToUpdate.id);
      assert(updated);
      // personId is preserved when explicitly provided
      expect(updated.personId).toBe(originalPersonId);
    });

    describe('nullable fields (bio, performed, headshotUrl) handling', () => {
      it('should reset nullable fields to null when explicitly set to null', async () => {
        const creditToUpdate = initialCredits[0];

        const result = await CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              id: creditToUpdate.id,
              nameAsBilled: creditToUpdate.nameAsBilled,
              role: creditToUpdate.role,
              personId: creditToUpdate.personId,
              bio: null,
              performed: null,
              headshotUrl: null,
              isUnderstudy: false,
            },
          ],
        });

        const updated = result.castList.find((c) => c.id === creditToUpdate.id);
        assert(updated);
        expect(updated.bio).toBeNull();
        expect(updated.performed).toBeNull();
        expect(updated.headshotUrl).toBeNull();
      });

      it('should keep existing nullable field values when omitted entirely', async () => {
        const creditToUpdate = initialCredits[0];

        const result = await CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              id: creditToUpdate.id,
              nameAsBilled: creditToUpdate.nameAsBilled,
              role: creditToUpdate.role,
              personId: creditToUpdate.personId,
              isUnderstudy: false,
              performed: true,
              // bio and headshotUrl are omitted entirely
            },
          ],
        });

        const updated = result.castList.find((c) => c.id === creditToUpdate.id);
        assert(updated);
        // Should preserve original values
        expect(updated.bio).toBe('Original bio');
        expect(updated.performed).toBe(true);
        expect(updated.headshotUrl).toBe('http://example.com/1.jpg');
      });

      it('should handle partial explicit null (some null, some omitted)', async () => {
        const creditToUpdate = initialCredits[0];

        const result = await CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              id: creditToUpdate.id,
              nameAsBilled: creditToUpdate.nameAsBilled,
              role: creditToUpdate.role,
              personId: creditToUpdate.personId,
              bio: null, // explicitly null
              performed: true, // explicitly keep same value
              // headshotUrl omitted
              isUnderstudy: false,
            },
          ],
        });

        const updated = result.castList.find((c) => c.id === creditToUpdate.id);
        assert(updated);
        expect(updated.bio).toBeNull(); // reset to null
        expect(updated.performed).toBe(true); // kept explicitly
        expect(updated.headshotUrl).toBe('http://example.com/1.jpg'); // preserved (omitted)
      });
    });
  });

  describe('starting with cast, removing all cast (empty array)', () => {
    it('should delete all cast credits and return empty castList', async () => {
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'New Actor 1',
            role: 'New Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'New Actor 2',
            role: 'New Role 2',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'New Actor 3',
            role: 'New Role 3',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });

      expect(result.castList).toEqual([]);

      const credits = await testDb
        .select()
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));
      expect(credits).toHaveLength(0);
    });

    it('should delete people left without credits when removing all cast', async () => {
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Actor',
            role: 'Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const peopleBefore = await testDb.select().from(schema.people);
      expect(peopleBefore.length).toBeGreaterThan(0);

      await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });

      const peopleAfter = await testDb.select().from(schema.people);
      expect(peopleAfter).toHaveLength(0);
    });
  });

  describe('starting with no cast, ending with no cast', () => {
    it('should handle empty cast list on performance with no existing cast', async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });

      expect(result.castList).toEqual([]);

      const credits = await testDb
        .select()
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));
      expect(credits).toHaveLength(0);
    });
  });

  describe('reordering cast (billing order changes)', () => {
    let initialCredits: CompletePerformance['castList'];

    beforeEach(async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'First',
            role: 'Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'Second',
            role: 'Role 2',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'Third',
            role: 'Role 3',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      initialCredits = result.castList;
    });

    it('should reorder existing credits based on new array order', async () => {
      // Reorder: Third, First, Second
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: initialCredits[2].id,
            nameAsBilled: 'Third',
            role: 'Role 3',
            isUnderstudy: false,
            performed: null,
          },
          {
            id: initialCredits[0].id,
            nameAsBilled: 'First',
            role: 'Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            id: initialCredits[1].id,
            nameAsBilled: 'Second',
            role: 'Role 2',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'Third',
        'First',
        'Second',
      ]);
    });

    it('should update billingOrder in database', async () => {
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: initialCredits[2].id,
            nameAsBilled: 'Third',
            role: 'Role 3',
            isUnderstudy: false,
            performed: null,
          },
          {
            id: initialCredits[0].id,
            nameAsBilled: 'First',
            role: 'Role 1',
            isUnderstudy: false,
            performed: null,
          },
          {
            id: initialCredits[1].id,
            nameAsBilled: 'Second',
            role: 'Role 2',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const credits = await testDb
        .select({
          nameAsBilled: schema.castCredits.nameAsBilled,
          billingOrder: schema.castCredits.billingOrder,
        })
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id))
        .orderBy(schema.castCredits.billingOrder);

      expect(credits.map((c) => c.nameAsBilled)).toEqual([
        'Third',
        'First',
        'Second',
      ]);
      expect(credits.map((c) => c.billingOrder)).toEqual([0, 1, 2]);
    });
  });

  describe('not editing unchanged rows (setWhere clause)', () => {
    let initialCredits: CompletePerformance['castList'];

    beforeEach(async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Unchanged Actor',
            role: 'Unchanged Role',
            bio: 'Bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/unchanged.jpg',
          },
          {
            nameAsBilled: 'Changed Actor',
            role: 'Changed Role',
            bio: 'Bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/changed.jpg',
          },
        ],
      });
      initialCredits = result.castList;
    });

    it('should not update unchanged row (xmin should not change)', async () => {
      const unchangedCredit = initialCredits[0];
      const changedCredit = initialCredits[1];

      // Get initial xmin (transaction ID) - changes on UPDATE
      const before = await testDb
        .select({
          id: schema.castCredits.id,
          xmin: sql<number>`xmin`.as('xmin'),
        })
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));

      // Update only the second credit, keep first identical
      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: unchangedCredit.id,
            nameAsBilled: unchangedCredit.nameAsBilled,
            role: unchangedCredit.role,
            personId: unchangedCredit.personId,
            bio: unchangedCredit.bio,
            isUnderstudy: unchangedCredit.isUnderstudy,
            performed: unchangedCredit.performed,
            headshotUrl: unchangedCredit.headshotUrl,
          },
          {
            id: changedCredit.id,
            nameAsBilled: 'Changed Actor Updated',
            role: 'Changed Role Updated',
            bio: 'Bio Updated',
            isUnderstudy: true,
            performed: false,
            headshotUrl: 'http://example.com/changed-updated.jpg',
          },
        ],
      });

      const after = await testDb
        .select({
          id: schema.castCredits.id,
          xmin: sql<number>`xmin`.as('xmin'),
        })
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));

      const unchangedAfter = after.find((c) => c.id === unchangedCredit.id);
      const unchangedBefore = before.find((c) => c.id === unchangedCredit.id);
      assert(unchangedAfter);
      assert(unchangedBefore);
      // xmin should be the same (no UPDATE happened for unchanged row due to setWhere clause)
      expect(unchangedAfter.xmin).toBe(unchangedBefore.xmin);
    });

    it('should update changed row (xmin should change)', async () => {
      const changedCredit = initialCredits[1];

      const before = await testDb
        .select({
          id: schema.castCredits.id,
          xmin: sql<number>`xmin`.as('xmin'),
        })
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));

      await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: initialCredits[0].id,
            nameAsBilled: 'Unchanged Actor',
            role: 'Unchanged Role',
            bio: 'Bio',
            isUnderstudy: false,
            performed: true,
            headshotUrl: 'http://example.com/unchanged.jpg',
          },
          {
            id: changedCredit.id,
            nameAsBilled: 'Changed Actor Updated',
            role: 'Changed Role Updated',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const after = await testDb
        .select({
          id: schema.castCredits.id,
          xmin: sql<number>`xmin`.as('xmin'),
        })
        .from(schema.castCredits)
        .where(eq(schema.castCredits.performanceId, performance.id));

      const changedAfter = after.find((c) => c.id === changedCredit.id);
      const changedBefore = before.find((c) => c.id === changedCredit.id);
      assert(changedAfter);
      assert(changedBefore);
      // xmin should be different (UPDATE happened for changed row)
      expect(changedAfter.xmin).not.toBe(changedBefore.xmin);
    });
  });

  describe('error cases', () => {
    it('should throw NotFoundError for non-existent performance', async () => {
      await expect(
        CastService.setCastList({
          performanceId: 'non-existent-id',
          castList: [
            {
              nameAsBilled: 'Actor',
              role: 'Role',
              isUnderstudy: false,
              performed: null,
            },
          ],
        }),
      ).rejects.toMatchObject({
        name: 'NotFoundError',
        message: 'Performance not found',
        data: { id: 'non-existent-id' },
      });
    });

    it('should throw NotFoundError for non-existent credit id', async () => {
      await expect(
        CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              id: 'non-existent-id',
              nameAsBilled: 'Actor',
              role: 'Role',
              isUnderstudy: false,
              performed: null,
            },
          ],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('should throw NotFoundError for credit id from different performance', async () => {
      const otherPerf = await PerformanceService.createPerformance({
        name: 'Other Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-02-01',
        seenBy: [],
      });
      const otherResult = await CastService.setCastList({
        performanceId: otherPerf.id,
        castList: [
          {
            nameAsBilled: 'Other Actor',
            role: 'Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      const otherCreditId = otherResult.castList[0].id;

      await expect(
        CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              id: otherCreditId,
              nameAsBilled: 'Fake',
              role: 'Role',
              isUnderstudy: false,
              performed: null,
            },
          ],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('linking credits to people', () => {
    const newCredit = {
      nameAsBilled: 'Actor',
      role: 'Role',
      isUnderstudy: false,
      performed: null,
    };

    it('should link a new credit to an existing person without creating another', async () => {
      const first = await CastService.setCastList({
        performanceId: performance.id,
        castList: [newCredit],
      });
      const personId = first.castList[0].personId;

      const otherPerf = await PerformanceService.createPerformance({
        name: 'Other Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-02-01',
        seenBy: [],
      });
      const second = await CastService.setCastList({
        performanceId: otherPerf.id,
        castList: [{ ...newCredit, nameAsBilled: 'Actor Jr.', personId }],
      });

      expect(second.castList).toHaveLength(1);
      expect(second.castList[0].personId).toBe(personId);
      expect(second.castList[0].nameAsBilled).toBe('Actor Jr.');

      const people = await testDb.select().from(schema.people);
      expect(people).toHaveLength(1);
      // Being billed under a different name does not rename the person
      expect(people[0].canonicalName).toBe('Actor');
    });

    it('should throw NotFoundError for non-existent personId', async () => {
      await expect(
        CastService.setCastList({
          performanceId: performance.id,
          castList: [{ ...newCredit, personId: 'non-existent-id' }],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('deleting people without credits', () => {
    const newCredit = {
      nameAsBilled: 'Actor',
      role: 'Role',
      isUnderstudy: false,
      performed: null,
    };

    async function getPersonIds() {
      const people = await testDb
        .select({ id: schema.people.id })
        .from(schema.people);
      return people.map((p) => p.id);
    }

    it('should keep a person until their last credit in any performance is removed', async () => {
      const first = await CastService.setCastList({
        performanceId: performance.id,
        castList: [newCredit],
      });
      const personId = first.castList[0].personId;

      const otherPerf = await PerformanceService.createPerformance({
        name: 'Other Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-02-01',
        seenBy: [],
      });
      await CastService.setCastList({
        performanceId: otherPerf.id,
        castList: [{ ...newCredit, personId }],
      });

      await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });
      expect(await getPersonIds()).toEqual([personId]);

      await CastService.setCastList({
        performanceId: otherPerf.id,
        castList: [],
      });
      expect(await getPersonIds()).toEqual([]);
    });

    it('should keep a person who still has another role in the same performance', async () => {
      const first = await CastService.setCastList({
        performanceId: performance.id,
        castList: [{ ...newCredit, role: 'Role A' }],
      });
      const [creditA] = first.castList;
      const both = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          creditA,
          { ...newCredit, role: 'Role B', personId: creditA.personId },
        ],
      });
      expect(both.castList).toHaveLength(2);

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [creditA],
      });

      expect(result.castList).toEqual([creditA]);
      expect(await getPersonIds()).toEqual([creditA.personId]);
    });

    it('should delete a person when their last credit is reassigned to someone else', async () => {
      const initial = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          { ...newCredit, nameAsBilled: 'Actor A' },
          { ...newCredit, nameAsBilled: 'Actor B' },
        ],
      });
      const [creditA, creditB] = initial.castList;

      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [creditA, { ...creditB, personId: creditA.personId }],
      });

      // Both credits remain, so only the change of person can orphan Actor B
      expect(result.castList.map((c) => c.id)).toEqual([
        creditA.id,
        creditB.id,
      ]);
      expect(await getPersonIds()).toEqual([creditA.personId]);
    });
  });

  describe('isolation between performances', () => {
    let otherPerformanceId: string;
    let initialCredits: CompletePerformance['castList'];
    let otherCredits: CompletePerformance['castList'];

    beforeEach(async () => {
      const castList = ['Actor One', 'Actor Two'].map((nameAsBilled) => ({
        nameAsBilled,
        role: 'Role',
        isUnderstudy: false,
        performed: null,
      }));

      const otherPerf = await PerformanceService.createPerformance({
        name: 'Other Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-02-01',
        seenBy: [],
      });
      otherPerformanceId = otherPerf.id;

      const initial = await CastService.setCastList({
        performanceId: performance.id,
        castList,
      });
      initialCredits = initial.castList;

      const other = await CastService.setCastList({
        performanceId: otherPerformanceId,
        castList,
      });
      otherCredits = other.castList;
    });

    it('should not affect another performance when removing some credits', async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [initialCredits[0]],
      });
      expect(result.castList).toEqual([initialCredits[0]]);

      const other =
        await PerformanceService.getPerformanceById(otherPerformanceId);
      expect(other.castList).toEqual(otherCredits);
    });

    it('should not affect another performance when removing all credits', async () => {
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });
      expect(result.castList).toEqual([]);

      const other =
        await PerformanceService.getPerformanceById(otherPerformanceId);
      expect(other.castList).toEqual(otherCredits);
    });
  });

  describe('payload validation', () => {
    const validCredit = {
      nameAsBilled: 'Actor',
      role: 'Role',
      isUnderstudy: false,
      performed: null,
    };

    it.each(['nameAsBilled', 'role'])(
      'should reject a credit with an empty %s',
      async (field) => {
        await expect(
          CastService.setCastList({
            performanceId: performance.id,
            castList: [{ ...validCredit, [field]: '' }],
          }),
        ).rejects.toBeInstanceOf(ZodError);
      },
    );

    it.each(['nameAsBilled', 'role'])(
      'should reject a credit with a whitespace-only %s',
      async (field) => {
        await expect(
          CastService.setCastList({
            performanceId: performance.id,
            castList: [{ ...validCredit, [field]: '   ' }],
          }),
        ).rejects.toBeInstanceOf(ZodError);
      },
    );

    it('should reject a credit id that appears more than once', async () => {
      const initial = await CastService.setCastList({
        performanceId: performance.id,
        castList: [validCredit],
      });
      const credit = initial.castList[0];

      await expect(
        CastService.setCastList({
          performanceId: performance.id,
          castList: [credit, credit],
        }),
      ).rejects.toBeInstanceOf(ZodError);
    });
  });

  describe('atomicity', () => {
    it('should leave cast and people unchanged when a write fails', async () => {
      const initial = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Original Actor',
            role: 'Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      const peopleBefore = await testDb.select().from(schema.people);

      // The invalid personId is only caught by the foreign key when credits are
      // inserted, after the new person is created and the old credit is deleted
      await expect(
        CastService.setCastList({
          performanceId: performance.id,
          castList: [
            {
              nameAsBilled: 'New Actor',
              role: 'Role',
              isUnderstudy: false,
              performed: null,
            },
            {
              nameAsBilled: 'Invalid Person',
              role: 'Role',
              personId: 'non-existent-id',
              isUnderstudy: false,
              performed: null,
            },
          ],
        }),
      ).rejects.toThrow();

      const after = await PerformanceService.getPerformanceById(performance.id);
      expect(after.castList).toEqual(initial.castList);
      const peopleAfter = await testDb.select().from(schema.people);
      expect(peopleAfter).toEqual(peopleBefore);
    });
  });

  describe('complex scenarios', () => {
    it('should handle mix of new and existing credits with personId references', async () => {
      // Initial cast with two actors
      const initial = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'Actor A',
            role: 'Role A',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'Actor B',
            role: 'Role B',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      const personIdA = initial.castList[0].personId;
      const personIdB = initial.castList[1].personId;

      // Update: keep Actor A (with personId), remove Actor B, add new Actor C
      const result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: initial.castList[0].id,
            nameAsBilled: 'Actor A Updated',
            role: 'Role A Updated',
            personId: personIdA,
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'Actor C',
            role: 'Role C',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      expect(result.castList).toHaveLength(2);
      expect(result.castList.map((c) => c.nameAsBilled).sort()).toEqual([
        'Actor A Updated',
        'Actor C',
      ]);
      expect(
        result.castList.find((c) => c.nameAsBilled === 'Actor A Updated')
          ?.personId,
      ).toBe(personIdA);

      // Actor B has no credits left, so their person is deleted
      const people = await testDb.select().from(schema.people);
      const personIds = people.map((p) => p.id);
      expect(personIds).toHaveLength(2);
      expect(personIds).toContain(personIdA);
      expect(personIds).not.toContain(personIdB);
    });

    it('should handle multiple updates in sequence correctly', async () => {
      // First set
      let result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            nameAsBilled: 'A',
            role: 'Role A',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      expect(result.castList).toHaveLength(1);

      // Second set - update
      result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: result.castList[0].id,
            nameAsBilled: 'A Updated',
            role: 'Role A Updated',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      expect(result.castList).toHaveLength(1);
      expect(result.castList[0].nameAsBilled).toBe('A Updated');

      // Third set - add another
      result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [
          {
            id: result.castList[0].id,
            nameAsBilled: 'A Updated',
            role: 'Role A Updated',
            isUnderstudy: false,
            performed: null,
          },
          {
            nameAsBilled: 'B',
            role: 'Role B',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });
      expect(result.castList).toHaveLength(2);

      // Fourth set - remove all
      result = await CastService.setCastList({
        performanceId: performance.id,
        castList: [],
      });
      expect(result.castList).toEqual([]);
    });

    it('should return complete performance with seenBy and castList', async () => {
      const perfWithSeen = await PerformanceService.createPerformance({
        name: 'Show with Seen',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-03-01',
        seenBy: [user1.id],
      });

      await CastService.setCastList({
        performanceId: perfWithSeen.id,
        castList: [
          {
            nameAsBilled: 'Actor',
            role: 'Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const result = await CastService.setCastList({
        performanceId: perfWithSeen.id,
        castList: [
          {
            nameAsBilled: 'Actor',
            role: 'Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      expect(result.id).toBe(perfWithSeen.id);
      expect(result.name).toBe('Show with Seen');
      expect(result.seenBy).toHaveLength(1);
      expect(result.castList).toHaveLength(1);
    });
  });
});

describe('Cast Service - getPerformerById', () => {
  const person = createTestPerson({ canonicalName: 'Jane Doe' });

  async function addPerformance(
    overrides: Parameters<typeof createTestPerformance>[0],
    credits: Parameters<typeof createTestCastCredit>[2][],
    personId = person.id,
  ) {
    const performance = createTestPerformance(overrides);
    await testDb.insert(schema.performances).values(performance);
    await testDb.insert(schema.castCredits).values(
      credits.map((credit, billingOrder) =>
        createTestCastCredit(performance.id, personId, {
          billingOrder,
          ...credit,
        }),
      ),
    );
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
          nameAsBilled: 'Jane Q. Doe',
          role: 'Ophelia',
          bio: 'Jane bio',
          isUnderstudy: true,
          performed: false,
          headshotUrl: 'http://example.com/jane.jpg',
        },
      ],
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

  it('should return no performances for a person without credits', async () => {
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
    await testDb.insert(schema.castCredits).values(
      createTestCastCredit(shared.id, otherPerson.id, {
        role: 'Other role',
        billingOrder: 0,
        bio: 'Other bio',
        headshotUrl: 'http://example.com/other.jpg',
      }),
    );
    await addPerformance(
      { name: 'Without Jane' },
      [{ role: 'Other role' }],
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

  describe('multiple roles in one performance', () => {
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

    it('should use the first populated headshot and bio, even from different roles', async () => {
      await addPerformance({}, [
        { bio: null, headshotUrl: null },
        { bio: 'First bio', headshotUrl: null },
        { bio: 'Second bio', headshotUrl: 'http://example.com/first.jpg' },
        { bio: null, headshotUrl: 'http://example.com/second.jpg' },
      ]);

      const [performance] = (await CastService.getPerformerById(person.id))
        .performances;

      expect(performance.bio).toBe('First bio');
      expect(performance.headshotUrl).toBe('http://example.com/first.jpg');
    });
  });

  describe('main headshot', () => {
    it('should use the most recent performance that has one, regardless of insertion order', async () => {
      await addPerformance({ datePerformed: '2023-01-01' }, [
        { headshotUrl: 'http://example.com/middle.jpg' },
      ]);
      await addPerformance({ datePerformed: '2024-01-01' }, [
        { headshotUrl: null },
      ]);
      await addPerformance({ datePerformed: '2022-01-01' }, [
        { headshotUrl: 'http://example.com/oldest.jpg' },
      ]);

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

  async function addCredit(
    ...args: Parameters<typeof createTestCastCredit>
  ): Promise<void> {
    await testDb
      .insert(schema.castCredits)
      .values(createTestCastCredit(...args));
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
    await addCredit(hamlet.id, jane.id, {
      headshotUrl: 'http://example.com/jane.jpg',
    });
    await addCredit(hamlet.id, sam.id);
    await addCredit(macbeth.id, sam.id);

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
    await addCredit(performance.id, person.id, { role: 'Ghost' });
    await addCredit(performance.id, person.id, { role: 'Gravedigger' });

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
    await addCredit('newest', person.id, { headshotUrl: null });
    await addCredit('oldest', person.id, { headshotUrl: 'oldest.jpg' });
    await addCredit('evening', person.id, { headshotUrl: 'evening.jpg' });
    await addCredit('matinee', person.id, {
      billingOrder: 2,
      headshotUrl: 'matinee-second.jpg',
    });
    await addCredit('matinee', person.id, {
      billingOrder: 1,
      headshotUrl: 'matinee-first.jpg',
    });

    const [performer] = await CastService.getPerformers();

    expect(performer.headshotUrl).toBe('matinee-first.jpg');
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
      // Two credits each, so limiting credits instead of people would change the result
      const performance = await addPerformance({});
      await addCredit(performance.id, person.id);
      await addCredit(performance.id, person.id);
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
