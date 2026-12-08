const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/**
 * Creates a random ID of the specified length for use as unique database ids
 * which can also be displayed in URLs or other public interfaces
 */
export function generateId(length = 8): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  }
  return out;
}
