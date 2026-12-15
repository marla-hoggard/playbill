import { castCredits, people } from '@/server/db/schema';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';

/** The database schema for a cast credit */
export const ZDbCastCredit = createSelectSchema(castCredits);
export type DbCastCredit = z.infer<typeof ZDbCastCredit>;

/** The database schema for the people table */
export const ZDbPerformer = createSelectSchema(people);
export type DbPerformer = z.infer<typeof ZDbPerformer>;

export const ZWriteCastCredit = z.object({
  id: z.string().min(1).optional(), // Included if editing an existing row
  personId: z.string().min(1).nullable().optional(), // A new person will be created if omitted or null
  nameAsBilled: z.string().trim().min(1, 'Name as billed is required'),
  role: z.string().trim().min(1, 'Role is required'),
  bio: z.string().nullable().optional(),
  isUnderstudy: z.boolean(),
  performed: z.boolean().nullable(),
  headshotUrl: z.string().nullable().optional(),
});
export type WriteCastCredit = z.infer<typeof ZWriteCastCredit>;

export const ZSetCastListPayload = z.object({
  performanceId: z.string().min(1),
  castList: z.array(ZWriteCastCredit).refine(
    (credits) => {
      const ids = credits.flatMap((credit) => (credit.id ? [credit.id] : []));
      return new Set(ids).size === ids.length;
    },
    { message: 'Each cast credit can only appear once' },
  ),
});
export type SetCastListPayload = z.infer<typeof ZSetCastListPayload>;
