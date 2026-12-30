import { findByName, getNameKey, isSimilarName } from '@/lib/match-names';
import type { FoundRole } from '@/types/ai';
import {
  createMemberRow,
  createRoleRow,
  type MemberRow,
  type RoleRow,
} from './cast-rows';

/** Whether a newly read cast list replaces the roles in the form, or goes after them */
export type ImportMode = 'replace' | 'add';

/** Everything in the cast form that's saved */
export interface Cast {
  members: MemberRow[];
  /** In billing order */
  roles: RoleRow[];
}

/** Two members who may be one person, printed or read two ways */
export interface SimilarMembers {
  /** Identifies the pair, to remember that the user said they're different people */
  key: string;
  /** The one listed first, whose details are kept if they're combined */
  original: MemberRow;
  /** Always someone who isn't saved yet */
  added: MemberRow;
}

/** Only for the role "Swing" alone. Does not apply to something like "Ensemble / Swing". */
const isSwing = (role: string) => /^swings?$/i.test(role.trim());

/** A member's role, ignoring case and repeated spaces but nothing else, such as accents */
const getCreditKey = (memberKey: string, role: string) =>
  JSON.stringify([memberKey, getNameKey(role)]);

/**
 * Puts a cast list the AI read into the form. Each name goes to the member with that exact name,
 * ignoring case, and otherwise becomes a new member, so a misread name never changes an existing
 * one. `findSimilarMembers` then finds the names to ask about.
 *
 * Replacing swaps every role. It also removes members that only came from an earlier photo, but
 * keeps everyone else, whether or not they're on the new list.
 *
 * `keyPrefix` must be unique to this photo, since it's used for the keys of the new rows.
 */
export function importCastList(
  cast: Cast,
  found: FoundRole[],
  { mode, keyPrefix }: { mode: ImportMode; keyPrefix: string },
): Cast {
  const members = [...cast.members];
  const roles = mode === 'add' ? [...cast.roles] : [];
  const memberKeys = new Map<string, string>();
  for (const { key, nameAsBilled } of members) {
    const nameKey = getNameKey(nameAsBilled);
    if (nameKey && !memberKeys.has(nameKey)) memberKeys.set(nameKey, key);
  }
  const creditKeys = new Set(
    roles.map((row) => getCreditKey(row.memberKey, row.role)),
  );

  found.forEach(({ name, role }, i) => {
    const nameKey = getNameKey(name);
    let memberKey = memberKeys.get(nameKey);
    if (!memberKey) {
      memberKey = `${keyPrefix}-member-${i}`;
      memberKeys.set(nameKey, memberKey);
      members.push({
        ...createMemberRow(memberKey, name),
        isFromCastList: true,
      });
    }

    // The existing row is the one kept, since the user may have edited it
    const creditKey = getCreditKey(memberKey, role);
    if (creditKeys.has(creditKey)) return;
    creditKeys.add(creditKey);
    roles.push({
      ...createRoleRow(`${keyPrefix}-role-${i}`, memberKey),
      role,
      performed: isSwing(role) ? null : true,
    });
  });

  if (mode === 'add') return { members, roles };
  const keysWithRoles = new Set(roles.map(({ memberKey }) => memberKey));
  return {
    members: members.filter(
      ({ key, isFromCastList }) => !isFromCastList || keysWithRoles.has(key),
    ),
    roles,
  };
}

/**
 * Gives a role to the person whose name was typed for it, adding them to the cast as `memberKey`.
 * Someone already in the cast is used instead of adding them twice.
 */
export function addMemberForRole(
  { members, roles }: Cast,
  roleKey: string,
  name: string,
  memberKey: string,
): Cast {
  const existing = findByName(name, members);
  return {
    members: existing
      ? members
      : [...members, createMemberRow(memberKey, name.trim().replace(/\s+/g, ' '))],
    roles: roles.map((row) =>
      row.key === roleKey
        ? { ...row, memberKey: existing?.key ?? memberKey, newMemberName: undefined }
        : row,
    ),
  };
}

/** The new members whose names differ from another's only by accents, punctuation or spaces */
export function findSimilarMembers(members: MemberRow[]): SimilarMembers[] {
  return members.flatMap((added, i) => {
    if (added.id) return [];
    const original = members
      .slice(0, i)
      .find(({ nameAsBilled }) =>
        isSimilarName(nameAsBilled, added.nameAsBilled),
      );
    return original
      ? [{ key: `${original.key} ${added.key}`, original, added }]
      : [];
  });
}

/**
 * Combines two members who are one person, under the name the user chose. Their roles are combined
 * too, keeping the original's row where both have the same one.
 */
export function combineMembers(
  { members, roles }: Cast,
  { original, added }: SimilarMembers,
  nameAsBilled: string,
): Cast {
  const originalCredits = new Set(
    roles
      .filter(({ memberKey }) => memberKey === original.key)
      .map(({ role }) => getCreditKey(original.key, role)),
  );
  return {
    members: members
      .filter(({ key }) => key !== added.key)
      .map((row) =>
        row.key === original.key
          ? {
              ...row,
              nameAsBilled,
              bio: row.bio ?? added.bio,
              headshotUrl: row.headshotUrl ?? added.headshotUrl,
            }
          : row,
      ),
    roles: roles.flatMap((row) => {
      if (row.memberKey !== added.key) return [row];
      return originalCredits.has(getCreditKey(original.key, row.role))
        ? []
        : [{ ...row, memberKey: original.key }];
    }),
  };
}
