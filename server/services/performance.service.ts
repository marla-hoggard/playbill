import * as schema from '@/server/db/schema';
import { generateId } from '@/server/db/id';
import { getDb } from '@/server/db/client';
import { NotFoundError } from '@/server/errors';
import {
  PerformanceWithSeenBy,
  CreatePerformanceData,
  SeenByUser,
  ZCreatePerformanceData,
} from '@/types/performance';
import { eq, inArray } from 'drizzle-orm';
import sortBy from 'lodash/sortBy';
import { AnyPgColumn } from 'drizzle-orm/pg-core';

const publicPerformanceColumns = {
  id: schema.performances.id,
  name: schema.performances.name,
  venue: schema.performances.venue,
  city: schema.performances.city,
  state: schema.performances.state,
  country: schema.performances.country,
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

export interface PerformanceService {
  createPerformance(
    data: CreatePerformanceData,
  ): Promise<PerformanceWithSeenBy>;
  getPerformanceById(id: string): Promise<PerformanceWithSeenBy>;
  getPerformances(args: {
    limit?: number;
    offset?: number;
  }): Promise<PerformanceWithSeenBy[]>;
}

function createPerformanceService(
  db: ReturnType<typeof getDb>,
): PerformanceService {
  return {
    async createPerformance(
      data: CreatePerformanceData,
    ): Promise<PerformanceWithSeenBy> {
      const performanceId = generateId();
      const normalizedData = ZCreatePerformanceData.parse(data);
      let seenByUsers: SeenByUser[] = [];

      if (normalizedData.seenBy.length) {
        const foundUsers = await db
          .select({
            id: schema.users.id,
            firstName: schema.users.firstName,
            lastName: schema.users.lastName,
          })
          .from(schema.users)
          .where(inArray(schema.users.id, normalizedData.seenBy))
          .orderBy(schema.users.lastName, schema.users.firstName);

        if (foundUsers.length !== normalizedData.seenBy.length) {
          const notFoundIds = normalizedData.seenBy.filter(
            (id) => !foundUsers.some((user) => user.id === id),
          );

          throw new NotFoundError({
            resourceName: 'User',
            data: { notFoundUserIds: notFoundIds },
          });
        }
        seenByUsers = foundUsers.map((user) => ({
          userId: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          review: null,
          rating: null,
        }));
      }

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

      return {
        ...performance,
        seenBy: seenByUsers,
      };
    },

    getPerformanceById: async (id: string): Promise<PerformanceWithSeenBy> => {
      const performance = await db.query.performances.findFirst({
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
    },

    getPerformances: async (args: {
      limit?: number;
      offset?: number;
    }): Promise<PerformanceWithSeenBy[]> => {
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
          asc(p.datePerformed),
          sql`${p.timePerformed} ASC NULLS FIRST`,
          asc(p.id),
        ],
        limit: args.limit,
        offset: args.offset,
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
  };
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 * Use this export for any application code that should connect to the main database
 */
export default createPerformanceService(getDb());

/**
 * Factory function to create a new user service with a custom database connection
 * Use this for testing or multi-tenancy scenarios
 */
export { createPerformanceService };
