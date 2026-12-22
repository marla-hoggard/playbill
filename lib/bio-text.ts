/** A stretch of a bio's text, in italics or not */
export interface BioSegment {
  text: string;
  italic: boolean;
}

/**
 * Splits a bio into stretches of italics, which are wrapped in asterisks, as the AI writes them
 * and the user types them: "Broadway: *Wicked*." A lone asterisk, as in a footnote mark, and the
 * line breaks between paragraphs, are kept as they are.
 */
export function splitItalics(text: string): BioSegment[] {
  const segments: BioSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(/\*([^*\n]+)\*/g)) {
    if (match.index > last) segments.push({ text: text.slice(last, match.index), italic: false });
    segments.push({ text: match[1], italic: true });
    last = match.index + match[0].length;
  }
  if (last < text.length) segments.push({ text: text.slice(last), italic: false });
  return segments;
}
