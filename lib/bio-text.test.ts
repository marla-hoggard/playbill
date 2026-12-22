import { describe, it, expect } from 'vitest';
import { splitItalics } from './bio-text';

describe('splitItalics', () => {
  it('splits out each stretch wrapped in asterisks', () => {
    expect(splitItalics('Broadway: *Wicked*, *Hello, Dolly!*.')).toEqual([
      { text: 'Broadway: ', italic: false },
      { text: 'Wicked', italic: true },
      { text: ', ', italic: false },
      { text: 'Hello, Dolly!', italic: true },
      { text: '.', italic: false },
    ]);
  });

  it('keeps a lone asterisk, and never runs italics across paragraphs', () => {
    expect(splitItalics('Equity member*\nAlso *Cats')).toEqual([
      { text: 'Equity member*\nAlso *Cats', italic: false },
    ]);
  });

  it('returns nothing for an empty bio', () => {
    expect(splitItalics('')).toEqual([]);
  });
});
