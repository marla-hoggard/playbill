import { generateId } from '@/server/db/id';
import type { InferInsertModel } from 'drizzle-orm';
import type * as schema from '@/server/db/schema';

type UserInsert = InferInsertModel<typeof schema.users>;
type PerformanceInsert = InferInsertModel<typeof schema.performances>;
type PersonInsert = InferInsertModel<typeof schema.people>;
type CastMemberInsert = InferInsertModel<typeof schema.castMembers>;
type CastCreditInsert = InferInsertModel<typeof schema.castCredits>;
type SeenInsert = InferInsertModel<typeof schema.seen>;

export function createTestUser(
  overrides: Partial<UserInsert> = {},
): UserInsert {
  return {
    id: generateId(),
    username: `user_${generateId(6)}`,
    email: `user_${generateId(6)}@example.com`,
    firstName: 'Test',
    lastName: `User ${generateId(4)}`,
    passwordHash: '$2b$10$hashedpassword',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

export function createTestPerformance(
  overrides: Partial<PerformanceInsert> = {},
): PerformanceInsert {
  return {
    id: generateId(),
    name: `Test Performance ${generateId(4)}`,
    venue: 'Test Venue',
    city: 'Durham',
    state: 'NC',
    country: 'USA',
    datePerformed: '2024-01-15',
    timePerformed: '19:30',
    imageUrl: null,
    createdAt: new Date(),
    ...overrides,
  };
}

export function createTestPerson(
  overrides: Partial<PersonInsert> = {},
): PersonInsert {
  return {
    id: generateId(),
    canonicalName: `Test Person ${generateId(4)}`,
    createdAt: new Date(),
    ...overrides,
  };
}

export function createTestCastMember(
  performanceId: string,
  personId: string,
  overrides: Partial<CastMemberInsert> = {},
): CastMemberInsert {
  return {
    id: generateId(),
    performanceId,
    personId,
    nameAsBilled: `Actor ${generateId(4)}`,
    headshotUrl: null,
    bio: null,
    position: 0,
    createdAt: new Date(),
    ...overrides,
  };
}

export function createTestCastCredit(
  castMemberId: string,
  overrides: Partial<CastCreditInsert> = {},
): CastCreditInsert {
  return {
    id: generateId(),
    castMemberId,
    role: 'Test Role',
    billingOrder: 0,
    isUnderstudy: false,
    performed: true,
    createdAt: new Date(),
    ...overrides,
  };
}

export function createTestSeen(
  userId: string,
  performanceId: string,
  overrides: Partial<SeenInsert> = {},
): SeenInsert {
  return {
    id: generateId(),
    userId,
    performanceId,
    review: null,
    rating: null,
    createdAt: new Date(),
    ...overrides,
  };
}
