import { describe, it, expect } from 'vitest';
import { sql } from 'drizzle-orm';
import { getTestDb } from './utils/db';
import {
  createTestUser,
  createTestPerformance,
  createTestPerson,
  createTestCastCredit,
  createTestSeen,
} from './utils/fixtures';

const testDb = getTestDb();

describe('Test Infrastructure', () => {
  it('should have testDb available', () => {
    expect(testDb).toBeDefined();
  });

  it('should create test user fixture', () => {
    const user = createTestUser();
    expect(user.id).toBeDefined();
    expect(user.username).toMatch(/^user_/);
    expect(user.email).toMatch(/@example\.com$/);
  });

  it('should create test performance fixture', () => {
    const perf = createTestPerformance();
    expect(perf.id).toBeDefined();
    expect(perf.name).toMatch(/^Test Performance /);
    expect(perf.city).toBe('Durham');
    expect(perf.state).toBe('NC');
    expect(perf.country).toBe('USA');
  });

  it('should create test person fixture', () => {
    const person = createTestPerson();
    expect(person.id).toBeDefined();
    expect(person.canonicalName).toMatch(/^Test Person /);
  });

  it('should create test cast credit fixture', () => {
    const perfId = 'perf123';
    const personId = 'person123';
    const credit = createTestCastCredit(perfId, personId);
    expect(credit.id).toBeDefined();
    expect(credit.performanceId).toBe(perfId);
    expect(credit.personId).toBe(personId);
  });

  it('should create test seen fixture', () => {
    const userId = 'user123';
    const perfId = 'perf123';
    const seen = createTestSeen(userId, perfId);
    expect(seen.id).toBeDefined();
    expect(seen.userId).toBe(userId);
    expect(seen.performanceId).toBe(perfId);
  });
});

describe('Database Connection', () => {
  it('should be able to query the database', async () => {
    const result = await testDb.execute<{ test: number }>(
      sql`SELECT 1 as test`,
    );
    expect(result.rows[0]?.test).toBe(1);
  });

  it('should have all tables created from migrations', async () => {
    const result = await testDb.execute<{ table_name: string }>(sql`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public'
    `);
    const tables = result.rows.map((r) => r.table_name);
    expect(tables).toContain('users');
    expect(tables).toContain('performances');
    expect(tables).toContain('people');
    expect(tables).toContain('cast_credits');
    expect(tables).toContain('seen');
  });
});
