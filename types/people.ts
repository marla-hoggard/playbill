import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { people } from '@/server/db/schema';
import { ZDbCastCredit, ZDbCastMember } from './cast';
import { ZDbPerformance } from './performance';

/** The database schema for the people table: one per person, across every performance they're in */
export const ZDbPerson = createSelectSchema(people);
export type DbPerson = z.infer<typeof ZDbPerson>;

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
  nameAsBilled: ZDbCastMember.shape.nameAsBilled,
  headshotUrl: ZDbCastMember.shape.headshotUrl,
  bio: ZDbCastMember.shape.bio,
  roles: z.array(ZPerformerRole),
});
export type PerformerPerformance = z.infer<typeof ZPerformerPerformance>;

/** A person and every performance they're credited in */
export const ZPerformer = ZDbPerson.omit({ createdAt: true }).extend({
  /** The headshot from the first listed performance that has one */
  headshotUrl: ZDbCastMember.shape.headshotUrl,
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

/** Names to look for among the people in other performances */
export const ZFindPossibleMatchesPayload = z.object({
  /** The performance being edited, whose cast is never suggested */
  performanceId: z.string().min(1),
  names: z
    .array(
      z.object({
        name: z.string().trim().min(1),
        /**
         * The person of a saved member being checked, so the people they were marked as different
         * from are left out. Omitted for a name that isn't saved yet.
         */
        personId: z.string().min(1).optional(),
      }),
    )
    .max(200),
  /**
   * Also suggests the people each saved member was marked as different from, marked `wasRejected`,
   * for the user to look at again
   */
  includeRejected: z.boolean().optional(),
});
export type FindPossibleMatchesPayload = z.infer<
  typeof ZFindPossibleMatchesPayload
>;

/**
 * How closely a suggested person's name matches: the same name ignoring case and spaces, the same
 * apart from accents and punctuation, or by the word rules in `matchNames`
 */
export const ZMatchStrength = z.enum(['exact', 'loose', 'similar']);
export type MatchStrength = z.infer<typeof ZMatchStrength>;

/** One performance a suggested person is in, to help tell whether they're the same person */
export const ZMatchAppearance = ZPerformerPerformance.pick({
  id: true,
  name: true,
  datePerformed: true,
  nameAsBilled: true,
  headshotUrl: true,
  bio: true,
  roles: true,
});
export type MatchAppearance = z.infer<typeof ZMatchAppearance>;

/** Someone from other performances who may be the person with the name being checked */
export const ZPersonMatch = z.object({
  personId: z.string(),
  strength: ZMatchStrength,
  /** Every performance they're in, most recent first */
  appearances: z.array(ZMatchAppearance),
  /** The user marked them as different before. Only sent when asked to include them. */
  wasRejected: z.boolean().optional(),
});
export type PersonMatch = z.infer<typeof ZPersonMatch>;

/** The people who may match one of the names checked, best match first */
export const ZNameMatches = z.object({
  name: z.string(),
  matches: z.array(ZPersonMatch),
});
export type NameMatches = z.infer<typeof ZNameMatches>;
