import { z } from 'zod';
import { ZDbCastCredit, ZDbPerformer } from './cast';
import { ZDbPerformance } from './performance';

/** One of the roles a performer is credited with in a single performance */
export const ZPerformerRole = ZDbCastCredit.pick({
  id: true,
  role: true,
  isUnderstudy: true,
  performed: true,
});
export type PerformerRole = z.infer<typeof ZPerformerRole>;

/** A performance someone is credited in, with all of their roles in it grouped together */
export const ZPerformerPerformance = ZDbPerformance.pick({
  id: true,
  name: true,
  city: true,
  state: true,
  country: true,
  datePerformed: true,
  timePerformed: true,
}).extend({
  nameAsBilled: ZDbCastCredit.shape.nameAsBilled,
  headshotUrl: ZDbCastCredit.shape.headshotUrl,
  bio: ZDbCastCredit.shape.bio,
  roles: z.array(ZPerformerRole),
});
export type PerformerPerformance = z.infer<typeof ZPerformerPerformance>;

/** A person and every performance they're credited in */
export const ZPerformer = ZDbPerformer.omit({ createdAt: true }).extend({
  /** The headshot from the first listed performance that has one */
  headshotUrl: ZDbCastCredit.shape.headshotUrl,
  performances: z.array(ZPerformerPerformance),
});
export type Performer = z.infer<typeof ZPerformer>;

/** A person as shown in a list of performers, with just enough to identify each performance */
export const ZPerformerSummary = ZPerformer.omit({ performances: true }).extend(
  {
    performances: z.array(
      ZPerformerPerformance.pick({ id: true, name: true, datePerformed: true }),
    ),
  },
);
export type PerformerSummary = z.infer<typeof ZPerformerSummary>;
