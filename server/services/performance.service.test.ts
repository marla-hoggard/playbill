import { describe, it, expect, beforeEach } from 'vitest';
import { UserService, PerformanceService } from '../../tests/setup';
import { NotFoundError } from '@/server/errors';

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
      'Earlier',
      'NoTime',
      'HasTime',
      'LaterTime',
      'Later',
    ];

    beforeEach(async () => {
      const performanceDates = [
        '2024-01-01',
        '2024-02-15',
        '2024-02-15',
        '2024-02-15',
        '2024-03-01',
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

    it('should return all performances ordered chronologically', async () => {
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
      expect(page1.map((p) => p.name)).toEqual(['Earlier', 'NoTime']);

      const page2 = await PerformanceService.getPerformances({
        limit: 2,
        offset: 2,
      });
      expect(page2.map((p) => p.name)).toEqual(['HasTime', 'LaterTime']);
    });
  });
});
