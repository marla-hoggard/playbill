import { PERFORMANCE_LEVELS, PERFORMANCE_RATINGS } from '@/types/constants';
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
    level: performanceLevel().notNull().default('Other'),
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

/** A single record per person per performance, holding their name, headshot, and bio */
export const castMembers = pgTable(
  'cast_members',
  {
    id: text('id').primaryKey(),
    performanceId: text('performance_id')
      .notNull()
      .references(() => performances.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    nameAsBilled: text('name_as_billed').notNull(),
    headshotUrl: text('headshot_url'),
    bio: text('bio'),
    // The order the members were listed in, which is all there is to go by until they have roles.
    // The order of the cast list itself is each role's billingOrder
    position: integer('position').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex('cast_members_performance_person_unique').on(
      t.performanceId,
      t.personId,
    ),
    // Roles, headshots and bios are matched to members by name, so a name can't be ambiguous
    uniqueIndex('cast_members_performance_name_lower_unique').on(
      t.performanceId,
      sql`lower(${t.nameAsBilled})`,
    ),
    index('cast_members_person_idx').on(t.personId),
    index('cast_members_name_trgm_idx').using(
      'gin',
      t.nameAsBilled.op('gin_trgm_ops'),
    ),
  ],
);

/** One role in a performance's cast list. Someone with several roles has a credit for each. */
export const castCredits = pgTable(
  'cast_credits',
  {
    id: text('id').primaryKey(),
    castMemberId: text('cast_member_id')
      .notNull()
      .references(() => castMembers.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    billingOrder: integer('billing_order').notNull().default(0),
    isUnderstudy: boolean('is_understudy').notNull().default(false),
    performed: boolean('performed'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('cast_credits_cast_member_idx').on(t.castMemberId)],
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
