import * as schema from '@/server/db/schema';
import { getDb, type Db, type Tx } from '@/server/db/client';
import { CompletePerformance } from '@/types/performance';
import {
  DbCastCredit,
  DbCastMember,
  ImportCastMembersPayload,
  ImportCastRolesPayload,
  SaveCastPayload,
  ZImportCastMembersPayload,
  ZImportCastRolesPayload,
  ZSaveCastPayload,
} from '@/types/cast';
import {
  type FindPossibleMatchesPayload,
  type MatchAppearance,
  type NameMatches,
  Performer,
  type PersonMatch,
  PerformerSummary,
  ZFindPossibleMatchesPayload,
} from '@/types/people';
import {
  compareNameMatches,
  findByName,
  getNameKey,
  getSearchWords,
  matchNames,
  type NameComparison,
} from '@/lib/match-names';
import { formatDate } from '@/lib/format';
import { generateId } from '../db/id';
import { classifyDbError } from '../db/errors';
import { DuplicateResourceError, NotFoundError } from '../errors';
import { and, eq, asc, exists, inArray, or, sql } from 'drizzle-orm';
import groupBy from 'lodash/groupBy';
import keyBy from 'lodash/keyBy';
import {
  deleteOrphanedPeople,
  fetchCompletePerformance,
  performanceOrderBy,
  performerOrderBy,
} from '@/server/services/utils';

type CastMemberRow = Omit<DbCastMember, 'createdAt'>;
type CastCreditRow = Omit<DbCastCredit, 'createdAt'>;

/** More than one, better to check a few unlikely people than miss the right one */
const MAX_MATCHES_PER_NAME = 5;

/** Nothing is saved until every name is matched to a member or confirmed as new */
export type ImportCastResult =
  | { saved: true; performance: CompletePerformance }
  | { saved: false; unmatchedNames: string[] };

function createCastService(db: Db) {
  const service = {
    /** Replaces a performance's entire cast, updating the members and roles whose ids are included */
    async saveCast(data: SaveCastPayload): Promise<CompletePerformance> {
      const { performanceId, members, roles } = ZSaveCastPayload.parse(data);

      return db.transaction(async (tx) => {
        await lockPerformance(tx, performanceId);
        const existingMembers = await fetchMembers(tx, performanceId);
        const existingMembersById = keyBy(existingMembers, 'id');

        // Checked up front because `writeMembers` creates any people that don't exist
        await assertLinkedPeopleExist(tx, members);

        // Read before removing any members, which deletes their credits too. A credit can be moved
        // to another member in the same save that removes its old one.
        const existingCreditIds = await fetchCreditIds(tx, performanceId);

        const memberRows = members.map((member, position): CastMemberRow => {
          if (!member.id) {
            return createMemberRow({ ...member, performanceId, position });
          }
          const existing = existingMembersById[member.id];
          if (!existing) {
            throw new NotFoundError({
              message: 'Cast member not found for performance',
              data: { castMemberId: member.id, performanceId },
            });
          }
          // Undefined fields keep their old values, while null resets them
          return {
            ...existing,
            nameAsBilled: member.nameAsBilled,
            personId: member.personId ?? existing.personId,
            headshotUrl:
              member.headshotUrl === undefined
                ? existing.headshotUrl
                : member.headshotUrl,
            // Only describes the headshot it was saved with
            headshotSource:
              member.headshotUrl === undefined ||
              member.headshotUrl === existing.headshotUrl
                ? existing.headshotSource
                : null,
            bio: member.bio === undefined ? existing.bio : member.bio,
            position,
          };
        });
        const memberIdsByName = new Map(
          memberRows.map((m) => [getNameKey(m.nameAsBilled), m.id]),
        );

        const creditRows = roles.map((role, billingOrder): CastCreditRow => {
          if (role.id && !existingCreditIds.includes(role.id)) {
            throw new NotFoundError({
              message: 'Cast credit not found for performance',
              data: { creditId: role.id, performanceId },
            });
          }
          const castMemberId = memberIdsByName.get(
            getNameKey(role.nameAsBilled),
          );
          // The payload schema only allows names of submitted members
          if (!castMemberId) {
            throw new NotFoundError({
              resourceName: 'Cast member',
              data: { nameAsBilled: role.nameAsBilled },
            });
          }
          return {
            id: role.id ?? generateId(),
            castMemberId,
            role: role.role,
            billingOrder,
            isUnderstudy: role.isUnderstudy,
            performed: role.performed,
          };
        });

        const keptMemberIds = new Set(memberRows.map(({ id }) => id));
        const removedMemberIds = existingMembers
          .map(({ id }) => id)
          .filter((id) => !keptMemberIds.has(id));
        // Removed first, so that their name and person are free for another member to use
        if (removedMemberIds.length) {
          await tx
            .delete(schema.castMembers)
            .where(inArray(schema.castMembers.id, removedMemberIds));
        }
        const resolvePerson = await mergePeople(
          tx,
          memberRows.flatMap((row) => {
            const old = existingMembersById[row.id];
            return old && old.personId !== row.personId
              ? [{ from: old.personId, into: row.personId }]
              : [];
          }),
        );
        const mergedRows = memberRows.map((row) => ({
          ...row,
          personId: resolvePerson(row.personId),
        }));
        await writeMembers(tx, mergedRows, existingMembers);
        await writeCredits(tx, creditRows, existingCreditIds);
        await addDistinctions(
          tx,
          members.flatMap(({ rejectedPersonIds = [] }, i) =>
            rejectedPersonIds.map((rejected): [string, string] => [
              mergedRows[i].personId,
              resolvePerson(rejected),
            ]),
          ),
        );
        await deleteOrphanedPeople(tx);

        return fetchCompletePerformance(tx, performanceId);
      });
    },

    /**
     * Adds the people named on one page of a playbill, such as the headshots, to a cast that may
     * already have some of them. Fills in only what's provided, so pages can be added in any order.
     */
    async importCastMembers(
      data: ImportCastMembersPayload,
    ): Promise<ImportCastResult> {
      const { performanceId, members } = ZImportCastMembersPayload.parse(data);

      return db.transaction(async (tx) => {
        await lockPerformance(tx, performanceId);
        const existing = await fetchMembers(tx, performanceId);
        const { matches, cast, unmatchedNames } = matchOrCreateMembers(
          performanceId,
          members,
          existing,
        );
        if (unmatchedNames.length) return { saved: false, unmatchedNames };

        await assertLinkedPeopleExist(tx, members);
        const existingIds = new Set(existing.map(({ id }) => id));
        // New members were given their person when they were created
        const resolvePerson = await mergePeople(
          tx,
          members.flatMap(({ personId }, i) =>
            personId &&
            existingIds.has(matches[i].id) &&
            matches[i].personId !== personId
              ? [{ from: matches[i].personId, into: personId }]
              : [],
          ),
        );

        const details = new Map<
          string,
          Partial<Pick<CastMemberRow, 'headshotUrl' | 'headshotSource' | 'bio'>>
        >();
        members.forEach(({ headshotUrl, headshotSource, bio }, i) => {
          details.set(matches[i].id, {
            ...details.get(matches[i].id),
            // A new headshot replaces the old one's source, even when it has none of its own
            ...(headshotUrl && {
              headshotUrl,
              headshotSource: headshotSource ?? null,
            }),
            // Blank is saved as no bio, never as an empty one
            ...(bio !== undefined && { bio: bio || null }),
          });
        });
        await writeMembers(
          tx,
          cast.map((member) => ({
            ...member,
            ...details.get(member.id),
            personId: resolvePerson(member.personId),
          })),
          existing,
        );
        await addDistinctions(
          tx,
          members.flatMap(({ rejectedPersonIds = [] }, i) =>
            rejectedPersonIds.map((rejected): [string, string] => [
              resolvePerson(matches[i].personId),
              resolvePerson(rejected),
            ]),
          ),
        );
        await deleteOrphanedPeople(tx);

        return {
          saved: true,
          performance: await fetchCompletePerformance(tx, performanceId),
        };
      });
    },

    /**
     * Replaces every role in a performance with a newly read cast list. Never removes or changes
     * existing members, so the ones missing from the list are left without a role.
     */
    async importCastRoles(
      data: ImportCastRolesPayload,
    ): Promise<ImportCastResult> {
      const { performanceId, roles } = ZImportCastRolesPayload.parse(data);

      return db.transaction(async (tx) => {
        await lockPerformance(tx, performanceId);
        const existing = await fetchMembers(tx, performanceId);
        const { matches, cast, unmatchedNames } = matchOrCreateMembers(
          performanceId,
          roles,
          existing,
        );
        if (unmatchedNames.length) return { saved: false, unmatchedNames };

        await writeMembers(tx, cast, existing);
        await writeCredits(
          tx,
          roles.map(({ role, isUnderstudy, performed }, billingOrder) => ({
            id: generateId(),
            castMemberId: matches[billingOrder].id,
            role,
            billingOrder,
            isUnderstudy,
            performed,
          })),
          await fetchCreditIds(tx, performanceId),
        );

        return {
          saved: true,
          performance: await fetchCompletePerformance(tx, performanceId),
        };
      });
    },

    /** The names in a performance's cast, as billed, in the order they were added */
    async getCastNames(performanceId: string): Promise<string[]> {
      const performance = await db.query.performances.findFirst({
        where: eq(schema.performances.id, performanceId),
        columns: { id: true },
        with: {
          castMembers: {
            columns: { nameAsBilled: true },
            orderBy: (m) => [asc(m.position), asc(m.id)],
          },
        },
      });
      if (!performance) {
        throw new NotFoundError({
          resourceName: 'Performance',
          data: { id: performanceId },
        });
      }
      return performance.castMembers.map(({ nameAsBilled }) => nameAsBilled);
    },

    /**
     * Finds people in other performances who may be the person with each name, by every name
     * they've been billed as, for the user to link or mark as different. Anyone already in this
     * performance's cast is left out, and so is anyone marked as different from a name's `personId`.
     *
     * Postgres finds every saved name that shares a close word with a name (see `getSearchWords`),
     * and `matchNames` decides which of them may be the same person.
     *
     * Returns each name with its matches, in the order the names were given.
     */
    async findPossibleMatches(
      data: FindPossibleMatchesPayload,
    ): Promise<NameMatches[]> {
      const { performanceId, names, includeRejected = false } =
        ZFindPossibleMatchesPayload.parse(data);
      const searches = names.flatMap(({ name, personId }, index) =>
        getSearchWords(name).map((word) => ({
          index,
          word,
          personId: personId ?? null,
        })),
      );

      const found = searches.length
        ? await findCandidateNames(db, performanceId, searches, includeRejected)
        : [];

      // Each person's best match for each name, since they may have been billed several ways
      const bestByName = names.map(({ name }, index) => {
        const best = new Map<string, NameComparison>();
        const rejected = new Set<string>();
        for (const row of found) {
          if (row.index !== index) continue;
          if (row.wasRejected) rejected.add(row.personId);
          const match = matchNames(name, row.nameAsBilled);
          if (!match) continue;
          const previous = best.get(row.personId);
          if (!previous || compareNameMatches(match, previous) < 0) {
            best.set(row.personId, match);
          }
        }
        return [...best]
          .map(([personId, match]) => ({
            personId,
            ...match,
            wasRejected: rejected.has(personId),
          }))
          .sort(compareNameMatches)
          .slice(0, MAX_MATCHES_PER_NAME);
      });

      const appearancesByPerson = await fetchAppearances(db, [
        ...new Set(bestByName.flat().map(({ personId }) => personId)),
      ]);
      return names.map(({ name }, index) => ({
        name,
        matches: bestByName[index].map(
          ({ personId, strength, wasRejected }): PersonMatch => ({
            personId,
            strength,
            appearances: appearancesByPerson.get(personId) ?? [],
            ...(wasRejected && { wasRejected }),
          }),
        ),
      }));
    },

    /** A cast member's current headshot URL, or null if they have none */
    async getHeadshotUrl(castMemberId: string): Promise<string | null> {
      const member = await db.query.castMembers.findFirst({
        where: eq(schema.castMembers.id, castMemberId),
        columns: { headshotUrl: true },
      });
      if (!member) {
        throw new NotFoundError({
          resourceName: 'Cast member',
          data: { id: castMemberId },
        });
      }
      return member.headshotUrl;
    },

    /** Gets a person and every performance they're in, in the standard performance order */
    async getPerformerById(personId: string): Promise<Performer> {
      const person = await db.query.people.findFirst({
        where: eq(schema.people.id, personId),
        columns: { id: true, canonicalName: true },
      });
      if (!person) {
        throw new NotFoundError({
          resourceName: 'Performer',
          data: { id: personId },
        });
      }

      const performancesWithMember = await db.query.performances.findMany({
        columns: {
          id: true,
          name: true,
          city: true,
          state: true,
          country: true,
          datePerformed: true,
          timePerformed: true,
        },
        where: (p) =>
          inArray(
            p.id,
            db
              .select({ id: schema.castMembers.performanceId })
              .from(schema.castMembers)
              .where(eq(schema.castMembers.personId, personId)),
          ),
        with: {
          castMembers: {
            columns: { nameAsBilled: true, headshotUrl: true, bio: true },
            where: eq(schema.castMembers.personId, personId),
            with: {
              castCredits: {
                columns: {
                  id: true,
                  role: true,
                  isUnderstudy: true,
                  performed: true,
                },
                orderBy: [asc(schema.castCredits.billingOrder)],
              },
            },
          },
        },
        orderBy: (p) => performanceOrderBy(p),
      });

      // A person is only in each cast once, so there's exactly one member per performance
      const performances = performancesWithMember.flatMap(
        ({ castMembers, ...performance }) =>
          castMembers.map(({ castCredits: roles, ...member }) => ({
            ...performance,
            ...member,
            roles,
          })),
      );

      return {
        ...person,
        headshotUrl:
          // Use the most-recent populated headshot for the primary photo
          performances.find((performance) => performance.headshotUrl)
            ?.headshotUrl ?? null,
        performances,
      };
    },

    /**
     * Gets people alphabetically by last name, each with their most recent populated headshot and
     * the performances they're in, in the standard performance order.
     */
    async getPerformers(args?: {
      limit?: number;
      offset?: number;
    }): Promise<PerformerSummary[]> {
      const people = await db.query.people.findMany({
        columns: { id: true, canonicalName: true },
        orderBy: (p) => performerOrderBy(p),
        limit: args?.limit,
        offset: args?.offset,
      });

      // Queried separately because a nested relational query can't order members by performance date
      const members = await db
        .select({
          personId: schema.castMembers.personId,
          headshotUrl: schema.castMembers.headshotUrl,
          performance: {
            id: schema.performances.id,
            name: schema.performances.name,
            datePerformed: schema.performances.datePerformed,
          },
        })
        .from(schema.castMembers)
        .innerJoin(
          schema.performances,
          eq(schema.performances.id, schema.castMembers.performanceId),
        )
        .where(
          inArray(
            schema.castMembers.personId,
            people.map(({ id }) => id),
          ),
        )
        .orderBy(...performanceOrderBy(schema.performances));
      const membersByPerson = groupBy(members, 'personId');

      return people.map((person) => {
        const appearances = membersByPerson[person.id] ?? [];
        return {
          ...person,
          headshotUrl:
            appearances.find((member) => member.headshotUrl)?.headshotUrl ??
            null,
          performances: appearances.map((member) => member.performance),
        };
      });
    },
  };

  return service;
}

/** Serializes concurrent edits to a performance's cast, and checks that the performance exists */
async function lockPerformance(tx: Tx, id: string): Promise<void> {
  const [performance] = await tx
    .select({ id: schema.performances.id })
    .from(schema.performances)
    .where(eq(schema.performances.id, id))
    .for('no key update');
  if (!performance) {
    throw new NotFoundError({ resourceName: 'Performance', data: { id } });
  }
}

/** Fetches all members for a performance, in the order they were added */
async function fetchMembers(
  tx: Tx,
  performanceId: string,
): Promise<CastMemberRow[]> {
  return tx.query.castMembers.findMany({
    columns: { createdAt: false },
    where: eq(schema.castMembers.performanceId, performanceId),
    orderBy: (m) => [asc(m.position), asc(m.id)],
  });
}

/** Fetches all credit ids for a performance */
async function fetchCreditIds(
  tx: Tx,
  performanceId: string,
): Promise<string[]> {
  const credits = await tx
    .select({ id: schema.castCredits.id })
    .from(schema.castCredits)
    .innerJoin(
      schema.castMembers,
      eq(schema.castMembers.id, schema.castCredits.castMemberId),
    )
    .where(eq(schema.castMembers.performanceId, performanceId));
  return credits.map(({ id }) => id);
}

function createMemberRow(
  member: Pick<CastMemberRow, 'performanceId' | 'nameAsBilled' | 'position'> &
    Partial<
      Pick<CastMemberRow, 'personId' | 'headshotUrl' | 'headshotSource' | 'bio'>
    >,
): CastMemberRow {
  return {
    id: generateId(),
    performanceId: member.performanceId,
    personId: member.personId ?? generateId(),
    nameAsBilled: member.nameAsBilled,
    headshotUrl: member.headshotUrl ?? null,
    headshotSource: member.headshotSource ?? null,
    bio: member.bio ?? null,
    position: member.position,
  };
}

/**
 * Finds the member that each imported name refers to. Names that aren't in the cast are added as
 * new members if the cast was empty or they're confirmed as new, and otherwise returned as unmatched.
 *
 * `matches` is only complete, with one member per name in the same order, if all names matched.
 */
function matchOrCreateMembers(
  performanceId: string,
  names: {
    nameAsBilled: string;
    castMemberId?: string;
    isConfirmedNew?: boolean;
    /** The person a new member is linked to. Ignored for a name that's already in the cast */
    personId?: string;
  }[],
  existing: CastMemberRow[],
) {
  const cast = [...existing];
  const matches: CastMemberRow[] = [];
  const unmatchedNames: string[] = [];
  let nextPosition = Math.max(-1, ...existing.map((m) => m.position)) + 1;

  for (const {
    nameAsBilled,
    castMemberId,
    isConfirmedNew,
    personId,
  } of names) {
    let member = castMemberId
      ? existing.find(({ id }) => id === castMemberId)
      : findByName(nameAsBilled, cast);
    if (castMemberId && !member) {
      throw new NotFoundError({
        message: 'Cast member not found for performance',
        data: { castMemberId, performanceId },
      });
    }
    if (!member && (existing.length === 0 || isConfirmedNew)) {
      member = createMemberRow({
        performanceId,
        nameAsBilled,
        personId,
        position: nextPosition++,
      });
      cast.push(member);
    }

    if (member) matches.push(member);
    else if (!unmatchedNames.includes(nameAsBilled)) {
      unmatchedNames.push(nameAsBilled);
    }
  }

  return { matches, cast, unmatchedNames };
}

async function fetchExistingPersonIds(
  tx: Tx,
  ids: string[],
): Promise<Set<string>> {
  const existingPeople = await tx
    .select({ id: schema.people.id })
    .from(schema.people)
    .where(inArray(schema.people.id, ids));
  return new Set(existingPeople.map(({ id }) => id));
}

/** An array of values for a query, as `array[$1, $2]::type`, since Drizzle can't pass one as a parameter */
const toSqlArray = (values: (string | number | null)[], type: string) =>
  sql`array[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]::${sql.raw(type)}`;

/**
 * Every saved name in other performances with a word close to one of the search words, by
 * pg_trgm's word similarity, so "jen" finds "Jennifer Grey". Leaves out people already in this cast,
 * and anyone marked as different from the person being checked, if there is one, unless asked to
 * include them, marked `wasRejected`.
 */
async function findCandidateNames(
  db: Db,
  performanceId: string,
  searches: { index: number; word: string; personId: string | null }[],
  includeRejected: boolean,
) {
  // Postgres only uses the trigram index for this exact expression, `immutable_unaccent(name_as_billed)`.
  // Search words have no accents already: see `getSearchWords`.
  const { rows } = await db.execute<{
    index: number;
    personId: string;
    nameAsBilled: string;
    wasRejected: boolean;
  }>(sql`
    select distinct
      n.index as "index",
      m.person_id as "personId",
      m.name_as_billed as "nameAsBilled",
      r.was_rejected as "wasRejected"
    from unnest(
      ${toSqlArray(
        searches.map(({ index }) => index),
        'int[]',
      )},
      ${toSqlArray(
        searches.map(({ word }) => word),
        'text[]',
      )},
      ${toSqlArray(
        searches.map(({ personId }) => personId),
        'text[]',
      )}
    ) as n(index, word, checked_person_id)
    join ${schema.castMembers} m
      on n.word <% immutable_unaccent(m.name_as_billed)
    -- Pairs are stored with the smaller id first. least() and greatest() skip nulls, so a name
    -- that isn't saved yet, without a person, must be left out of this check
    cross join lateral (
      select n.checked_person_id is not null and exists (
        select 1 from ${schema.personDistinctions} d
        where d.person_id = least(n.checked_person_id, m.person_id)
          and d.other_person_id = greatest(n.checked_person_id, m.person_id)
      ) as was_rejected
    ) r
    where not exists (
        select 1 from ${schema.castMembers} here
        where here.performance_id = ${performanceId}
          and here.person_id = m.person_id
      )
      and (${includeRejected} or not r.was_rejected)
  `);
  return rows;
}

/** Every performance each person is in, most recent first, with their roles in billing order */
async function fetchAppearances(
  db: Db,
  personIds: string[],
): Promise<Map<string, MatchAppearance[]>> {
  if (!personIds.length) return new Map();
  const members = await db
    .select({
      castMemberId: schema.castMembers.id,
      personId: schema.castMembers.personId,
      nameAsBilled: schema.castMembers.nameAsBilled,
      headshotUrl: schema.castMembers.headshotUrl,
      bio: schema.castMembers.bio,
      id: schema.performances.id,
      name: schema.performances.name,
      datePerformed: schema.performances.datePerformed,
    })
    .from(schema.castMembers)
    .innerJoin(
      schema.performances,
      eq(schema.performances.id, schema.castMembers.performanceId),
    )
    .where(inArray(schema.castMembers.personId, personIds))
    .orderBy(...performanceOrderBy(schema.performances));
  const credits = await db
    .select({
      castMemberId: schema.castCredits.castMemberId,
      id: schema.castCredits.id,
      role: schema.castCredits.role,
      isUnderstudy: schema.castCredits.isUnderstudy,
      performed: schema.castCredits.performed,
    })
    .from(schema.castCredits)
    .where(
      inArray(
        schema.castCredits.castMemberId,
        members.map(({ castMemberId }) => castMemberId),
      ),
    )
    .orderBy(asc(schema.castCredits.billingOrder));
  const creditsByMember = groupBy(credits, 'castMemberId');

  const appearances = new Map<string, MatchAppearance[]>();
  for (const { castMemberId, personId, ...appearance } of members) {
    const roles = (creditsByMember[castMemberId] ?? []).map(
      ({ castMemberId: _castMemberId, ...role }) => role,
    );
    appearances.set(personId, [
      ...(appearances.get(personId) ?? []),
      { ...appearance, roles },
    ]);
  }
  return appearances;
}

/** Throws if any member is linked to a person who doesn't exist */
async function assertLinkedPeopleExist(
  tx: Tx,
  members: { personId?: string }[],
): Promise<void> {
  const linkedPersonIds = members.flatMap(({ personId }) =>
    personId ? [personId] : [],
  );
  const existingPersonIds = await fetchExistingPersonIds(tx, linkedPersonIds);
  const missingPersonIds = linkedPersonIds.filter(
    (id) => !existingPersonIds.has(id),
  );
  if (missingPersonIds.length) {
    throw new NotFoundError({
      message: 'One or more people in the cast do not exist',
      data: { ids: missingPersonIds },
    });
  }
}

/**
 * Makes each pair of people one person, by moving every member of `from`, in any performance, to
 * `into`, along with the people `from` was marked as different from. `from` is left without
 * members, for `deleteOrphanedPeople` to remove in the same transaction.
 *
 * Returns the person that each id now belongs to, following chains like A into B into C.
 */
async function mergePeople(
  tx: Tx,
  merges: { from: string; into: string }[],
): Promise<(personId: string) => string> {
  const mergedInto = new Map(merges.map(({ from, into }) => [from, into]));
  const resolve = (personId: string) => {
    const seen = new Set<string>();
    let id = personId;
    // A cycle, like A into B and B into A, stops wherever it repeats. Those members end up as one
    // person in the same cast, which the database rejects.
    while (mergedInto.has(id) && !seen.has(id)) {
      seen.add(id);
      id = mergedInto.get(id) ?? id;
    }
    return id;
  };

  for (const from of mergedInto.keys()) {
    const into = resolve(from);
    if (into === from) continue;

    const member = (personId: string) =>
      exists(
        tx
          .select({ id: schema.castMembers.id })
          .from(schema.castMembers)
          .where(
            and(
              eq(schema.castMembers.performanceId, schema.performances.id),
              eq(schema.castMembers.personId, personId),
            ),
          ),
      );
    const sharedPerformances = await tx
      .select({
        name: schema.performances.name,
        datePerformed: schema.performances.datePerformed,
      })
      .from(schema.performances)
      .where(and(member(from), member(into)))
      .orderBy(...performanceOrderBy(schema.performances));
    if (sharedPerformances.length) {
      const shows = sharedPerformances
        .map(
          ({ name, datePerformed }) => `${name} (${formatDate(datePerformed)})`,
        )
        .join(', ');
      throw new DuplicateResourceError(
        'personId',
        `They can’t be the same person, because they’re both in the cast of ${shows}`,
      );
    }

    try {
      await tx
        .update(schema.castMembers)
        .set({ personId: into })
        .where(eq(schema.castMembers.personId, from));
    } catch (error) {
      throwIfMemberInvalid(error);
      throw error;
    }

    // The old rows go when `from` is deleted
    const distinctions = await tx
      .select()
      .from(schema.personDistinctions)
      .where(
        or(
          eq(schema.personDistinctions.personId, from),
          eq(schema.personDistinctions.otherPersonId, from),
        ),
      );
    await addDistinctions(
      tx,
      distinctions.map(({ personId, otherPersonId }) => [
        personId === from ? into : personId,
        otherPersonId === from ? into : otherPersonId,
      ]),
    );
  }

  return resolve;
}

/**
 * Records that each pair are different people. Skips a person paired with themselves, and anyone
 * who no longer exists, since a suggestion can be answered after its person was removed.
 */
async function addDistinctions(
  tx: Tx,
  pairs: [string, string][],
): Promise<void> {
  const distinct = pairs.filter(([a, b]) => a !== b);
  if (!distinct.length) return;
  const existingPersonIds = await fetchExistingPersonIds(tx, distinct.flat());
  const rows = distinct
    .filter((pair) => pair.every((id) => existingPersonIds.has(id)))
    .map(([a, b]) => ({
      personId: a < b ? a : b,
      otherPersonId: a < b ? b : a,
    }));
  if (!rows.length) return;
  await tx.insert(schema.personDistinctions).values(rows).onConflictDoNothing();
}

/** Adds or updates members, creating a person for each new member that isn't linked to one */
async function writeMembers(
  tx: Tx,
  members: CastMemberRow[],
  existing: CastMemberRow[],
): Promise<void> {
  if (!members.length) return;
  const existingById = keyBy(existing, 'id');

  const personIds = members.map(({ personId }) => personId);
  const existingPersonIds = await fetchExistingPersonIds(tx, personIds);
  const newPeople = members
    .filter(({ personId }) => !existingPersonIds.has(personId))
    .map(({ personId, nameAsBilled }) => ({
      id: personId,
      canonicalName: nameAsBilled,
    }));
  if (newPeople.length) await tx.insert(schema.people).values(newPeople);

  // Postgres checks each row for duplicate names as it's written, so two members couldn't swap names
  // without first moving them out of the way. An id is unique, and no one else sees it as a name.
  const renamedIds = members
    .filter(
      ({ id, nameAsBilled }) =>
        existingById[id] && existingById[id].nameAsBilled !== nameAsBilled,
    )
    .map(({ id }) => id);
  if (renamedIds.length) {
    await tx
      .update(schema.castMembers)
      .set({ nameAsBilled: sql`${schema.castMembers.id}` })
      .where(inArray(schema.castMembers.id, renamedIds));
  }

  try {
    await tx
      .insert(schema.castMembers)
      .values(members)
      .onConflictDoUpdate({
        target: schema.castMembers.id,
        set: {
          personId: sql`excluded.person_id`,
          nameAsBilled: sql`excluded.name_as_billed`,
          headshotUrl: sql`excluded.headshot_url`,
          headshotSource: sql`excluded.headshot_source`,
          bio: sql`excluded.bio`,
          position: sql`excluded.position`,
        },
        // Leaves unchanged rows alone
        setWhere: sql`(${schema.castMembers.personId}, ${schema.castMembers.nameAsBilled}, ${schema.castMembers.headshotUrl}, ${schema.castMembers.headshotSource}, ${schema.castMembers.bio}, ${schema.castMembers.position})
          is distinct from (excluded.person_id, excluded.name_as_billed, excluded.headshot_url, excluded.headshot_source, excluded.bio, excluded.position)`,
      });
  } catch (error) {
    throwIfMemberInvalid(error);
    throw error;
  }
}

/** Makes these the only credits in the performance that `existingIds` comes from */
async function writeCredits(
  tx: Tx,
  credits: CastCreditRow[],
  existingIds: string[],
): Promise<void> {
  const keptIds = new Set(credits.map(({ id }) => id));
  const removedIds = existingIds.filter((id) => !keptIds.has(id));
  if (removedIds.length) {
    await tx
      .delete(schema.castCredits)
      .where(inArray(schema.castCredits.id, removedIds));
  }
  if (!credits.length) return;

  await tx
    .insert(schema.castCredits)
    .values(credits)
    .onConflictDoUpdate({
      target: schema.castCredits.id,
      set: {
        castMemberId: sql`excluded.cast_member_id`,
        role: sql`excluded.role`,
        billingOrder: sql`excluded.billing_order`,
        isUnderstudy: sql`excluded.is_understudy`,
        performed: sql`excluded.performed`,
      },
      // Leaves unchanged rows alone
      setWhere: sql`(${schema.castCredits.castMemberId}, ${schema.castCredits.role}, ${schema.castCredits.billingOrder}, ${schema.castCredits.isUnderstudy}, ${schema.castCredits.performed})
        is distinct from (excluded.cast_member_id, excluded.role, excluded.billing_order, excluded.is_understudy, excluded.performed)`,
    });
}

function throwIfMemberInvalid(err: unknown) {
  const classified = classifyDbError(err);
  if (
    classified?.kind === 'unique' &&
    classified.constraint === 'cast_members_performance_person_unique'
  ) {
    throw new DuplicateResourceError(
      'personId',
      'The same person can only be in a cast once',
    );
  }
  if (
    classified?.kind === 'unique' &&
    classified.constraint === 'cast_members_performance_name_lower_unique'
  ) {
    throw new DuplicateResourceError(
      'nameAsBilled',
      'Two people in a cast can’t have the same name',
    );
  }
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 * Use this export for any application code that should connect to the main database
 */
export default createCastService(getDb());

/**
 * Factory function to create a new cast service with a custom database connection
 * Use this for testing or multi-tenancy scenarios
 */
export { createCastService };
