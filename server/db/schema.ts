import { sql } from 'drizzle-orm';
import {
  pgTable,
  text,
  timestamp,
  date,
  time,
  integer,
  boolean,
  index,
  uniqueIndex,
  check,
  pgEnum,
} from 'drizzle-orm/pg-core';

export const PERFORMANCE_LEVELS = [
  'Broadway',
  'Off Broadway',
  'Broadway Tour',
  'Regional',
  'Community',
  'Friend or Family',
  'Other',
] as const;

export const PERFORMANCE_RATINGS = ['1', '2a', '2b', '3', '4', 'CATS'] as const;

export const performanceLevel = pgEnum('performance_level', PERFORMANCE_LEVELS);

export const performanceRating = pgEnum(
  'performance_rating',
  PERFORMANCE_RATINGS,
);

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    username: text('username').notNull(), // case insensitive unique, defined below
    email: text('email').notNull().unique(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    passwordHash: text('password_hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`), // enforces that all emails are lowercased
    uniqueIndex('users_username_lower_idx').on(sql`lower(${t.username})`), // enforces case-insensitive uniqueness
  ],
);

export const performances = pgTable(
  'performances',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    venue: text('venue'),
    city: text('city').notNull(),
    state: text('state').notNull(),
    country: text('country').notNull(),
    level: performanceLevel().default('Other'),
    datePerformed: date('date_performed').notNull(),
    timePerformed: time('time_performed'),
    imageUrl: text('image_url'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('performances_date_performed_idx').on(t.datePerformed),
    index('performances_name_idx').on(t.name),
  ],
);

export const people = pgTable('people', {
  id: text('id').primaryKey(),
  canonicalName: text('canonical_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export const castCredits = pgTable(
  'cast_credits',
  {
    id: text('id').primaryKey(),
    performanceId: text('performance_id')
      .notNull()
      .references(() => performances.id, { onDelete: 'cascade' }),
    nameAsBilled: text('name_as_billed').notNull(),
    role: text('role').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    billingOrder: integer('billing_order').notNull().default(0),
    bio: text('bio'),
    isUnderstudy: boolean('is_understudy').notNull().default(false),
    performed: boolean('performed'),
    headshotUrl: text('headshot_url'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('cast_credits_person_performance_idx').on(
      t.personId,
      t.performanceId,
    ),
    index('cast_credits_performance_idx').on(t.performanceId),
    index('cast_credits_name_trgm_idx').using(
      'gin',
      t.nameAsBilled.op('gin_trgm_ops'),
    ),
  ],
);

export const seen = pgTable(
  'seen',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    performanceId: text('performance_id')
      .notNull()
      .references(() => performances.id, { onDelete: 'cascade' }),
    review: text('review'),
    rating: performanceRating('rating'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('seen_user_performance_unique').on(t.userId, t.performanceId),
  ],
);
