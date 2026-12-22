import { findByName } from '@/lib/match-names';
import type { ImportCastMembersPayload } from '@/types/cast';
import type { FoundBio } from '@/types/ai';

/** Who a bio is saved for: a cast member's id, `NEW` to add the person to the cast, or nobody */
export type BioTarget = string | typeof NEW_MEMBER | null;

export const NEW_MEMBER = 'new';

/** One bio the AI read, as the user checks it */
export interface ReviewBio {
  key: string;
  /** As read */
  name: string;
  /** As read. Shown to help decide about someone who isn't in the cast. */
  role: string;
  /** Editable */
  bio: string;
  target: BioTarget;
  /**
   * The cast member it matched by name, kept while the user leaves it out. Null for someone who
   * isn't in the cast, whom the user can place.
   */
  matchedId: string | null;
}

interface Member {
  id: string;
  nameAsBilled: string;
}

/**
 * Matches each bio the AI read to the cast member with that name, as `findByName` matches names.
 * Anyone else, usually the creative team, is left out until the user says otherwise. If two bios
 * match one member, only the first is used, since a member has one bio.
 */
export function matchBios(found: FoundBio[], members: Member[], keyPrefix: string): ReviewBio[] {
  const matchedIds = new Set<string>();
  return found.map(({ name, role, bio }, i) => {
    const member = findByName(name, members);
    const matchedId = member && !matchedIds.has(member.id) ? member.id : null;
    if (member) matchedIds.add(member.id);
    return { key: `${keyPrefix}-${i}`, name, role, bio, target: matchedId, matchedId };
  });
}

/** The members who have no bio among the ones read, to show the user who may be missing */
export function findMembersWithoutBios<T extends Member>(bios: ReviewBio[], members: T[]): T[] {
  const ids = new Set(bios.map(({ target }) => target));
  return members.filter(({ id }) => !ids.has(id));
}

/** What's wrong with each bio that would be saved, by key. An empty bio is fine: it removes one. */
export function getBioErrors(bios: ReviewBio[], members: Member[]): Record<string, string> {
  const errors: Record<string, string> = {};
  const seen = new Set<string>();
  for (const { key, name, target } of bios) {
    if (target === null) continue;
    if (target === NEW_MEMBER && findByName(name, members)) {
      errors[key] = `${name} is already in the cast. Choose them instead.`;
    } else if (target !== NEW_MEMBER && seen.has(target)) {
      errors[key] = 'Another bio is already going to this cast member';
    }
    if (target !== NEW_MEMBER) seen.add(target);
  }
  return errors;
}

/** The bios to save, for `importBios`. An emptied bio is sent as null, which removes the saved one. */
export function toImportPayload(
  performanceId: string,
  bios: ReviewBio[],
  members: Member[],
): ImportCastMembersPayload {
  return {
    performanceId,
    members: bios.flatMap(({ name, bio, target }): ImportCastMembersPayload['members'] => {
      if (target === null) return [];
      if (target === NEW_MEMBER) {
        return [{ nameAsBilled: name.trim(), isConfirmedNew: true, bio: bio.trim() || null }];
      }
      const member = members.find(({ id }) => id === target);
      return member
        ? [{ nameAsBilled: member.nameAsBilled, castMemberId: member.id, bio: bio.trim() || null }]
        : [];
    }),
  };
}
