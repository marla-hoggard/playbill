/**
 * Identifies a name within one cast. Two members of the same cast can't share a key, which is also
 * enforced by the database, except that it doesn't ignore repeated spaces.
 */
export function getNameKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Keeps only letters and numbers, without accents: "José Ellery-Vance*" becomes "joseelleryvance" */
function getLooseNameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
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
 */
export function tidyName(name: string): string {
  return name
    .replace(/\s+/g, ' ')
    .replace(/([“‘])\s+/g, '$1')
    .replace(/\s+([”’])/g, '$1')
    .replace(/"\s*([^"]*?)\s*"/g, '"$1"')
    .trim();
}
