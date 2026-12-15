import * as schema from '@/server/db/schema';
import { getDb, type Db } from '@/server/db/client';
import { CompletePerformance } from '@/types/performance';
import {
  DbCastCredit,
  DbPerformer,
  SetCastListPayload,
  ZSetCastListPayload,
} from '@/types/cast';
import { Performer, PerformerSummary } from '@/types/performer';
import { generateId } from '../db/id';
import { classifyDbError } from '../db/errors';
import { NotFoundError } from '../errors';
import {
  eq,
  and,
  asc,
  inArray,
  notInArray,
  sql,
  getTableColumns,
} from 'drizzle-orm';
import groupBy from 'lodash/groupBy';
import uniqBy from 'lodash/uniqBy';
import {
  deleteOrphanedPeople,
  fetchCompletePerformance,
  performanceOrderBy,
  performerOrderBy,
} from '@/server/services/utils';

function createCastService(db: Db) {
  const service = {
    async setCastList(data: SetCastListPayload): Promise<CompletePerformance> {
      const { performanceId, castList } = ZSetCastListPayload.parse(data);

      return db.transaction(async (tx) => {
        // 1. Lock the parent (performance table) serializes concurrent edits and doubles as the existence check
        const [parent] = await tx
          .select({ id: schema.performances.id })
          .from(schema.performances)
          .where(eq(schema.performances.id, performanceId))
          .for('no key update');
        if (!parent)
          throw new NotFoundError({
            resourceName: 'Performance',
            data: { id: performanceId },
          });

        // 2. Check for existing cast credits for this performance
        const { createdAt: _createdAt, ...existingCastColumns } =
          getTableColumns(schema.castCredits);
        const existingCastCreditsInDb = await tx
          .select(existingCastColumns)
          .from(schema.castCredits)
          .where(eq(schema.castCredits.performanceId, performanceId));
        const existingCreditsById = existingCastCreditsInDb.reduce(
          (acc, credit) => {
            acc[credit.id] = credit;
            return acc;
          },
          {} as Record<string, Omit<DbCastCredit, 'createdAt'>>,
        );

        // Put together all our data to write
        const peopleToCreate: Omit<DbPerformer, 'createdAt'>[] = [];
        const castListingsToWrite: Omit<DbCastCredit, 'createdAt'>[] = [];
        const persistedCreditIds: string[] = [];
        castList.forEach((credit, billingOrder) => {
          const personId = credit.personId ?? generateId();
          if (!credit.personId) {
            peopleToCreate.push({
              id: personId,
              canonicalName: credit.nameAsBilled,
            });
          }

          if (credit.id) {
            const existingCredit = existingCreditsById[credit.id];
            if (!existingCredit) {
              throw new NotFoundError({
                message: 'Cast credit not found for performance',
                data: { creditId: credit.id, performanceId },
              });
            }
            // Track which cast records already exist and are persisted
            // We're going to delete all other existing records
            persistedCreditIds.push(credit.id);

            // Spreading old + new allows undefined payload fields to keep their old values
            // while null fields reset nullable fields to null
            castListingsToWrite.push({
              ...existingCredit,
              ...credit,
              performanceId,
              personId,
              billingOrder,
            });
          } else {
            castListingsToWrite.push({
              id: generateId(),
              performanceId,
              nameAsBilled: credit.nameAsBilled,
              role: credit.role,
              personId,
              billingOrder,
              bio: credit.bio ?? null,
              isUnderstudy: credit.isUnderstudy,
              performed: credit.performed,
              headshotUrl: credit.headshotUrl ?? null,
            });
          }
        });

        // 3. Create new person records for each new performer
        if (peopleToCreate.length) {
          await tx.insert(schema.people).values(peopleToCreate);
        }

        // 4. Delete any cast credits whose ids are not present in the new list
        if (existingCastCreditsInDb.length) {
          // If we have any credits to persist, filter those out
          if (persistedCreditIds.length) {
            await tx
              .delete(schema.castCredits)
              .where(
                and(
                  eq(schema.castCredits.performanceId, performanceId),
                  notInArray(schema.castCredits.id, persistedCreditIds),
                ),
              );
          } else {
            // Otherwise, delete all credits from this show
            await tx
              .delete(schema.castCredits)
              .where(and(eq(schema.castCredits.performanceId, performanceId)));
          }
        }

        // 5. Add or update the full new cast list
        if (castListingsToWrite.length) {
          try {
            await tx
              .insert(schema.castCredits)
              .values(castListingsToWrite)
              // This ensures that any existing credits are updated with new values only where values have changed
              // If nothing has changed, no update is made, if anything is different, new values overwrite the old
              .onConflictDoUpdate({
                target: schema.castCredits.id,
                set: {
                  nameAsBilled: sql`excluded.name_as_billed`,
                  role: sql`excluded.role`,
                  personId: sql`excluded.person_id`,
                  billingOrder: sql`excluded.billing_order`,
                  bio: sql`excluded.bio`,
                  isUnderstudy: sql`excluded.is_understudy`,
                  performed: sql`excluded.performed`,
                  headshotUrl: sql`excluded.headshot_url`,
                },
                setWhere: sql`(${schema.castCredits.nameAsBilled}, ${schema.castCredits.role}, ${schema.castCredits.personId}, ${schema.castCredits.billingOrder}, ${schema.castCredits.bio}, ${schema.castCredits.isUnderstudy}, ${schema.castCredits.performed}, ${schema.castCredits.headshotUrl})
          is distinct from (excluded.name_as_billed, excluded.role, excluded.person_id, excluded.billing_order, excluded.bio, excluded.is_understudy, excluded.performed, excluded.headshot_url)`,
              });
          } catch (error) {
            throwIfPersonIdInvalid(
              error,
              castList.flatMap((credit) =>
                credit.personId ? [credit.personId] : [],
              ),
            );
            throw error;
          }
        }

        // 6. Delete people left without credits. This must follow the upsert, which can
        // reassign a credit to another person and is what links new people to their credits
        await deleteOrphanedPeople(tx);

        return fetchCompletePerformance(tx, performanceId);
      });
    },

    /**
     * Gets a person and every performance they're credited in, in the standard performance order.
     *
     * Each credit stores its own billed name, headshot, and bio, but a playbill prints them once per
     * person, so a person's credits in the same performance are assumed to agree. Each performance
     * takes its billed name from the first credit, and its headshot and bio from the first credit
     * that has one.
     */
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

      const creditedPerformances = await db.query.performances.findMany({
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
              .select({ id: schema.castCredits.performanceId })
              .from(schema.castCredits)
              .where(eq(schema.castCredits.personId, personId)),
          ),
        with: {
          castCredits: {
            columns: {
              id: true,
              nameAsBilled: true,
              role: true,
              bio: true,
              isUnderstudy: true,
              performed: true,
              headshotUrl: true,
            },
            where: eq(schema.castCredits.personId, personId),
            orderBy: [asc(schema.castCredits.billingOrder)],
          },
        },
        orderBy: (p) => performanceOrderBy(p),
      });

      const performances = creditedPerformances.map(
        ({ castCredits, ...performance }) => ({
          ...performance,
          nameAsBilled: castCredits[0].nameAsBilled,
          // Find the first populated headshot, if for some reason they're not all identical
          headshotUrl:
            castCredits.find((credit) => credit.headshotUrl)?.headshotUrl ??
            null,
          // Find the first populated bio, if for some reason they're not all identical
          bio: castCredits.find((credit) => credit.bio)?.bio ?? null,
          roles: castCredits.map(({ id, role, isUnderstudy, performed }) => ({
            id,
            role,
            isUnderstudy,
            performed,
          })),
        }),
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
     * the performances they're credited in, in the standard performance order.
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

      // Queried separately because a nested relational query can't order credits by performance date
      const credits = await db
        .select({
          personId: schema.castCredits.personId,
          headshotUrl: schema.castCredits.headshotUrl,
          performance: {
            id: schema.performances.id,
            name: schema.performances.name,
            datePerformed: schema.performances.datePerformed,
          },
        })
        .from(schema.castCredits)
        .innerJoin(
          schema.performances,
          eq(schema.performances.id, schema.castCredits.performanceId),
        )
        .where(
          inArray(
            schema.castCredits.personId,
            people.map(({ id }) => id),
          ),
        )
        .orderBy(
          ...performanceOrderBy(schema.performances),
          asc(schema.castCredits.billingOrder),
        );
      const creditsByPerson = groupBy(credits, 'personId');

      return people.map((person) => {
        const personCredits = creditsByPerson[person.id] ?? [];
        return {
          ...person,
          headshotUrl:
            personCredits.find((credit) => credit.headshotUrl)?.headshotUrl ??
            null,
          // Someone with several roles in a performance has a credit for each
          performances: uniqBy(
            personCredits.map((credit) => credit.performance),
            'id',
          ),
        };
      });
    },
  };

  return service;
}

function throwIfPersonIdInvalid(err: unknown, personIds: string[]) {
  const classified = classifyDbError(err);
  if (
    classified &&
    classified.kind === 'foreign_key' &&
    classified.constraint === 'cast_credits_person_id_people_id_fk'
  ) {
    throw new NotFoundError({
      message: 'One or more people in castList do not exist',
      data: { ids: personIds },
    });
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
