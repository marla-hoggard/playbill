import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { performances, seen } from '@/server/db/schema';
import { ZUser } from './user';
import { PERFORMANCE_LEVELS } from '@/types/constants';
import { ZDbCastCredit, ZDbCastMember } from './cast';

/** The database schema for a performance */
export const ZDbPerformance = createSelectSchema(performances);
export type DbPerformance = z.infer<typeof ZDbPerformance>;

/** The database schema for a seen record */
export const ZDbSeen = createSelectSchema(seen);
export type DbSeen = z.infer<typeof ZDbSeen>;

/** The data for a specific user's experience with a particular performance */
export const ZSeenByUser = ZDbSeen.pick({
  userId: true,
  review: true,
  rating: true,
}).extend({
  firstName: ZUser.shape.firstName,
  lastName: ZUser.shape.lastName,
});
export type SeenByUser = z.infer<typeof ZSeenByUser>;

/** Someone in a performance's cast, whether or not their roles have been added yet */
export const ZPerformanceCastMember = ZDbCastMember.omit({
  performanceId: true,
  position: true,
  createdAt: true,
});
export type PerformanceCastMember = z.infer<typeof ZPerformanceCastMember>;

/** One line of a performance's cast list: a role, and who played it */
export const ZPerformanceCastCredit = ZDbCastCredit.omit({
  billingOrder: true,
  createdAt: true,
}).extend(ZPerformanceCastMember.omit({ id: true }).shape);
export type PerformanceCastCredit = z.infer<typeof ZPerformanceCastCredit>;

/** The data for a performance, including details from the users who have seen it */
export const ZCompletePerformance = ZDbPerformance.omit({
  createdAt: true,
}).extend({
  seenBy: z.array(ZSeenByUser),
  /** Everyone in the cast, in the order they were listed */
  castMembers: z.array(ZPerformanceCastMember),
  /** Every role, in billing order */
  castList: z.array(ZPerformanceCastCredit),
});
export type CompletePerformance = z.infer<typeof ZCompletePerformance>;

export const ZCreatePerformanceData = z.object({
  name: z.string().trim().min(1, 'Name is required'),
  venue: z
    .string()
    .trim()
    .nullable()
    .transform((data) => (data === '' ? null : data))
    .optional(),
  city: z.string().trim().min(1, 'City is required'),
  state: z.string().trim().length(2, 'State must be 2 characters'),
  country: z.string().trim().min(1, 'Country is required'),
  level: z.enum(PERFORMANCE_LEVELS).optional(),
  datePerformed: z.iso.date('Please enter a valid date'),
  timePerformed: z.iso.time('Please enter a valid time').nullable().optional(),
  imageUrl: z.url('Please enter a valid URL').nullable().optional(), // Optional image URL for the performance (i.e. playbill cover or show logo). Null removes it.
  seenBy: z.array(z.string()), // Array of user IDs who saw this performance
});
export type CreatePerformanceData = z.infer<typeof ZCreatePerformanceData>;

export const ZUpdatePerformanceData = ZCreatePerformanceData.partial();
export type UpdatePerformanceData = z.infer<typeof ZUpdatePerformanceData>;
