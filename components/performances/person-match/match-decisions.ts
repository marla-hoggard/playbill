import { getNameKey } from '@/lib/match-names';
import type { PersonMatch } from '@/types/people';

/** What the user said about the people suggested for one name */
export interface MatchDecision {
  /** The person they said this is, kept whole to show who it is even if they stop being suggested */
  linked?: PersonMatch;
  /** The people they said this isn't, kept whole to show who they are, to undo */
  rejected: PersonMatch[];
}

/**
 * Decisions by name, as `getNameKey` gives it, rather than by row: rows can be replaced, as when the
 * AI reads a page again, while the name stays the same. `renameDecision` moves one with its name.
 */
export type MatchDecisions = Record<string, MatchDecision>;

const EMPTY: MatchDecision = { rejected: [] };

export const getDecision = (decisions: MatchDecisions, name: string): MatchDecision =>
  decisions[getNameKey(name)] ?? EMPTY;

const setDecision = (
  decisions: MatchDecisions,
  name: string,
  update: (decision: MatchDecision) => MatchDecision,
): MatchDecisions => {
  const key = getNameKey(name);
  return { ...decisions, [key]: update(decisions[key] ?? EMPTY) };
};

/** True once the user has said who a name is, or isn't */
export const hasAnswers = ({ linked, rejected }: MatchDecision): boolean =>
  !!linked || rejected.length > 0;

export const linkPerson = (decisions: MatchDecisions, name: string, match: PersonMatch) =>
  setDecision(decisions, name, (decision) => ({
    linked: match,
    rejected: decision.rejected.filter(({ personId }) => personId !== match.personId),
  }));

export const unlinkPerson = (decisions: MatchDecisions, name: string) =>
  setDecision(decisions, name, ({ rejected }) => ({ rejected }));

export const rejectPerson = (decisions: MatchDecisions, name: string, match: PersonMatch) =>
  setDecision(decisions, name, (decision) => ({
    ...(decision.linked?.personId !== match.personId && { linked: decision.linked }),
    rejected: [
      ...decision.rejected.filter(({ personId }) => personId !== match.personId),
      match,
    ],
  }));

/** Takes back a "Not them" that hasn't been saved, so that person is suggested again */
export const unrejectPerson = (decisions: MatchDecisions, name: string, personId: string) =>
  setDecision(decisions, name, (decision) => ({
    ...decision,
    rejected: decision.rejected.filter((match) => match.personId !== personId),
  }));

/**
 * Moves a name's decision to its new spelling, since fixing a typo doesn't change who someone is.
 * A decision already made for the new spelling is kept instead.
 */
export function renameDecision(
  decisions: MatchDecisions,
  oldName: string,
  newName: string,
): MatchDecisions {
  const oldKey = getNameKey(oldName);
  const newKey = getNameKey(newName);
  if (oldKey === newKey || !decisions[oldKey]) return decisions;
  const { [oldKey]: decision, ...rest } = decisions;
  return newKey && !rest[newKey] ? { ...rest, [newKey]: decision } : rest;
}

/**
 * The people still to ask about for a name: not marked as different, and not linked to another
 * name, since one person can only be in a cast once
 */
export function getOpenMatches(
  matches: PersonMatch[],
  decision: MatchDecision,
  linkedElsewhere: Set<string>,
): PersonMatch[] {
  if (decision.linked) return [];
  return matches.filter(
    ({ personId }) =>
      !decision.rejected.some((match) => match.personId === personId) &&
      !linkedElsewhere.has(personId),
  );
}

/**
 * The people linked to the other names in the form. Only names still in it count, since a removed
 * row's decision is kept in case its name comes back.
 */
export function getLinkedElsewhere(
  decisions: MatchDecisions,
  name: string,
  names: string[],
): Set<string> {
  const key = getNameKey(name);
  return new Set(
    names.flatMap((other) => {
      const otherKey = getNameKey(other);
      const linked = otherKey !== key && decisions[otherKey]?.linked;
      return linked ? [linked.personId] : [];
    }),
  );
}

/** The fields that save a name's decision with a new cast member */
export function toPersonFields(
  decisions: MatchDecisions,
  name: string,
): { personId?: string; rejectedPersonIds?: string[] } {
  const { linked, rejected } = getDecision(decisions, name);
  const rejectedPersonIds = rejected.map(({ personId }) => personId);
  return {
    ...(linked && { personId: linked.personId }),
    ...(rejectedPersonIds.length > 0 && { rejectedPersonIds }),
  };
}
