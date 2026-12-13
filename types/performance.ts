import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { performances, seen } from '@/server/db/schema';
import { ZUser } from './user';
import { PERFORMANCE_LEVELS } from '@/types/constants';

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

/** The data for a performance, including details from the users who have seen it */
export const ZPerformanceWithSeenBy = ZDbPerformance.omit({
  createdAt: true,
}).extend({
  seenBy: z.array(ZSeenByUser),
});
export type PerformanceWithSeenBy = z.infer<typeof ZPerformanceWithSeenBy>;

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
  imageUrl: z.url('Please enter a valid URL').optional(), // Optional image URL for the performance (i.e. playbill cover or show logo)
  seenBy: z.array(z.string()), // Array of user IDs who saw this performance
});
export type CreatePerformanceData = z.infer<typeof ZCreatePerformanceData>;

export const ZUpdatePerformanceData = ZCreatePerformanceData.partial();
export type UpdatePerformanceData = z.infer<typeof ZUpdatePerformanceData>;
