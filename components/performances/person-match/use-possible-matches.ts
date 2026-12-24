'use client';

import { useEffect, useRef, useState } from 'react';
import { findPossibleMatches } from '@/actions/cast';
import { getNameKey } from '@/lib/match-names';
import type { PersonMatch } from '@/types/people';

/** Waits for typing to pause, so a name is only looked up once it's written */
const DEBOUNCE_MS = 400;

/**
 * Looks up the people in other performances who may be each of these names, a batch at a time.
 * Each name is only looked up once, so going back and forth between steps, or reading a page again,
 * doesn't ask again. Returns the matches by name, as `getNameKey` gives it, once they've arrived.
 */
export function usePossibleMatches(
  performanceId: string,
  names: string[],
): Record<string, PersonMatch[]> {
  const [found, setFound] = useState<Record<string, PersonMatch[]>>({});
  /** Names already asked about, including any still waiting for an answer */
  const requested = useRef(new Set<string>());

  const unknown = [
    ...new Map(
      names
        .map((name) => name.trim())
        .filter((name) => name && !(getNameKey(name) in found))
        .map((name) => [getNameKey(name), name]),
    ).values(),
  ];
  // A string, so the effect only runs again when the names to look up change
  const unknownNames = JSON.stringify(unknown);

  useEffect(() => {
    const timer = setTimeout(async () => {
      const toRequest = (JSON.parse(unknownNames) as string[]).filter(
        (name) => !requested.current.has(getNameKey(name)),
      );
      if (!toRequest.length) return;
      toRequest.forEach((name) => requested.current.add(getNameKey(name)));
      try {
        const results = await findPossibleMatches({
          performanceId,
          names: toRequest.map((name) => ({ name })),
        });
        setFound((current) => ({
          ...current,
          ...Object.fromEntries(results.map(({ name, matches }) => [getNameKey(name), matches])),
        }));
      } catch (error) {
        // Suggestions only help, so the user carries on without them. Asked again on the next change.
        console.error('Could not look for people from other shows:', error);
        toRequest.forEach((name) => requested.current.delete(getNameKey(name)));
      }
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [performanceId, unknownNames]);

  return found;
}
