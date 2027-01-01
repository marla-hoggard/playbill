import type { MatchStrength } from '@/types/people';
import { areNicknames, getNicknames } from './nicknames';

/**
 * Identifies a name within one cast. Two members of the same cast can't share a key, which is also
 * enforced by the database, except that it doesn't ignore repeated spaces.
 */
export function getNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Letters that have no accent to remove, but that Postgres's unaccent() turns into plain ones */
const PLAIN_LETTERS: Record<string, string> = {
  ø: 'o',
  ł: 'l',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};

/**
 * Keeps only letters and numbers, without accents, for a name or one word of it: "José
 * Ellery-Vance*" becomes "joseelleryvance". Letters like ø become plain ones too, as with Postgres's
 * unaccent(), which the search for suggested matches uses: "Søren" becomes "soren".
 */
function getLooseNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/[øłæœßđðþı]/g, (letter) => PLAIN_LETTERS[letter])
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * Finds who a name refers to within one cast. Parts of a playbill can print a name differently, so
 * this falls back to ignoring accents, punctuation and spaces, unless that fits more than one person.
 */
export function findByName<T extends { nameAsBilled: string }>(
  name: string,
  members: T[],
): T | undefined {
  const key = getNameKey(name);
  const exact = members.find((m) => getNameKey(m.nameAsBilled) === key);
  if (exact) return exact;

  const looseKey = getLooseNameKey(name);
  if (!looseKey) return undefined;
  const matches = members.filter(
    (m) => getLooseNameKey(m.nameAsBilled) === looseKey,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Whether two different names are the same apart from accents, punctuation and spaces, so they may
 * be one person printed, or read, two ways: "Chloe Cheers" and "Chloë Cheers".
 */
export function isSimilarName(a: string, b: string): boolean {
  const looseKey = getLooseNameKey(a);
  return (
    looseKey !== '' && looseKey === getLooseNameKey(b) && getNameKey(a) !== getNameKey(b)
  );
}

/** Written after a comma within a name, as in "Al Carter, Jr." */
const NAME_SUFFIX = /^(jr|sr|ii|iii|iv)\.?$/i;

/**
 * Reads a list of names separated by new lines or commas, skipping blanks and repeated names.
 * A suffix after a comma, as in "Al Carter, Jr.", stays part of the name before it.
 */
export function parseNames(text: string): string[] {
  const parts: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    for (const part of line.split(',')) {
      const name = part.trim().replace(/\s+/g, ' ');
      const previous = parts.at(-1);
      if (NAME_SUFFIX.test(name) && previous) {
        parts[parts.length - 1] = `${previous}, ${name}`;
      } else {
        parts.push(name);
      }
    }
  }

  const names = new Map<string, string>();
  for (const name of parts) {
    const key = getNameKey(name);
    if (name && !names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

/**
 * Tidies a name read from a photo: one line, single spaces, and no spaces just inside quotes,
 * which AI reading sometimes adds around a nickname: `Takia “ Tiki” Hopson` becomes
 * `Takia “Tiki” Hopson`. The quote marks themselves are kept as printed.
 *
 * Also puts a Roman numeral at the end back in capitals, since an AI giving normal capitalization
 * to a name printed in capitals can write "JOHN SMITH IV" as "John Smith Iv".
 */
export function tidyName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/([“‘])\s+/g, '$1')
    .replace(/\s+([”’])/g, '$1')
    .replace(/"\s*([^"]*?)\s*"/g, '"$1"')
    .trim()
    .replace(/\s(ii|iii|iv)$/i, (numeral) => numeral.toUpperCase());
}

/** The first letters of someone's first and last names, leaving out a suffix such as "Jr." or "IV" */
export function getInitials(name: string): string {
  const words = name.trim().replace(TRAILING_SUFFIX, '').split(/\s+/);
  const first = words[0];
  const last = words.length > 1 ? words[words.length - 1] : '';
  return [first, last]
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

/*
 * Suggesting that cast members of different performances may be one person. Unlike `findByName`,
 * which must be sure, these favor finding every likely match: the user checks each suggestion
 * against the headshots. A name can change between programs in a few ways that these allow for:
 * a middle name or initial added or dropped, a nickname, a surname joined to another by marriage,
 * and a misread letter or two. Accents never count.
 */


/** How two given names matched, best first */
const GIVEN_MATCHES = ['same', 'prefix', 'initial', 'nickname'] as const;
type GivenMatch = (typeof GIVEN_MATCHES)[number];

export interface NameComparison {
  strength: MatchStrength;
  /** How many letters the surnames differ by */
  surnameDistance: number;
  /** The best way any of their given names matched */
  givenMatch: GivenMatch;
}

interface GivenName {
  text: string;
  isInitial: boolean;
}

interface NameParts {
  /** Every word before the surname, and any nickname in quotes. Empty for a one-word name */
  givenNames: GivenName[];
  /** The forms the surname may take: the last word, its hyphenated parts, and the words before it joined on, as in "delacruz" */
  surnames: string[];
  /** Where another name's surname may appear: any run of words after the first, joined, and their hyphenated parts */
  laterWords: string[];
  /** A suffix after the name, lowercase without a period: "jr", "sr", "ii", "iii" or "iv" */
  suffix: string | null;
}

/** A nickname in double quotes, or in curly single quotes, which an apostrophe as in O’Brien isn't */
const QUOTED = /[“"‘]([^”"’]+)[”"’]/g;
/** A suffix at the end of a name, as in "Al Carter, Jr." */
const TRAILING_SUFFIX = /,?\s+(jr|sr|ii|iii|iv)\.?\s*$/i;
/** Initials written with periods: "J." or "J.R." */
const DOTTED_INITIALS = /^(\p{L}\.)+\p{L}?$/u;
/** Initials written in capitals without periods, as in "JT Smith" */
const CAPITAL_INITIALS = /^\p{Lu}{2,3}$/u;

function parseName(name: string): NameParts {
  const quoted: string[] = [];
  const unquoted = name.replace(QUOTED, (_, nickname: string) => {
    quoted.push(...nickname.split(/\s+/));
    return ' ';
  });
  const suffix = unquoted.match(TRAILING_SUFFIX)?.[1].toLowerCase() ?? null;

  const raws = unquoted
    .replace(TRAILING_SUFFIX, '')
    .split(/[\s,]+/)
    .filter(Boolean);
  // In a name printed all in capitals, "AL CARTER", there's no telling a short name from initials
  const isAllCapitals = !/\p{Ll}/u.test(unquoted);
  const words = raws.flatMap(
    (raw, i): (GivenName & { parts: string[] })[] => {
      const isInitials =
        DOTTED_INITIALS.test(raw) ||
        (i < raws.length - 1 && !isAllCapitals && CAPITAL_INITIALS.test(raw));
      if (isInitials) {
        return [...raw.replace(/\./g, '')]
          .map(getLooseNameKey)
          .filter(Boolean)
          .map((text) => ({ text, isInitial: true, parts: [] }));
      }
      const text = getLooseNameKey(raw);
      if (!text) return [];
      const parts = raw.split(/[-‐–]/).map(getLooseNameKey).filter(Boolean);
      return [{ text, isInitial: text.length === 1, parts: parts.length > 1 ? parts : [] }];
    },
  );
  if (words.length < 2) {
    return { givenNames: [], surnames: [], laterWords: [], suffix };
  }

  // Initials are never part of a surname, and joined to one, as in "tsmith", they'd only add noise
  const later = words.slice(1).filter(({ isInitial }) => !isInitial);
  const runs = later.flatMap((_, start) =>
    later.slice(start).map((__, i) =>
      later
        .slice(start, start + i + 1)
        .map(({ text }) => text)
        .join(''),
    ),
  );
  const last = words[words.length - 1];
  return {
    givenNames: [
      ...words.slice(0, -1).map(({ text, isInitial }) => ({ text, isInitial })),
      ...quoted
        .map(getLooseNameKey)
        .filter(Boolean)
        .map((text) => ({ text, isInitial: text.length === 1 })),
    ],
    surnames: [
      ...later.map((_, start) =>
        later
          .slice(start)
          .map(({ text }) => text)
          .join(''),
      ),
      ...last.parts,
    ],
    laterWords: [...runs, ...later.flatMap(({ parts }) => parts)],
    suffix,
  };
}

/** The number of letters to add, remove or change to turn one word into the other */
function getEditDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * How many letters two surnames may differ by and still be one, for a misread or misprinted
 * letter: none in short names, where one letter makes a different name, like Lee and Leo
 */
function getAllowedDistance(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  if (length >= 8) return 2;
  return length >= 4 ? 1 : 0;
}

/** The fewest letters by which either name's surname differs from a word in the other, or null if none is close */
function compareSurnames(a: NameParts, b: NameParts): number | null {
  let best: number | null = null;
  for (const [surnames, laterWords] of [
    [a.surnames, b.laterWords],
    [b.surnames, a.laterWords],
  ]) {
    for (const surname of surnames) {
      for (const word of laterWords) {
        const distance = getEditDistance(surname, word);
        if (
          distance <= getAllowedDistance(surname, word) &&
          (best === null || distance < best)
        ) {
          best = distance;
        }
      }
    }
  }
  return best;
}

function compareGivenName(a: GivenName, b: GivenName): GivenMatch | null {
  if (a.isInitial || b.isInitial) {
    return a.text[0] === b.text[0] ? 'initial' : null;
  }
  if (a.text === b.text) return 'same';
  const [shorter, longer] = a.text.length < b.text.length ? [a.text, b.text] : [b.text, a.text];
  if (shorter.length >= 3 && longer.startsWith(shorter)) return 'prefix';
  return areNicknames(a.text, b.text) ? 'nickname' : null;
}

const betterGivenMatch = (a: GivenMatch | null, b: GivenMatch | null) =>
  a === null || (b !== null && GIVEN_MATCHES.indexOf(b) < GIVEN_MATCHES.indexOf(a)) ? b : a;

/**
 * The best match between the given names: the first names, which may be an initial for the
 * other's name, or any two full given names, so a middle name can match a first name.
 */
function compareGivenNames(a: NameParts, b: NameParts): GivenMatch | null {
  let best = compareGivenName(a.givenNames[0], b.givenNames[0]);
  for (const givenA of a.givenNames) {
    for (const givenB of b.givenNames) {
      if (givenA.isInitial || givenB.isInitial) continue;
      best = betterGivenMatch(best, compareGivenName(givenA, givenB));
    }
  }
  return best;
}

/**
 * Whether two names may be one person, and how closely they match. Besides the same name, ignoring
 * case, accents and punctuation, they match when both of these are true:
 * - A surname is shared: the last word of either is among the other's words after the first,
 *   joined or hyphenated in any way, misspelled by a letter in a long name or two in a longer one
 * - A given name is shared: the first names, or any first, middle or quoted names. A name matches
 *   the same name, a name it starts (Chris, Christopher), a nickname for it (Bob, Robert), or its
 *   initial when it's the first name
 *
 * Different suffixes never match, since Jr. and Sr. are two people, but a suffix on only one name
 * does, since it may just have been left off. A one-word name only matches the same name.
 */
export function matchNames(a: string, b: string): NameComparison | null {
  if (getNameKey(a) === getNameKey(b)) {
    return { strength: 'exact', surnameDistance: 0, givenMatch: 'same' };
  }
  if (isSimilarName(a, b)) {
    return { strength: 'loose', surnameDistance: 0, givenMatch: 'same' };
  }
  const partsA = parseName(a);
  const partsB = parseName(b);
  if (!partsA.givenNames.length || !partsB.givenNames.length) return null;
  if (partsA.suffix && partsB.suffix && partsA.suffix !== partsB.suffix) {
    return null;
  }

  const surnameDistance = compareSurnames(partsA, partsB);
  if (surnameDistance === null) return null;
  const givenMatch = compareGivenNames(partsA, partsB);
  if (givenMatch === null) return null;
  return { strength: 'similar', surnameDistance, givenMatch };
}

/** Sorts the closer match first: by strength, then surname, then given names */
export function compareNameMatches(a: NameComparison, b: NameComparison): number {
  const strengths: MatchStrength[] = ['exact', 'loose', 'similar'];
  return (
    strengths.indexOf(a.strength) - strengths.indexOf(b.strength) ||
    a.surnameDistance - b.surnameDistance ||
    GIVEN_MATCHES.indexOf(a.givenMatch) - GIVEN_MATCHES.indexOf(b.givenMatch)
  );
}

/**
 * The words to look for among saved names, to find every name `matchNames` could match: each word,
 * its hyphenated parts, quoted nicknames, and the names listed with any given name as nicknames.
 * Leaves out initials, which would match nearly every name.
 */
export function getSearchWords(name: string): string[] {
  const parts = parseName(name);
  const words = parts.givenNames.length
    ? [
        ...parts.givenNames.flatMap(({ text, isInitial }) =>
          isInitial ? [] : [text, ...getNicknames(text)],
        ),
        ...parts.laterWords,
      ]
    : [getLooseNameKey(name)];
  return [...new Set(words)].filter((word) => word.length > 1);
}
