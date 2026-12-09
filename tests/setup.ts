import { beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, TestDb } from './utils/db';
import { createUserService } from '@/server/services/user.service';

let testDb: TestDb | null = null;
let UserService: ReturnType<typeof createUserService>;

beforeAll(async () => {
  testDb = await createTestDb();
  UserService = createUserService(testDb.db);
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

export { testDb, UserService };
