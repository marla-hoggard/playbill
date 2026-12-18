import * as schema from '@/server/db/schema';
import {
  CompletePerformance,
  DbPerformance,
  DbSeen,
} from '@/types/performance';
import { DbUser } from '@/types/user';
import { DbOrTx, Tx } from '@/server/db/client';
import { eq, asc, desc, notExists, sql } from 'drizzle-orm';
import sortBy from 'lodash/sortBy';
import { NotFoundError } from '@/server/errors';
import { DbCastCredit, DbCastMember } from '@/types/cast';

type ColumnSelection<T> = Partial<Record<keyof T, boolean>>;

export const performanceSelectColumns = {
  id: true,
  name: true,
  venue: true,
  city: true,
  state: true,
  country: true,
  level: true,
  datePerformed: true,
  timePerformed: true,
  imageUrl: true,
} as const satisfies ColumnSelection<DbPerformance>;

export const seenSelectColumns = {
  userId: true,
  review: true,
  rating: true,
} as const satisfies ColumnSelection<DbSeen>;

export const userSelectColumns = {
  id: true,
  firstName: true,
  lastName: true,
} as const satisfies ColumnSelection<DbUser>;

export const castMemberSelectColumns = {
  id: true,
  personId: true,
  nameAsBilled: true,
  headshotUrl: true,
  headshotSource: true,
  bio: true,
} as const satisfies ColumnSelection<DbCastMember>;

export const castCreditSelectColumns = {
  id: true,
  castMemberId: true,
  role: true,
  isUnderstudy: true,
  performed: true,
} as const satisfies ColumnSelection<DbCastCredit>;

/**
 * The order for every list of performances: most recent date first, but chronological within a day,
 * so a matinee comes before the evening show. Unknown times come first, and id breaks any ties.
 *
 * Takes the columns as an argument because relational queries alias the table.
 */
export function performanceOrderBy(
  columns: Pick<
    typeof schema.performances,
    'datePerformed' | 'timePerformed' | 'id'
  >,
) {
  return [
    desc(columns.datePerformed),
    sql`${columns.timePerformed} ASC NULLS FIRST`,
    asc(columns.id),
  ];
}

/**
 * Alphabetical by last name, then by full name, with id breaking any ties.
 *
 * Only the full name is stored, so the last name is a best guess: the last word, ignoring suffixes
 * like "Jr." and "III". Surnames with a space are filed under their last word ("de la Cruz" under C).
 *
 * The ICU collation ignores case and sorts accented letters with their base letter. It's explicit
 * because the default collation depends on how each database was created.
 */
export function performerOrderBy(
  columns: Pick<typeof schema.people, 'canonicalName' | 'id'>,
) {
  const withoutSuffix = sql`regexp_replace(trim(${columns.canonicalName}), ',?[[:space:]]+(jr|sr|ii|iii|iv)[.]?$', '', 'i')`;
  return [
    sql`substring(${withoutSuffix} from '[^[:space:]]+$') collate "en-x-icu"`,
    sql`${columns.canonicalName} collate "en-x-icu"`,
    asc(columns.id),
  ];
}

/**
 * Deletes every person who isn't in any cast, not just those affected by the current change.
 * A person only exists to link cast members together, so call this in the same transaction as
 * any change that can remove members or reassign them to someone else.
 */
export async function deleteOrphanedPeople(tx: Tx): Promise<void> {
  await tx
    .delete(schema.people)
    .where(
      notExists(
        tx
          .select({ id: schema.castMembers.id })
          .from(schema.castMembers)
          .where(eq(schema.castMembers.personId, schema.people.id)),
      ),
    );
}

export async function fetchCompletePerformance(
  dbOrTx: DbOrTx,
  id: string,
): Promise<CompletePerformance> {
  const performance = await dbOrTx.query.performances.findFirst({
    where: eq(schema.performances.id, id),
    columns: performanceSelectColumns,
    with: {
      seen: {
        columns: seenSelectColumns,
        with: {
          user: {
            columns: userSelectColumns,
          },
        },
      },
      castMembers: {
        columns: castMemberSelectColumns,
        orderBy: (m) => [asc(m.position), asc(m.id)],
        with: {
          castCredits: {
            columns: { ...castCreditSelectColumns, billingOrder: true },
          },
        },
      },
    },
  });

  if (!performance) {
    throw new NotFoundError({
      resourceName: 'Performance',
      data: { id },
    });
  }

  const { seen, castMembers, ...performanceFields } = performance;

  return {
    ...performanceFields,
    seenBy: sortBy(seen, ['user.lastName', 'user.firstName']).map((s) => ({
      userId: s.user.id,
      firstName: s.user.firstName,
      lastName: s.user.lastName,
      review: s.review,
      rating: s.rating,
    })),
    castMembers: castMembers.map(
      ({ castCredits: _castCredits, ...memberFields }) => memberFields,
    ),
    // Sorted here because one person's roles can be scattered throughout the cast list
    castList: sortBy(
      castMembers.flatMap(
        // id here is the cast member id, which is also included as credits.castMemberId, so we don't need to include it twice
        // then, build up a full member+credit row for each credit, and sort by billing order to create the full cast list
        ({ id: _id, castCredits: credits, ...memberFields }) =>
          credits.map((credit) => ({ ...memberFields, ...credit })),
      ),
      'billingOrder',
    ).map(({ billingOrder: _billingOrder, ...credit }) => credit),
  };
}
