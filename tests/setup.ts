import { beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, TestDb } from './utils/db';

let testDb: TestDb | null = null;

beforeAll(async () => {
  testDb = await createTestDb();
}, 180000);

afterAll(async () => {
  if (testDb) {
    await testDb.cleanup();
  }
}, 60000);

beforeEach(async () => {
  if (testDb) {
    await testDb.truncate();
  }
});

afterEach(() => {
  vi.clearAllMocks();
});

export { testDb };