'use client';

import { useEffect, useRef, useState } from 'react';
import { findPossibleMatches } from '@/actions/cast';
import { getNameKey } from '@/lib/match-names';
import type { PersonMatch } from '@/types/people';

/** Waits for typing to pause, so a name is only looked up once it's written */
const DEBOUNCE_MS = 400;

/** A name to look up, and the person of the saved member it belongs to, if any */
export interface MatchQuery {
  name: string;
  /** Leaves out the people this person was marked as different from */
  personId?: string;
}

export interface PossibleMatches {
  /** The people who may be this name, or none until they've arrived */
  getMatches: (name: string, personId?: string) => PersonMatch[];
  /** True while any of the names is still being looked up */
  isChecking: boolean;
}

export interface PossibleMatchesOptions {
  /** Changing it looks every name up again, as when the user asks for a recheck */
  version?: string | number;
  /** Also suggests the people saved members were marked as different from, marked as such */
  includeRejected?: boolean;
}

// The options are part of the key, so answers from before a recheck are never read again
const getQueryKey = (
  { version = 0, includeRejected = false }: PossibleMatchesOptions,
  name: string,
  personId?: string,
) => JSON.stringify([version, includeRejected, personId ?? '', getNameKey(name)]);

/**
 * Looks up the people in other performances who may be each of these names, a batch at a time.
 * Each name is only looked up once, so going back and forth between steps, or reading a page again,
 * doesn't ask again. A new `version` looks every name up again, as when the user asks for a
 * recheck, since the people in other performances may have changed.
 */
export function usePossibleMatches(
  performanceId: string,
  queries: MatchQuery[],
  { version = 0, includeRejected = false }: PossibleMatchesOptions = {},
): PossibleMatches {
  const options = { version, includeRejected };
  const [found, setFound] = useState<Record<string, PersonMatch[]>>({});
  /** Queries already asked about, including any still waiting for an answer */
  const requested = useRef(new Set<string>());

  const unknown = [
    ...new Map(
      queries
        .map(({ name, personId }) => ({ name: name.trim(), personId }))
        .filter(({ name, personId }) => name && !(getQueryKey(options, name, personId) in found))
        .map((query) => [getQueryKey(options, query.name, query.personId), query]),
    ).values(),
  ];
  // A string, so the effect only runs again when the names to look up change
  const unknownQueries = JSON.stringify(unknown);

  useEffect(() => {
    const keyOf = ({ name, personId }: MatchQuery) =>
      getQueryKey({ version, includeRejected }, name, personId);
    const timer = setTimeout(async () => {
      const toRequest = (JSON.parse(unknownQueries) as MatchQuery[]).filter(
        (query) => !requested.current.has(keyOf(query)),
      );
      if (!toRequest.length) return;
      toRequest.forEach((query) => requested.current.add(keyOf(query)));
      try {
        const results = await findPossibleMatches({
          performanceId,
          names: toRequest,
          includeRejected,
        });
        // Answered in the order asked, so each answer goes with its query
        setFound((current) => ({
          ...current,
          ...Object.fromEntries(results.map(({ matches }, i) => [keyOf(toRequest[i]), matches])),
        }));
      } catch (error) {
        // Suggestions only help, so the user carries on without them. Asked again on the next change.
        console.error('Could not look for people from other shows:', error);
        toRequest.forEach((query) => requested.current.delete(keyOf(query)));
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [performanceId, unknownQueries, version, includeRejected]);

  return {
    getMatches: (name, personId) => found[getQueryKey(options, name.trim(), personId)] ?? [],
    isChecking: unknown.length > 0,
  };
}
