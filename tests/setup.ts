import { afterAll, beforeEach, inject } from 'vitest';
import { setDb } from '@/server/db/client';
import { initTestDb } from './utils/db';

const testDb = await initTestDb(inject('adminUrl'));

process.env.DATABASE_URL = testDb.url;
setDb(testDb.db);

beforeEach(() => testDb.truncate());
afterAll(() => testDb.close());
