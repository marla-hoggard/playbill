import { describe, it, expect, beforeEach } from 'vitest';
import { getTestDb } from '@/tests/utils/db';
import { createUserService } from '@/server/services/user.service';
import { createPerformanceService } from '@/server/services/performance.service';
import { createCastService } from '@/server/services/cast.service';
import * as schema from '@/server/db/schema';
import { eq, and } from 'drizzle-orm';
import assert from 'assert';
import { NotFoundError } from '../errors';
import { User } from '@/types/user';
import { CompletePerformance } from '@/types/performance';

const testDb = getTestDb();
const UserService = createUserService(testDb);
const PerformanceService = createPerformanceService(testDb);
const CastService = createCastService(testDb);

describe('Performance Service', () => {
  describe('createPerformance', () => {
    it('should throw on invalid data', async () => {
      await expect(
        PerformanceService.createPerformance({
          name: '',
          city: 'NYC',
          state: 'NY',
          country: 'USA',
          datePerformed: '2024-01-15',
          seenBy: [],
        }),
      ).rejects.toThrow();
    });

    it('should throw NotFoundError for non-existent seenBy user', async () => {
      await expect(
        PerformanceService.createPerformance({
          name: 'Test',
          city: 'NYC',
          state: 'NY',
          country: 'USA',
          datePerformed: '2024-01-15',
          seenBy: ['does-not-exist'],
        }),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('should write and return all data correctly', async () => {
      const user1 = await UserService.createUser({
        username: 'seenuser',
        email: 'seen@example.com',
        firstName: 'Seen',
        lastName: 'User',
        password: 'password123',
      });
      const user2 = await UserService.createUser({
        username: 'seenuser2',
        email: 'seen2@example.com',
        firstName: 'Seen2',
        lastName: 'User2',
        password: 'password123',
      });

      const perf = await PerformanceService.createPerformance({
        name: 'Hamlet',
        venue: 'Globe',
        city: 'London',
        state: 'LN',
        country: 'UK',
        level: 'Broadway',
        datePerformed: '2024-01-15',
        timePerformed: '19:30',
        seenBy: [user1.id, user2.id],
      });

      expect(perf.name).toBe('Hamlet');
      expect(perf.venue).toBe('Globe');
      expect(perf.city).toBe('London');
      expect(perf.state).toBe('LN');
      expect(perf.country).toBe('UK');
      expect(perf.datePerformed).toBe('2024-01-15');
      expect(perf.timePerformed).toBe('19:30:00');
      expect(perf.level).toBe('Broadway');
      expect(perf.seenBy).toHaveLength(2);
      expect(perf.seenBy.map((s) => s.lastName)).toEqual(['User', 'User2']);
      const seen1 = perf.seenBy[0];
      const seen2 = perf.seenBy[1];
      expect(seen1).toMatchObject({
        userId: user1.id,
        firstName: 'Seen',
        lastName: 'User',
        review: null,
        rating: null,
      });
      expect(seen2).toMatchObject({
        userId: user2.id,
        firstName: 'Seen2',
        lastName: 'User2',
        review: null,
        rating: null,
      });
    });

    it('should apply correct default values', async () => {
      const perf = await PerformanceService.createPerformance({
        name: 'Hamlet',
        venue: 'Globe',
        city: 'London',
        state: 'LN',
        country: 'UK',
        datePerformed: '2024-01-15',
        seenBy: [],
      });

      expect(perf.name).toBe('Hamlet');
      expect(perf.venue).toBe('Globe');
      expect(perf.city).toBe('London');
      expect(perf.state).toBe('LN');
      expect(perf.country).toBe('UK');
      expect(perf.datePerformed).toBe('2024-01-15');
      expect(perf.timePerformed).toBe(null);
      expect(perf.level).toBe('Other');
      expect(perf.seenBy).toHaveLength(0);
    });
  });

  describe('updatePerformance', () => {
    let user1: User;
    let user2: User;
    let user3: User;
    let performance: CompletePerformance;

    beforeEach(async () => {
      user1 = await UserService.createUser({
        username: 'user1',
        email: 'user1@example.com',
        firstName: 'User',
        lastName: 'One',
        password: 'password123',
      });
      user2 = await UserService.createUser({
        username: 'user2',
        email: 'user2@example.com',
        firstName: 'User',
        lastName: 'Two',
        password: 'password123',
      });
      user3 = await UserService.createUser({
        username: 'user3',
        email: 'user3@example.com',
        firstName: 'User',
        lastName: 'Three',
        password: 'password123',
      });

      performance = await PerformanceService.createPerformance({
        name: 'Original Name',
        venue: 'Original Venue',
        city: 'Original City',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-01-15',
        timePerformed: '19:30',
        imageUrl: 'http://example.com/image.jpg',
        seenBy: [user1.id, user2.id],
      });
    });

    it('should update name field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          name: 'Updated Name',
        },
      );

      assert(updated);
      expect(updated.name).toBe('Updated Name');
      expect(updated.venue).toBe('Original Venue');
      expect(updated.city).toBe('Original City');
      expect(updated.state).toBe('NY');
      expect(updated.country).toBe('USA');
      expect(updated.datePerformed).toBe('2024-01-15');
      expect(updated.timePerformed).toBe('19:30:00');
      expect(updated.imageUrl).toBe('http://example.com/image.jpg');
      expect(updated.seenBy).toHaveLength(2);
    });

    it('should update venue field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          venue: 'Updated Venue',
        },
      );

      assert(updated);
      expect(updated.name).toBe('Original Name');
      expect(updated.venue).toBe('Updated Venue');
    });

    it('should update city field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          city: 'Updated City',
        },
      );

      assert(updated);
      expect(updated.city).toBe('Updated City');
    });

    it('should update state field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          state: 'CA',
        },
      );

      assert(updated);
      expect(updated.state).toBe('CA');
    });

    it('should update country field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          country: 'Canada',
        },
      );

      assert(updated);
      expect(updated.country).toBe('Canada');
    });

    it('should update datePerformed field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          datePerformed: '2024-12-25',
        },
      );

      assert(updated);
      expect(updated.datePerformed).toBe('2024-12-25');
    });

    it('should update timePerformed field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          timePerformed: '20:00',
        },
      );

      assert(updated);
      expect(updated.timePerformed).toBe('20:00:00');
    });

    it('should remove the image when imageUrl is null', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        { imageUrl: null },
      );

      expect(updated.imageUrl).toBeNull();
    });

    it('should keep the image when imageUrl is omitted', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        { name: 'New Name' },
      );

      expect(updated.imageUrl).toBe('http://example.com/image.jpg');
    });

    it('should update imageUrl field', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          imageUrl: 'http://example.com/new-image.jpg',
        },
      );

      assert(updated);
      expect(updated.imageUrl).toBe('http://example.com/new-image.jpg');
    });

    it('should update multiple fields at once', async () => {
      const updated = await PerformanceService.updatePerformance(
        performance.id,
        {
          name: 'Multi Update',
          venue: 'Multi Venue',
          city: 'Multi City',
          state: 'TX',
          country: 'Mexico',
          datePerformed: '2025-01-01',
          timePerformed: '21:00',
          imageUrl: 'http://example.com/multi.jpg',
        },
      );

      assert(updated);
      expect(updated.name).toBe('Multi Update');
      expect(updated.venue).toBe('Multi Venue');
      expect(updated.city).toBe('Multi City');
      expect(updated.state).toBe('TX');
      expect(updated.country).toBe('Mexico');
      expect(updated.datePerformed).toBe('2025-01-01');
      expect(updated.timePerformed).toBe('21:00:00');
      expect(updated.imageUrl).toBe('http://example.com/multi.jpg');
      expect(updated.seenBy).toHaveLength(2);
    });

    describe('seenBy updates', () => {
      let perfWithReviews: CompletePerformance;

      beforeEach(async () => {
        // Create a fresh performance with seenBy and set review/rating values
        perfWithReviews = await PerformanceService.createPerformance({
          name: 'Review Test',
          city: 'NYC',
          state: 'NY',
          country: 'USA',
          datePerformed: '2024-06-01',
          seenBy: [user1.id, user2.id],
        });

        // Directly update seen records to add review and rating

        // Update user1's seen record with review and rating
        await testDb
          .update(schema.seen)
          .set({ review: 'Great show!', rating: '2a' })
          .where(
            and(
              eq(schema.seen.performanceId, perfWithReviews.id),
              eq(schema.seen.userId, user1.id),
            ),
          );

        // Update user2's seen record with review and rating
        await testDb
          .update(schema.seen)
          .set({ review: 'Meh', rating: '4' })
          .where(
            and(
              eq(schema.seen.performanceId, perfWithReviews.id),
              eq(schema.seen.userId, user2.id),
            ),
          );
      });

      it('should clear all seenBy when empty array is provided', async () => {
        const updated = await PerformanceService.updatePerformance(
          perfWithReviews.id,
          { seenBy: [] },
        );

        assert(updated);
        expect(updated.seenBy).toEqual([]);
        expect(updated.name).toBe('Review Test');

        // Verify seen records are deleted from database
        const remainingSeen = await testDb
          .select()
          .from(schema.seen)
          .where(eq(schema.seen.performanceId, perfWithReviews.id));
        expect(remainingSeen).toHaveLength(0);
      });

      it('should update seenBy when user1 was already present (add user2)', async () => {
        const updated = await PerformanceService.updatePerformance(
          perfWithReviews.id,
          { seenBy: [user1.id, user2.id] }, // user1 already there, user2 already there
        );

        assert(updated);
        expect(updated.seenBy).toHaveLength(2);
        expect(updated.seenBy.map((s) => s.userId).sort()).toEqual(
          [user1.id, user2.id].sort(),
        );

        // Verify review and rating persist for existing users
        const seen1 = updated.seenBy.find((s) => s.userId === user1.id);
        const seen2 = updated.seenBy.find((s) => s.userId === user2.id);
        expect(seen1?.review).toBe('Great show!');
        expect(seen1?.rating).toBe('2a');
        expect(seen2?.review).toBe('Meh');
        expect(seen2?.rating).toBe('4');
      });

      it('should update seenBy when replacing user2 with user3', async () => {
        const updated = await PerformanceService.updatePerformance(
          perfWithReviews.id,
          { seenBy: [user1.id, user3.id] }, // was [user1, user2], now [user1, user3]
        );

        assert(updated);
        expect(updated.seenBy).toHaveLength(2);
        expect(updated.seenBy.map((s) => s.userId).sort()).toEqual(
          [user1.id, user3.id].sort(),
        );

        // Verify user1's review/rating persists
        const seen1 = updated.seenBy.find((s) => s.userId === user1.id);
        expect(seen1?.review).toBe('Great show!');
        expect(seen1?.rating).toBe('2a');

        // Verify user3 has no review/rating (new entry)
        const seen3 = updated.seenBy.find((s) => s.userId === user3.id);
        expect(seen3?.review).toBeNull();
        expect(seen3?.rating).toBeNull();

        // Verify user2's seen record is deleted

        const user2Seen = await testDb
          .select()
          .from(schema.seen)
          .where(
            and(
              eq(schema.seen.performanceId, perfWithReviews.id),
              eq(schema.seen.userId, user2.id),
            ),
          );
        expect(user2Seen).toHaveLength(0);
      });

      it('should update seenBy when changing from [user1] to [user2]', async () => {
        // Create a performance with only user1
        const perfSingle = await PerformanceService.createPerformance({
          name: 'Single User',
          city: 'NYC',
          state: 'NY',
          country: 'USA',
          datePerformed: '2024-07-01',
          seenBy: [user1.id],
        });

        // Set review/rating for user1
        await testDb
          .update(schema.seen)
          .set({ review: 'Amazing!', rating: '1' })
          .where(
            and(
              eq(schema.seen.performanceId, perfSingle.id),
              eq(schema.seen.userId, user1.id),
            ),
          );

        // Update to only user2
        const updated = await PerformanceService.updatePerformance(
          perfSingle.id,
          {
            seenBy: [user2.id],
          },
        );

        assert(updated);
        expect(updated.seenBy).toHaveLength(1);
        expect(updated.seenBy[0].userId).toBe(user2.id);
        expect(updated.seenBy[0].review).toBeNull();
        expect(updated.seenBy[0].rating).toBeNull();

        // Verify user1's seen record is deleted

        const user1Seen = await testDb
          .select()
          .from(schema.seen)
          .where(
            and(
              eq(schema.seen.performanceId, perfSingle.id),
              eq(schema.seen.userId, user1.id),
            ),
          );
        expect(user1Seen).toHaveLength(0);
      });

      it('should preserve review and rating for users that persist in seenBy', async () => {
        const updated = await PerformanceService.updatePerformance(
          perfWithReviews.id,
          { seenBy: [user1.id, user2.id] }, // same users, should preserve reviews
        );

        assert(updated);
        expect(updated.seenBy).toHaveLength(2);

        const seen1 = updated.seenBy.find((s) => s.userId === user1.id);
        const seen2 = updated.seenBy.find((s) => s.userId === user2.id);

        expect(seen1?.review).toBe('Great show!');
        expect(seen1?.rating).toBe('2a');
        expect(seen2?.review).toBe('Meh');
        expect(seen2?.rating).toBe('4');
      });

      it('should throw NotFoundError for non-existent user in seenBy', async () => {
        await expect(
          PerformanceService.updatePerformance(perfWithReviews.id, {
            seenBy: ['non-existent-user-id'],
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });

      it('should throw NotFoundError for non-existent user in seenBy with other field updates', async () => {
        await expect(
          PerformanceService.updatePerformance(perfWithReviews.id, {
            name: 'New Name',
            seenBy: ['non-existent-user-id'],
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });

      it('should throw NotFoundError for non-existent performance with seenBy', async () => {
        await expect(
          PerformanceService.updatePerformance('non-existent-id', {
            seenBy: [user1.id],
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });

      it('should throw NotFoundError for non-existent performance with seenBy and other field updates', async () => {
        await expect(
          PerformanceService.updatePerformance('non-existent-id', {
            name: 'New Name',
            seenBy: [user1.id],
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });

      it('should throw NotFoundError for non-existent performance without seenBy', async () => {
        await expect(
          PerformanceService.updatePerformance('non-existent-id', {
            name: 'New Name',
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });
  });

  describe('getPerformanceById', () => {
    it('should return the performance with all data including seenBy', async () => {
      const user1 = await UserService.createUser({
        username: 'seenuser2',
        email: 'seen2@example.com',
        firstName: 'Seen2',
        lastName: 'Zebra',
        password: 'password123',
      });
      const user2 = await UserService.createUser({
        username: 'seenuser3',
        email: 'seen3@example.com',
        firstName: 'Seen3',
        lastName: 'Alpha',
        password: 'password123',
      });

      const created = await PerformanceService.createPerformance({
        name: 'Macbeth',
        city: 'London',
        state: 'LN',
        country: 'UK',
        datePerformed: '2024-02-20',
        seenBy: [user1.id, user2.id],
      });

      const found = await PerformanceService.getPerformanceById(created.id);

      expect(found.id).toBe(created.id);
      expect(found.name).toBe('Macbeth');
      expect(found.seenBy).toHaveLength(2);
      expect(found.seenBy.map((s) => s.lastName)).toEqual(['Alpha', 'Zebra']);
      const seen1 = found.seenBy[0];
      const seen2 = found.seenBy[1];
      expect(seen1).toMatchObject({
        userId: user2.id,
        firstName: 'Seen3',
        lastName: 'Alpha',
        review: null,
        rating: null,
      });
      expect(seen2).toMatchObject({
        userId: user1.id,
        firstName: 'Seen2',
        lastName: 'Zebra',
        review: null,
        rating: null,
      });
    });

    it('should return empty seenBy for performance with no seen users', async () => {
      const created = await PerformanceService.createPerformance({
        name: 'Solo',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-05-01',
        seenBy: [],
      });

      const found = await PerformanceService.getPerformanceById(created.id);

      expect(found.id).toBe(created.id);
      expect(found.name).toBe('Solo');
      expect(found.seenBy).toEqual([]);
    });

    it('should throw NotFoundError for non-existent id', async () => {
      await expect(
        PerformanceService.getPerformanceById('nonexistent'),
      ).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  describe('getPerformances', () => {
    const performanceNames = [
      'Later',
      'NoTime',
      'HasTime',
      'LaterTime',
      'Earlier',
    ];

    beforeEach(async () => {
      const performanceDates = [
        '2024-03-01',
        '2024-02-15',
        '2024-02-15',
        '2024-02-15',
        '2024-01-01',
      ];
      const performanceTimes = [
        undefined,
        undefined,
        '19:30',
        '20:00',
        undefined,
      ];

      const user = await UserService.createUser({
        username: 'seenuser',
        email: 'seen@example.com',
        firstName: 'Seen',
        lastName: 'User',
        password: 'password123',
      });

      for (let i = 0; i < performanceNames.length; i++) {
        await PerformanceService.createPerformance({
          name: performanceNames[i],
          city: 'NYC',
          state: 'NY',
          country: 'USA',
          datePerformed: performanceDates[i],
          timePerformed: performanceTimes[i],
          seenBy: i === 2 ? [user.id] : [],
        });
      }
    });

    it('should return all performances ordered chronologically, most recent first', async () => {
      const perfs = await PerformanceService.getPerformances({});

      expect(perfs).toHaveLength(5);
      expect(perfs.map((p) => p.name)).toEqual(performanceNames);
      const hasTime = perfs.find((p) => p.name === 'HasTime');
      expect(hasTime?.seenBy).toHaveLength(1);
      expect(hasTime?.seenBy[0].firstName).toBe('Seen');
    });

    it('should respect limit and offset', async () => {
      const page1 = await PerformanceService.getPerformances({
        limit: 2,
        offset: 0,
      });
      expect(page1.map((p) => p.name)).toEqual(['Later', 'NoTime']);

      const page2 = await PerformanceService.getPerformances({
        limit: 2,
        offset: 2,
      });
      expect(page2.map((p) => p.name)).toEqual(['HasTime', 'LaterTime']);

      const page3 = await PerformanceService.getPerformances({
        limit: 2,
        offset: 4,
      });
      expect(page3.map((p) => p.name)).toEqual(['Earlier']);
    });
  });

  describe('deletePerformance', () => {
    it('should delete a performance by id', async () => {
      const created = await PerformanceService.createPerformance({
        name: 'ToDelete',
        city: 'New York',
        state: 'NY',
        country: 'USA',
        level: 'Broadway',
        datePerformed: '2024-05-01',
        seenBy: [],
      });

      await PerformanceService.deletePerformance(created.id);

      await expect(
        PerformanceService.getPerformanceById(created.id),
      ).rejects.toBeInstanceOf(NotFoundError);
    });

    it('should delete related seenBy references', async () => {
      const user1 = await UserService.createUser({
        username: 'seenuser',
        email: 'seen@example.com',
        firstName: 'Seen',
        lastName: 'User',
        password: 'password123',
      });
      const user2 = await UserService.createUser({
        username: 'seenuser2',
        email: 'seen2@example.com',
        firstName: 'Seen2',
        lastName: 'User2',
        password: 'password123',
      });

      const perf = await PerformanceService.createPerformance({
        name: 'Hamlet',
        venue: 'Globe',
        city: 'London',
        state: 'LN',
        country: 'UK',
        level: 'Broadway',
        datePerformed: '2024-01-15',
        timePerformed: '19:30',
        seenBy: [user1.id, user2.id],
      });

      // Validate the data is in the db before the delete
      const perfBefore = await testDb
        .select({ id: schema.performances.id })
        .from(schema.performances)
        .where(eq(schema.performances.id, perf.id));
      expect(perfBefore).toHaveLength(1);

      const seenByBefore = await testDb
        .select({ id: schema.seen.id })
        .from(schema.seen)
        .where(eq(schema.seen.performanceId, perf.id));
      expect(seenByBefore).toHaveLength(2);

      await PerformanceService.deletePerformance(perf.id);

      // Verify the data was removed from all tables
      const perfAfter = await testDb
        .select({ id: schema.performances.id })
        .from(schema.performances)
        .where(eq(schema.performances.id, perf.id));
      expect(perfAfter).toHaveLength(0);

      const seenByAfter = await testDb
        .select({ id: schema.seen.id })
        .from(schema.seen)
        .where(eq(schema.seen.performanceId, perf.id));
      expect(seenByAfter).toHaveLength(0);
    });

    it('should delete the cast, and only the people left without a cast', async () => {
      const performanceData = {
        name: 'Hamlet',
        city: 'New York',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-01-15',
        seenBy: [],
      };
      const toDelete =
        await PerformanceService.createPerformance(performanceData);
      const toKeep =
        await PerformanceService.createPerformance(performanceData);

      const toRole = (nameAsBilled: string) => ({
        nameAsBilled,
        role: 'Role',
        isUnderstudy: false,
        performed: null,
      });
      const { castMembers } = await CastService.saveCast({
        performanceId: toDelete.id,
        members: [
          { nameAsBilled: 'In Both Shows' },
          { nameAsBilled: 'In Deleted Show' },
        ],
        roles: [toRole('In Both Shows'), toRole('In Deleted Show')],
      });
      const sharedPersonId = castMembers[0].personId;
      const kept = await CastService.saveCast({
        performanceId: toKeep.id,
        members: [{ nameAsBilled: 'In Both Shows', personId: sharedPersonId }],
        roles: [toRole('In Both Shows')],
      });

      await PerformanceService.deletePerformance(toDelete.id);

      const credits = await testDb
        .select({ id: schema.castCredits.id })
        .from(schema.castCredits);
      expect(credits).toEqual([{ id: kept.castList[0].id }]);

      const members = await testDb
        .select({ id: schema.castMembers.id })
        .from(schema.castMembers);
      expect(members).toEqual([{ id: kept.castMembers[0].id }]);

      const people = await testDb
        .select({ id: schema.people.id })
        .from(schema.people);
      expect(people).toEqual([{ id: sharedPersonId }]);
    });
  });
});
