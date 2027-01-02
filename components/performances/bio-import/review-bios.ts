import {
  type MatchDecisions,
  toPersonFields,
} from '@/components/performances/person-match/match-decisions';
import { findByName } from '@/lib/match-names';
import type { ImportCastMembersPayload } from '@/types/cast';
import type { FoundBio } from '@/types/ai';

/** A bio as the AI read it from a photo */
export interface ReadBio {
  /** As read, which can differ from the member's name */
  name: string;
  /** As read. Only shown, to help tell who someone is, and never saved. */
  role: string;
}

/** One cast member's bio, as the user edits it */
export interface BioRow {
  memberId: string;
  nameAsBilled: string;
  /** The saved bio, or empty when there's none */
  saved: string;
  /** Editable */
  text: string;
  /** Set when `text` was read from a photo, until the user puts the saved bio back */
  read?: ReadBio;
}

/** Who a bio for someone who isn't in the cast goes to, if anyone */
export type OtherTarget = { type: 'none' } | { type: 'new' } | { type: 'member'; memberId: string };

/** A bio read for someone who isn't in the cast, usually the creative team */
export interface OtherBio extends ReadBio {
  key: string;
  /** Editable, for when they're added to the cast */
  bio: string;
  target: OtherTarget;
}

interface Member {
  id: string;
  nameAsBilled: string;
  bio: string | null;
}

/** A row for every cast member, in cast order, with their saved bio */
export function createBioRows(members: Member[]): BioRow[] {
  return members.map(({ id, nameAsBilled, bio }) => ({
    memberId: id,
    nameAsBilled,
    saved: bio ?? '',
    text: bio ?? '',
  }));
}

/** Puts a row's saved bio back, dropping anything read from a photo */
export const restoreSaved = (row: BioRow): BioRow => ({
  memberId: row.memberId,
  nameAsBilled: row.nameAsBilled,
  saved: row.saved,
  text: row.saved,
});

/**
 * Fills in the bios read from photos. Each goes to the cast member with that name, as `findByName`
 * matches names, replacing anything read from an earlier photo but keeping what the user typed for
 * anyone who isn't on these pages. Anyone else, and a second bio for one member, is returned in
 * `others`, left out until the user says otherwise.
 */
export function applyReadBios(
  rows: BioRow[],
  found: FoundBio[],
  keyPrefix: string,
): { rows: BioRow[]; others: OtherBio[] } {
  const next = rows.map((row) => (row.read ? restoreSaved(row) : row));
  const members = next.map((row) => ({ ...row, id: row.memberId }));
  const filled = new Set<string>();
  const others: OtherBio[] = [];

  found.forEach(({ name, role, bio }, i) => {
    const member = findByName(name, members);
    if (member && !filled.has(member.id)) {
      filled.add(member.id);
      const index = next.findIndex(({ memberId }) => memberId === member.id);
      next[index] = { ...next[index], text: bio, read: { name, role } };
    } else {
      others.push({ key: `${keyPrefix}-${i}`, name, role, bio, target: { type: 'none' } });
    }
  });
  return { rows: next, others };
}

/**
 * Sends a bio read for someone who isn't in the cast to `target` instead, such as a member whose
 * name was misread. A member it was given to before gets their saved bio back.
 */
export function retargetOther(
  rows: BioRow[],
  others: OtherBio[],
  key: string,
  target: OtherTarget,
): { rows: BioRow[]; others: OtherBio[] } {
  const other = others.find((bio) => bio.key === key);
  if (!other) return { rows, others };
  const previous = other.target;
  return {
    rows: rows.map((row) => {
      if (target.type === 'member' && row.memberId === target.memberId) {
        return { ...row, text: other.bio, read: { name: other.name, role: other.role } };
      }
      if (previous.type === 'member' && row.memberId === previous.memberId)
        return restoreSaved(row);
      return row;
    }),
    others: others.map((bio) => (bio.key === key ? { ...bio, target } : bio)),
  };
}

/** Whether a row would change the member's saved bio */
export const isChanged = (row: BioRow) => row.text.trim() !== row.saved.trim();

/** What's wrong with each bio for someone who isn't in the cast, by key */
export function getOtherErrors(others: OtherBio[], rows: BioRow[]): Record<string, string> {
  const members = rows.map(({ nameAsBilled }) => ({ nameAsBilled }));
  const errors: Record<string, string> = {};
  for (const { key, name, target } of others) {
    if (target.type === 'new' && findByName(name, members)) {
      errors[key] = `${name} is already in the cast. Choose them instead.`;
    }
  }
  return errors;
}

/**
 * The changes to save, for `importBios`: each changed bio, with an emptied one as null, which
 * removes it, and each person the user added to the cast, with what the user said about the people
 * from other shows they may be. Nobody else is included, so nobody else changes.
 */
export function toImportPayload(
  performanceId: string,
  rows: BioRow[],
  others: OtherBio[],
  decisions: MatchDecisions = {},
): ImportCastMembersPayload {
  return {
    performanceId,
    members: [
      ...rows.filter(isChanged).map(({ memberId, nameAsBilled, text }) => ({
        nameAsBilled,
        castMemberId: memberId,
        bio: text.trim() || null,
      })),
      ...others
        .filter(({ target }) => target.type === 'new')
        .map(({ name, bio }) => ({
          nameAsBilled: name.trim(),
          isConfirmedNew: true,
          bio: bio.trim() || null,
          ...toPersonFields(decisions, name),
        })),
    ],
  };
}
