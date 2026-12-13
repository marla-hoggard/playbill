import * as schema from '@/server/db/schema';
import { generateId } from '@/server/db/id';
import { DbOrTx, getDb, type Db } from '@/server/db/client';
import { NotFoundError } from '@/server/errors';
import {
  PerformanceWithSeenBy,
  CreatePerformanceData,
  ZCreatePerformanceData,
  UpdatePerformanceData,
  ZUpdatePerformanceData,
} from '@/types/performance';
import { eq, and, notInArray, desc } from 'drizzle-orm';
import sortBy from 'lodash/sortBy';
import { AnyPgColumn } from 'drizzle-orm/pg-core';
import { classifyDbError } from '../db/errors';

const publicPerformanceColumns = {
  id: schema.performances.id,
  name: schema.performances.name,
  venue: schema.performances.venue,
  city: schema.performances.city,
  state: schema.performances.state,
  country: schema.performances.country,
  level: schema.performances.level,
  datePerformed: schema.performances.datePerformed,
  timePerformed: schema.performances.timePerformed,
  imageUrl: schema.performances.imageUrl,
} satisfies Record<keyof Omit<PerformanceWithSeenBy, 'seenBy'>, AnyPgColumn>;

const publicPerformanceSelectColumns = {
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
} as const satisfies Record<
  keyof Omit<PerformanceWithSeenBy, 'seenBy'>,
  boolean
>;

const publicSeenSelectColumns = {
  userId: true,
  review: true,
  rating: true,
} as const;

const publicUserSelectColumns = {
  id: true,
  firstName: true,
  lastName: true,
} as const;

async function fetchPerformanceWithSeenBy(
  dbOrTx: DbOrTx,
  id: string,
): Promise<PerformanceWithSeenBy> {
  const performance = await dbOrTx.query.performances.findFirst({
    where: eq(schema.performances.id, id),
    columns: publicPerformanceSelectColumns,
    with: {
      seen: {
        columns: publicSeenSelectColumns,
        with: {
          user: {
            columns: publicUserSelectColumns,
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

  const { seen, ...performanceFields } = performance;

  return {
    ...performanceFields,
    seenBy: sortBy(seen, ['user.lastName', 'user.firstName']).map((s) => ({
      userId: s.user.id,
      firstName: s.user.firstName,
      lastName: s.user.lastName,
      review: s.review,
      rating: s.rating,
    })),
  };
}

function createPerformanceService(db: Db) {
  const service = {
    async createPerformance(
      data: CreatePerformanceData,
    ): Promise<PerformanceWithSeenBy> {
      const performanceId = generateId();
      const normalizedData = ZCreatePerformanceData.parse(data);

      try {
        const performance = await db.transaction(async (tx) => {
          const [performance] = await tx
            .insert(schema.performances)
            .values({
              id: performanceId,
              name: normalizedData.name,
              venue: normalizedData.venue,
              city: normalizedData.city,
              state: normalizedData.state,
              country: normalizedData.country,
              level: normalizedData.level,
              datePerformed: normalizedData.datePerformed,
              timePerformed: normalizedData.timePerformed,
              imageUrl: normalizedData.imageUrl,
            })
            .returning(publicPerformanceColumns);

          if (normalizedData.seenBy.length > 0) {
            await tx.insert(schema.seen).values(
              normalizedData.seenBy.map((userId) => ({
                id: generateId(),
                userId,
                performanceId,
              })),
            );
          }

          return performance;
        });

        if (normalizedData.seenBy.length > 0) {
          return fetchPerformanceWithSeenBy(db, performanceId);
        }

        return {
          ...performance,
          seenBy: [],
        };
      } catch (error) {
        throwIfSeenByInvalid(error, normalizedData.seenBy);
        throw error;
      }
    },

    async updatePerformance(
      id: string,
      data: UpdatePerformanceData,
    ): Promise<PerformanceWithSeenBy> {
      const normalizedData = ZUpdatePerformanceData.parse(data);

      try {
        if (normalizedData.seenBy !== undefined) {
          const { seenBy: newSeenBy, ...newPerformanceData } = normalizedData;

          return await db.transaction(async (tx) => {
            // 1. Update performance fields if any provided
            if (Object.keys(newPerformanceData).length > 0) {
              const result = await tx
                .update(schema.performances)
                .set(newPerformanceData)
                .where(eq(schema.performances.id, id));

              // Check if performance exists using update result
              if (result.rowCount === 0) {
                throw new NotFoundError({
                  resourceName: 'Performance',
                  data: { id },
                });
              }
            } else {
              // If no performance fields to update, check existence with a select
              const existing = await tx.query.performances.findFirst({
                where: eq(schema.performances.id, id),
                columns: { id: true },
              });
              if (!existing) {
                throw new NotFoundError({
                  resourceName: 'Performance',
                  data: { id },
                });
              }
            }

            // 2. Validate all users exist if seenBy is provided

            // 3. Remove anyone no longer in the list
            await tx
              .delete(schema.seen)
              .where(
                newSeenBy.length > 0
                  ? and(
                      eq(schema.seen.performanceId, id),
                      notInArray(schema.seen.userId, newSeenBy),
                    )
                  : eq(schema.seen.performanceId, id),
              );

            // 4. Add anyone new; existing rows are left alone
            if (newSeenBy.length > 0) {
              try {
                await tx
                  .insert(schema.seen)
                  .values(
                    newSeenBy.map((userId) => ({
                      id: generateId(),
                      userId,
                      performanceId: id,
                    })),
                  )
                  .onConflictDoNothing({
                    target: [schema.seen.performanceId, schema.seen.userId],
                  });
              } catch (error) {
                throwIfSeenByInvalid(error, data.seenBy ?? []);
                throw error;
              }
            }

            // Return updated performance with seenBy using transaction
            return await fetchPerformanceWithSeenBy(tx, id);
          });
        } else {
          // Simple update without seenBy changes - no transaction needed
          const result = await db
            .update(schema.performances)
            .set(normalizedData)
            .where(eq(schema.performances.id, id));

          // Check if performance exists using update result
          if (result.rowCount === 0) {
            throw new NotFoundError({
              resourceName: 'Performance',
              data: { id },
            });
          }

          return await fetchPerformanceWithSeenBy(db, id);
        }
      } catch (error) {
        throwIfSeenByInvalid(error, data.seenBy ?? []);
        throw error;
      }
    },

    async getPerformanceById(id: string): Promise<PerformanceWithSeenBy> {
      return await fetchPerformanceWithSeenBy(db, id);
    },

    async getPerformances(args?: {
      limit?: number;
      offset?: number;
    }): Promise<PerformanceWithSeenBy[]> {
      const performances = await db.query.performances.findMany({
        columns: publicPerformanceSelectColumns,
        with: {
          seen: {
            columns: publicSeenSelectColumns,
            with: {
              user: {
                columns: publicUserSelectColumns,
              },
            },
          },
        },
        orderBy: (p, { asc, sql }) => [
          desc(p.datePerformed),
          sql`${p.timePerformed} ASC NULLS FIRST`,
          asc(p.id),
        ],
        limit: args?.limit,
        offset: args?.offset,
      });

      return performances.map((performance) => {
        const { seen, ...rest } = performance;
        return {
          ...rest,
          seenBy: sortBy(seen, ['user.lastName', 'user.firstName']).map(
            (s) => ({
              userId: s.user.id,
              firstName: s.user.firstName,
              lastName: s.user.lastName,
              review: s.review,
              rating: s.rating,
            }),
          ),
        };
      });
    },

    async deletePerformance(id: string): Promise<void> {
      await db
        .delete(schema.performances)
        .where(eq(schema.performances.id, id));
    },
  };

  return service;
}

function throwIfSeenByInvalid(err: unknown, seenBy: string[]) {
  const classified = classifyDbError(err);
  if (
    classified &&
    classified.kind === 'foreign_key' &&
    classified.constraint === 'seen_user_id_users_id_fk'
  ) {
    throw new NotFoundError({
      message: 'One or more users in seenBy do not exist',
      data: { ids: seenBy },
    });
  }
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 * Use this export for any application code that should connect to the main database
 */
export default createPerformanceService(getDb());

/**
 * Factory function to create a new performance service with a custom database connection
 * Use this for testing or multi-tenancy scenarios
 */
export { createPerformanceService };
