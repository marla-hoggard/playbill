import { describe, it, expect, beforeEach } from 'vitest';
import { getTestDb } from '@/tests/utils/db';
import { insertTestUser } from '@/tests/utils/fixtures';
import { createPerformanceService } from '@/server/services/performance.service';
import { createCastService } from '@/server/services/cast.service';
import { fetchCompletePerformance } from '@/server/services/utils';
import * as schema from '@/server/db/schema';
import { eq, and } from 'drizzle-orm';
import assert from 'assert';
import { NotFoundError } from '../errors';
import { User } from '@/types/user';
import { CompletePerformance } from '@/types/performance';

const testDb = getTestDb();
const PerformanceService = createPerformanceService(testDb);
const CastService = createCastService(testDb);

describe('fetchCompletePerformance', () => {
  let user1: User;
  let user2: User;
  let performance: CompletePerformance;

  beforeEach(async () => {
    user1 = await insertTestUser(testDb, {
      username: 'user1',
      email: 'user1@example.com',
      firstName: 'User',
      lastName: 'One',
    });
    user2 = await insertTestUser(testDb, {
      username: 'user2',
      email: 'user2@example.com',
      firstName: 'User',
      lastName: 'Two',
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
      seenBy: [user1.id, user2.id],
    });
  });

  describe('returns correct performance fields', () => {
    it('should return all performance fields with correct values', async () => {
      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.id).toBe(performance.id);
      expect(result.name).toBe('Hamlet');
      expect(result.venue).toBe('Globe Theatre');
      expect(result.city).toBe('London');
      expect(result.state).toBe('LN');
      expect(result.country).toBe('UK');
      expect(result.level).toBe('Broadway');
      expect(result.datePerformed).toBe('2024-01-15');
      expect(result.timePerformed).toBe('19:30:00');
    });

    it('should not include createdAt field', async () => {
      const result = await fetchCompletePerformance(testDb, performance.id);
      expect('createdAt' in result).toBe(false);
    });

    it('should throw NotFoundError for non-existent performance', async () => {
      await expect(fetchCompletePerformance(testDb, 'non-existent-id')).rejects.toBeInstanceOf(
        NotFoundError,
      );
    });
  });

  describe('seenBy list ordering and data', () => {
    it('should return seenBy sorted by lastName then firstName ascending', async () => {
      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.seenBy).toHaveLength(2);
      expect(result.seenBy.map((s) => s.lastName)).toEqual(['One', 'Two']);
      expect(result.seenBy.map((s) => s.firstName)).toEqual(['User', 'User']);
    });

    it('should return correct user data for each seenBy entry', async () => {
      const result = await fetchCompletePerformance(testDb, performance.id);

      const seen1 = result.seenBy.find((s) => s.userId === user1.id);
      const seen2 = result.seenBy.find((s) => s.userId === user2.id);

      assert(seen1);
      assert(seen2);

      expect(seen1).toMatchObject({
        userId: user1.id,
        firstName: 'User',
        lastName: 'One',
        review: null,
        rating: null,
      });
      expect(seen2).toMatchObject({
        userId: user2.id,
        firstName: 'User',
        lastName: 'Two',
        review: null,
        rating: null,
      });
    });

    it('should return review and rating when present', async () => {
      await testDb
        .update(schema.seen)
        .set({ review: 'Great show!', rating: '2a' })
        .where(
          and(eq(schema.seen.performanceId, performance.id), eq(schema.seen.userId, user1.id)),
        );

      const result = await fetchCompletePerformance(testDb, performance.id);

      const seen1 = result.seenBy.find((s) => s.userId === user1.id);
      const seen2 = result.seenBy.find((s) => s.userId === user2.id);

      assert(seen1);
      expect(seen1.review).toBe('Great show!');
      expect(seen1.rating).toBe('2a');
      assert(seen2);
      expect(seen2.review).toBeNull();
      expect(seen2.rating).toBeNull();
    });

    it('should return empty seenBy for performance with no seen users', async () => {
      const emptyPerf = await PerformanceService.createPerformance({
        name: 'Solo Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-05-01',
        seenBy: [],
      });

      const result = await fetchCompletePerformance(testDb, emptyPerf.id);

      expect(result.seenBy).toEqual([]);
    });
  });

  describe('castList ordering and data', () => {
    it('should return castList sorted by billingOrder ascending', async () => {
      await CastService.saveCast({
        performanceId: performance.id,
        members: [
          { nameAsBilled: 'Actor Three', bio: 'Bio C', headshotUrl: 'http://example.com/c.jpg' },
          { nameAsBilled: 'Actor One', bio: 'Bio A', headshotUrl: 'http://example.com/a.jpg' },
          { nameAsBilled: 'Actor Two', bio: 'Bio B', headshotUrl: null },
        ],
        roles: [
          { nameAsBilled: 'Actor Three', role: 'Role C', isUnderstudy: false, performed: true },
          { nameAsBilled: 'Actor One', role: 'Role A', isUnderstudy: true, performed: false },
          { nameAsBilled: 'Actor Two', role: 'Role B', isUnderstudy: false, performed: null },
        ],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.castList).toHaveLength(3);
      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'Actor Three',
        'Actor One',
        'Actor Two',
      ]);
    });

    it('should return correct cast credit data without performanceId, billingOrder, createdAt', async () => {
      await CastService.saveCast({
        performanceId: performance.id,
        members: [
          {
            nameAsBilled: 'Test Actor',
            bio: 'Test Bio',
            headshotUrl: 'http://example.com/headshot.jpg',
          },
        ],
        roles: [
          { nameAsBilled: 'Test Actor', role: 'Test Role', isUnderstudy: true, performed: true },
        ],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.castList).toHaveLength(1);
      const credit = result.castList[0];

      expect(credit.id).toBeDefined();
      expect(credit.nameAsBilled).toBe('Test Actor');
      expect(credit.role).toBe('Test Role');
      expect(credit.personId).toBeDefined();
      expect(credit.bio).toBe('Test Bio');
      expect(credit.isUnderstudy).toBe(true);
      expect(credit.performed).toBe(true);
      expect(credit.headshotUrl).toBe('http://example.com/headshot.jpg');

      expect(credit.castMemberId).toBe(result.castMembers[0].id);

      expect('performanceId' in credit).toBe(false);
      expect('billingOrder' in credit).toBe(false);
      expect('createdAt' in credit).toBe(false);
    });

    it('should handle nullable fields correctly (bio, performed, headshotUrl)', async () => {
      await CastService.saveCast({
        performanceId: performance.id,
        members: [{ nameAsBilled: 'Minimal Actor' }],
        roles: [
          {
            nameAsBilled: 'Minimal Actor',
            role: 'Minimal Role',
            isUnderstudy: false,
            performed: null,
          },
        ],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.castList).toHaveLength(1);
      const credit = result.castList[0];

      expect(credit.bio).toBeNull();
      expect(credit.isUnderstudy).toBe(false);
      expect(credit.performed).toBeNull();
      expect(credit.headshotUrl).toBeNull();
    });

    it('should return empty castList for performance with no cast', async () => {
      const emptyPerf = await PerformanceService.createPerformance({
        name: 'No Cast Show',
        city: 'NYC',
        state: 'NY',
        country: 'USA',
        datePerformed: '2024-05-01',
        seenBy: [],
      });

      const result = await fetchCompletePerformance(testDb, emptyPerf.id);

      expect(result.castList).toEqual([]);
    });
  });

  describe('castMembers', () => {
    it('should include members without roles, in the order they were listed', async () => {
      await CastService.saveCast({
        performanceId: performance.id,
        members: [
          { nameAsBilled: 'Zoe' },
          { nameAsBilled: 'Amy', bio: 'Amy bio', headshotUrl: 'amy.jpg' },
          { nameAsBilled: 'Max' },
        ],
        roles: [{ nameAsBilled: 'Max', role: 'Lead', isUnderstudy: false, performed: true }],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.castMembers.map((m) => m.nameAsBilled)).toEqual(['Zoe', 'Amy', 'Max']);
      // toEqual on the whole member also guards against leaking extra columns
      expect(result.castMembers[1]).toEqual({
        id: expect.any(String),
        personId: expect.any(String),
        nameAsBilled: 'Amy',
        bio: 'Amy bio',
        headshotUrl: 'amy.jpg',
        headshotSource: null,
      });
      expect(result.castList.map((c) => c.nameAsBilled)).toEqual(['Max']);
    });

    it('should keep billing order when one person’s roles are scattered', async () => {
      const toRole = (nameAsBilled: string, role: string) => ({
        nameAsBilled,
        role,
        isUnderstudy: false,
        performed: true,
      });
      await CastService.saveCast({
        performanceId: performance.id,
        members: [{ nameAsBilled: 'A' }, { nameAsBilled: 'B' }],
        roles: [toRole('B', '1'), toRole('A', '2'), toRole('B', '3')],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.castList.map((c) => [c.nameAsBilled, c.role])).toEqual([
        ['B', '1'],
        ['A', '2'],
        ['B', '3'],
      ]);
    });
  });

  describe('combined data', () => {
    it('should return complete performance with seenBy and castList', async () => {
      await CastService.saveCast({
        performanceId: performance.id,
        members: [
          {
            nameAsBilled: 'Lead Actor',
            bio: 'Lead bio',
            headshotUrl: 'http://example.com/lead.jpg',
          },
          {
            nameAsBilled: 'Supporting Actor',
            bio: 'Supporting bio',
            headshotUrl: 'http://example.com/supporting.jpg',
          },
        ],
        roles: [
          { nameAsBilled: 'Lead Actor', role: 'Hamlet', isUnderstudy: false, performed: true },
          {
            nameAsBilled: 'Supporting Actor',
            role: 'Claudius',
            isUnderstudy: false,
            performed: true,
          },
        ],
      });

      const result = await fetchCompletePerformance(testDb, performance.id);

      expect(result.id).toBe(performance.id);
      expect(result.name).toBe('Hamlet');
      expect(result.seenBy).toHaveLength(2);
      expect(result.castList).toHaveLength(2);

      expect(result.seenBy.map((s) => s.lastName)).toEqual(['One', 'Two']);
      expect(result.castList.map((c) => c.nameAsBilled)).toEqual([
        'Lead Actor',
        'Supporting Actor',
      ]);
    });
  });
});
