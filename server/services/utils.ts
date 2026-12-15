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
import { DbCastCredit } from '@/types/cast';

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

export const castCreditSelectColumns = {
  id: true,
  nameAsBilled: true,
  role: true,
  personId: true,
  bio: true,
  isUnderstudy: true,
  performed: true,
  headshotUrl: true,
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
 * Deletes every person with no cast credits, not just those affected by the current change.
 * A person only exists to link credits together, so call this in the same transaction as
 * any change that can remove credits or reassign them to someone else.
 */
export async function deleteOrphanedPeople(tx: Tx): Promise<void> {
  await tx
    .delete(schema.people)
    .where(
      notExists(
        tx
          .select({ id: schema.castCredits.id })
          .from(schema.castCredits)
          .where(eq(schema.castCredits.personId, schema.people.id)),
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
      castCredits: {
        columns: castCreditSelectColumns,
        orderBy: [asc(schema.castCredits.billingOrder)],
      },
    },
  });

  if (!performance) {
    throw new NotFoundError({
      resourceName: 'Performance',
      data: { id },
    });
  }

  const { seen, castCredits, ...performanceFields } = performance;

  return {
    ...performanceFields,
    seenBy: sortBy(seen, ['user.lastName', 'user.firstName']).map((s) => ({
      userId: s.user.id,
      firstName: s.user.firstName,
      lastName: s.user.lastName,
      review: s.review,
      rating: s.rating,
    })),
    castList: castCredits,
  };
}
