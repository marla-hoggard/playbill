import { castCredits, castMembers } from '@/server/db/schema';
import { getNameKey } from '@/lib/match-names';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { ZHeadshotSource } from '@/types/image';

/** The database schema for a cast member: one per person per performance */
export const ZDbCastMember = createSelectSchema(castMembers, {
  // A JSON column, which would otherwise accept any JSON
  headshotSource: ZHeadshotSource.nullable(),
});
export type DbCastMember = z.infer<typeof ZDbCastMember>;

/**
 * The database schema for a cast credit: one role played by a cast member
 * Note: Some cast lists assign multiple roles as a single credit, like Marquis de Lafeyette / Thomas Jefferson.
 * In that case, a single cast credit may represent multiple roles, to preserve the original billing. We will follow the program's billing.
 */
export const ZDbCastCredit = createSelectSchema(castCredits);
export type DbCastCredit = z.infer<typeof ZDbCastCredit>;

const ZNameAsBilled = z.string().trim().min(1, 'Name as billed is required');

/**
 * People the user said are not this member, from the suggested matches. Saved as distinctions once
 * the member's own person is known, so they aren't suggested again.
 */
const ZRejectedPersonIds = z.array(z.string().min(1)).optional();

const ZRoleFields = z.object({
  role: z.string().trim().min(1, 'Role is required'),
  isUnderstudy: z.boolean(),
  performed: z.boolean().nullable(),
});

export const ZWriteCastMember = z.object({
  id: z.string().min(1).optional(), // Included if editing an existing member
  /**
   * Links to an existing person. If omitted, an existing member keeps theirs, and a new member gets
   * a new person. If editing an existing member, providing a new personId here
   * serves as a "merge" action, combining the old and new person into one.
   * The value here is the personId to keep, while the previous value will be removed/converted everywhere.
   */
  personId: z.string().min(1).optional(),
  rejectedPersonIds: ZRejectedPersonIds,
  nameAsBilled: ZNameAsBilled,
  // Null removes the headshot or bio. If omitted, an existing member keeps theirs
  headshotUrl: z.string().nullable().optional(),
  bio: z.string().nullable().optional(),
});
export type WriteCastMember = z.infer<typeof ZWriteCastMember>;

export const ZWriteCastRole = ZRoleFields.extend({
  id: z.string().min(1).optional(), // Included if editing an existing credit
  /** Which of the submitted members plays it. A name, because new members don't have an id yet. */
  nameAsBilled: z.string().trim().min(1, 'Choose a cast member'),
});
export type WriteCastRole = z.infer<typeof ZWriteCastRole>;

/** A performance's entire cast. Saving it removes any members and roles that aren't included. */
export const ZSaveCastPayload = z
  .object({
    performanceId: z.string().min(1),
    members: z.array(ZWriteCastMember),
    /** In billing order */
    roles: z.array(ZWriteCastRole),
  })
  .superRefine(({ members, roles }, ctx) => {
    const names = new Set<string>();
    members.forEach(({ nameAsBilled }, i) => {
      const key = getNameKey(nameAsBilled);
      if (key && names.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['members', i, 'nameAsBilled'],
          message: 'This name is already in the cast',
        });
      }
      names.add(key);
    });
    roles.forEach(({ nameAsBilled }, i) => {
      const key = getNameKey(nameAsBilled);
      if (key && !names.has(key)) {
        ctx.addIssue({
          code: 'custom',
          path: ['roles', i, 'nameAsBilled'],
          message: 'This person is not in the cast',
        });
      }
    });
    for (const [field, items] of [
      ['members', members],
      ['roles', roles],
    ] as const) {
      const ids = items.flatMap(({ id }) => (id ? [id] : []));
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'The same record can only appear once',
        });
      }
    }
  });
export type SaveCastPayload = z.infer<typeof ZSaveCastPayload>;

/**
 * Someone named on one page of a playbill, to match to a cast member or add as a new one.
 * See `findByName` for how names are matched.
 */
const ZImportedName = z.object({
  nameAsBilled: ZNameAsBilled,
  /** The member this is, when the user has matched them by hand */
  castMemberId: z.string().min(1).optional(),
  /** The user has confirmed that someone who isn't in the cast yet should be added */
  isConfirmedNew: z.boolean().optional(),
});

export const ZImportCastMembersPayload = z.object({
  performanceId: z.string().min(1),
  members: z.array(
    ZImportedName.extend({
      /** Links to an existing person. If editing an existing member, providing a different personId here
       * serves as a "merge" action, combining the old and new person into the provided personId. */
      personId: z.string().min(1).optional(),
      rejectedPersonIds: ZRejectedPersonIds,
      // An import only ever adds or replaces a headshot, so there's no null to remove it
      headshotUrl: z.string().min(1).optional(),
      /** Where `headshotUrl` was cropped from. Only with `headshotUrl`, which replaces any old one */
      headshotSource: ZHeadshotSource.optional(),
      /**
       * Replaces the member's bio. Null or blank removes it, as when the user empties a bio they
       * were checking. If omitted, the member keeps theirs.
       */
      bio: z.string().trim().nullable().optional(),
    }).refine(
      ({ headshotUrl, headshotSource }) => !headshotSource || headshotUrl,
      {
        message: 'A headshot source needs its headshot',
        path: ['headshotSource'],
      },
    ),
  ),
});
export type ImportCastMembersPayload = z.infer<
  typeof ZImportCastMembersPayload
>;

export const ZImportCastRolesPayload = z.object({
  performanceId: z.string().min(1),
  /** In billing order */
  roles: z.array(ZImportedName.extend(ZRoleFields.shape)),
});
export type ImportCastRolesPayload = z.infer<typeof ZImportCastRolesPayload>;
