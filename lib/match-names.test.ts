import { describe, it, expect } from 'vitest';
import { findByName, parseNames, tidyName } from './match-names';

const toMembers = (...names: string[]) =>
  names.map((nameAsBilled) => ({ nameAsBilled }));

describe('findByName', () => {
  it.each([
    ['case', 'JANE DOE', 'Jane Doe'],
    ['extra spaces', ' Jane   Doe ', 'Jane Doe'],
    ['accents', 'Theo Ramirez', 'Theo Ramírez'],
    ['periods', 'Jane Q Doe', 'Jane Q. Doe'],
    ['hyphens', 'Margot Ellery Vance', 'Margot Ellery-Vance'],
    ['curly apostrophes', "Sam O'Neil", 'Sam O’Neil'],
    ['asterisks', 'Jane Doe*', 'Jane Doe'],
  ])('should ignore %s', (_, name, nameAsBilled) => {
    const members = toMembers('Someone Else', nameAsBilled);
    expect(findByName(name, members)).toBe(members[1]);
  });

  it.each(['Jane', 'Jan Doe', 'Jane Doe Jr.', '', '***'])(
    'should not match a different name: "%s"',
    (name) => {
      expect(findByName(name, toMembers('Jane Doe', '—'))).toBeUndefined();
    },
  );

  it('should prefer an exact match over a loose one', () => {
    const members = toMembers('José Cruz', 'Jose Cruz');
    expect(findByName('jose cruz', members)).toBe(members[1]);
  });

  it('should not guess between several loose matches', () => {
    expect(
      findByName('Josè Cruz', toMembers('José Cruz', 'Jose Cruz')),
    ).toBeUndefined();
  });
});

describe('parseNames', () => {
  it('should read one name per line, skipping blanks and repeats', () => {
    expect(
      parseNames('Jane Doe\r\n\n  Al Carter,  Jr. \njane doe\nBex'),
    ).toEqual(['Jane Doe', 'Al Carter, Jr.', 'Bex']);
  });

  it('should read names separated by commas, on one line or several', () => {
    expect(parseNames('Jane Doe, Bex,, Theo Ramírez,\nSam O’Neil')).toEqual([
      'Jane Doe',
      'Bex',
      'Theo Ramírez',
      'Sam O’Neil',
    ]);
  });

  it('should keep a suffix after a comma with its name', () => {
    expect(
      parseNames('Al Carter, Jr., Jane Doe, sr, Max Fox,III\nLee Park, II.'),
    ).toEqual(['Al Carter, Jr.', 'Jane Doe, sr', 'Max Fox, III', 'Lee Park, II.']);
  });

  it('should return nothing for blank text', () => {
    expect(parseNames(' \n ')).toEqual([]);
  });
});

describe('tidyName', () => {
  it.each([
    ['  Kristen   Beth\nWilliams ', 'Kristen Beth Williams'],
    ['Takia “ Tiki” Hopson', 'Takia “Tiki” Hopson'],
    ['Takia “Tiki ” Hopson', 'Takia “Tiki” Hopson'],
    ['Takia " Tiki " Hopson', 'Takia "Tiki" Hopson'],
    ['Takia ‘ Tiki ’ Hopson', 'Takia ‘Tiki’ Hopson'],
    ["Irving Aday O’Connor", "Irving Aday O’Connor"],
    ["Calvin L'mont Cooper", "Calvin L'mont Cooper"],
  ])('tidies %j to %j', (name, expected) => {
    expect(tidyName(name)).toBe(expected);
  });
});
