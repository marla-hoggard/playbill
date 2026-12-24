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
  jsonb,
  primaryKey,
} from 'drizzle-orm/pg-core';
import type { HeadshotSource } from '@/types/image';

export const performanceLevel = pgEnum('performance_level', PERFORMANCE_LEVELS);

export const performanceRating = pgEnum(
  'performance_rating',
  PERFORMANCE_RATINGS,
);

/*
 * The auth tables (users, sessions, accounts, verifications) follow the shape Better Auth expects
 * (see server/auth/auth.ts). Better Auth checks this schema against its config when it starts:
 * the JS property names must match its field names. Passwords live in accounts, not users.
 */

export const users = pgTable(
  'users',
  {
    id: text('id').primaryKey(),
    /** Stored lowercase by Better Auth's username plugin, so it is unique case-insensitively */
    username: text('username').notNull().unique(),
    /** The username as the user typed it, for display */
    displayUsername: text('display_username').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    /** Full name, required by Better Auth. Derived from firstName + lastName, never set directly */
    name: text('name').notNull(),
    image: text('image'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [
    check('users_email_lowercase', sql`${t.email} = lower(${t.email})`), // enforces that all emails are lowercased
    check('users_username_lowercase', sql`${t.username} = lower(${t.username})`), // enforces case-insensitive uniqueness
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    /** The secret value in the session cookie */
    token: text('token').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/** One row per way a user can sign in: providerId 'credential' holds the password hash */
export const accounts = pgTable(
  'accounts',
  {
    id: text('id').primaryKey(),
    /** The user's id at the provider. For 'credential' this is the user's own id */
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
      withTimezone: true,
    }),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index('accounts_user_idx').on(t.userId)],
);

/** Short-lived tokens, such as for email verification and password reset */
export const verifications = pgTable(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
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

/**
 * Two people the user said are not the same person, so neither is suggested as a match for the
 * other again. Each pair is stored once, with the smaller id first.
 */
export const personDistinctions = pgTable(
  'person_distinctions',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    otherPersonId: text('other_person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.personId, t.otherPersonId] }),
    check(
      'person_distinctions_ordered',
      sql`${t.personId} < ${t.otherPersonId}`,
    ),
    // The primary key covers lookups by personId
    index('person_distinctions_other_person_idx').on(t.otherPersonId),
  ],
);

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
    // Where the headshot was cropped from, so it can be cropped again. Null when it wasn't
    // cropped from a page here, and cleared whenever the headshot is replaced some other way
    headshotSource: jsonb('headshot_source').$type<HeadshotSource>(),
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
    // Finds people by any word of a name they were billed as, ignoring accents. Postgres only uses
    // it for this exact expression, so queries must say `immutable_unaccent(name_as_billed)` too.
    // The function is created in migration 0009, since Drizzle doesn't manage functions.
    index('cast_members_name_unaccent_trgm_idx').using(
      'gin',
      sql`immutable_unaccent(${t.nameAsBilled}) gin_trgm_ops`,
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
