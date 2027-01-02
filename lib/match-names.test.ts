import { describe, it, expect } from 'vitest';
import {
  compareNameMatches,
  findByName,
  getSearchWords,
  matchNames,
  parseNames,
  getInitials,
  tidyName,
} from './match-names';
import { areNicknames, getNicknames } from './nicknames';

const toMembers = (...names: string[]) => names.map((nameAsBilled) => ({ nameAsBilled }));

describe('findByName', () => {
  it.each([
    ['case', 'JANE DOE', 'Jane Doe'],
    ['extra spaces', ' Jane   Doe ', 'Jane Doe'],
    ['accents', 'Theo Ramirez', 'Theo Ramírez'],
    ['letters like ø', 'Soren Lee', 'Søren Lee'],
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
    expect(findByName('Josè Cruz', toMembers('José Cruz', 'Jose Cruz'))).toBeUndefined();
  });
});

describe('parseNames', () => {
  it('should read one name per line, skipping blanks and repeats', () => {
    expect(parseNames('Jane Doe\r\n\n  Al Carter,  Jr. \njane doe\nBex')).toEqual([
      'Jane Doe',
      'Al Carter, Jr.',
      'Bex',
    ]);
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
    expect(parseNames('Al Carter, Jr., Jane Doe, sr, Max Fox,III\nLee Park, II.')).toEqual([
      'Al Carter, Jr.',
      'Jane Doe, sr',
      'Max Fox, III',
      'Lee Park, II.',
    ]);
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
    ['Irving Aday O’Connor', 'Irving Aday O’Connor'],
    ["Calvin L'mont Cooper", "Calvin L'mont Cooper"],
    ['John Smith Iv', 'John Smith IV'],
    ['John Smith, Iii', 'John Smith, III'],
    ['John Smith ii', 'John Smith II'],
    // Only a whole word at the end is a numeral
    ['Iv Smith', 'Iv Smith'],
    ['Maria Petriv', 'Maria Petriv'],
  ])('tidies %j to %j', (name, expected) => {
    expect(tidyName(name)).toBe(expected);
  });
});

describe('getInitials', () => {
  it.each([
    ['Jane Doe', 'JD'],
    ['jane van doe', 'JD'],
    ['Élodie Park', 'ÉP'],
    ['John Smith IV', 'JS'],
    ['Al Carter, Jr.', 'AC'],
    ['Cher', 'C'],
    ['', ''],
  ])('gives %j the initials %j', (name, expected) => {
    expect(getInitials(name)).toBe(expected);
  });
});

describe('matchNames', () => {
  it.each([
    ['Jane Doe', 'JANE  DOE'],
    ['Jane Doe', ' jane doe '],
  ])('should call the same name exact: "%s", "%s"', (a, b) => {
    expect(matchNames(a, b)?.strength).toBe('exact');
  });

  it.each([
    ['Chloe Cheers', 'Chloë Cheers'],
    ['Jose Ellery Vance', 'José Ellery-Vance'],
    ['Soren Lee', 'Søren Lee'],
  ])('should call a name that differs by accents or punctuation loose: "%s", "%s"', (a, b) => {
    expect(matchNames(a, b)?.strength).toBe('loose');
  });

  it.each([
    // A middle name or initial added or dropped
    ['Chris Lee', 'Chris T Lee'],
    ['Chris Lee', 'Chris T. Lee'],
    ['Chris Lee', 'Christopher J Lee'],
    ['Chris Lee', 'Christopher Jefferson Lee'],
    ['Christopher J Lee', 'Christopher Jefferson Lee'],
    // Going by a middle name, or by initials
    ['J. Robert Smith', 'Robert Smith'],
    ['James Robert Smith', 'Robert Smith'],
    ['James Robert Smith', 'J. R. Smith'],
    ['J. Robert Smith', 'James Smith'],
    ['J.R. Smith', 'James Robert Smith'],
    // Initials however they're written, with or without periods and spaces
    ...['JT Smith', 'J.T. Smith', 'J. T. Smith', 'J T Smith'].flatMap((initials) =>
      ['J Taylor Smith', 'James Taylor Smith', 'James Smith'].map((name) => [initials, name]),
    ),
    // A short name in a name printed all in capitals isn't initials
    ['AL CARTER', 'Albert Carter'],
    // A name it starts, which also finds some spellings
    ['Jen Grey', 'Jennifer Grey'],
    ['Sara Lee', 'Sarah Lee'],
    // A nickname, listed or quoted
    ['Bob Smith', 'Robert Smith'],
    ['Nick Smith', 'Nicolas Smith'],
    ['Ted Lasso', 'Edward Lasso'],
    ['Ted Lasso', 'Theodore Lasso'],
    ['Tiki Hopson', 'Takia “Tiki” Hopson'],
    ['Tiki Hopson', 'Takia "Tiki" Hopson'],
    // A surname joined to another, or respelled by a letter
    ['Jennifer Grey', 'Jennifer Grey-Green'],
    ['Jennifer Grey', 'Jen Gray Green'],
    ['Jennifer Grey', 'Jennifer Gray'],
    ['Marisol de la Cruz', 'Mari DeLaCruz'],
    ['Sam O’Brien', 'Samuel OBrien'],
    // Two letters in a long surname
    ['Ann Montgomery', 'Ann Montgomary'],
    ['Pat Kowalczyk', 'Pat Kowalcyzk'],
    // Accents never count
    ['Chris Jésus', 'Christopher Jesus'],
    ['Søren J. Lee', 'Soren Lee'],
    // A suffix on only one name, or the same suffix written differently
    ['Al Carter, Jr.', 'Albert Carter'],
    ['Bob Smith', 'Bob Smith Jr.'],
    ['Robert Smith Jr', 'Bob Smith, Jr.'],
  ])('should match "%s" and "%s"', (a, b) => {
    expect(matchNames(a, b)?.strength).toBe('similar');
    expect(matchNames(b, a)?.strength).toBe('similar');
  });

  it.each([
    // Different surnames, even when they start the same
    ['Jennifer Grey', 'Jennifer Green'],
    ['Chris Lee', 'Chris Leeds'],
    ['Chris Lee', 'Chris Leo'],
    // Different given names
    ['John Smith', 'Jane Smith'],
    ['Edward Lasso', 'Theodore Lasso'],
    // A middle initial doesn't match a first name
    ['J.T. Smith', 'Taylor Smith'],
    ['Mary T. Smith', 'Tom Smith'],
    ['J. Robert Smith', 'Kevin Smith'],
    // Spellings that don't start the same
    ['Steven Lee', 'Stephen Lee'],
    ['Jon Smith', 'John Smith'],
    // A middle name doesn't count as a surname
    ['Mary Lee Smith', 'Mary Jones'],
    // Different suffixes are different people
    ['Bob Smith Jr.', 'Bob Smith Sr.'],
    ['Bob Smith Jr.', 'Bob Smith III'],
    ['Bob Smith II', 'Bob Smith, Jr.'],
    // One-word names only match the same name
    ['Cher', 'Cher Bono'],
    ['Cher', 'Sher'],
  ])('should not match "%s" and "%s"', (a, b) => {
    expect(matchNames(a, b)).toBeNull();
    expect(matchNames(b, a)).toBeNull();
  });

  it('should sort closer matches first', () => {
    const matches = [
      ['Jon Smith', 'Jonathan Smyth'],
      ['Jon Smith', 'Jon Smyth'],
      ['Jon Smith', 'Jonathan Smith'],
      ['Jon Smith', 'Jon Smith Jr.'],
      ['Jon Smith', 'Jön Smith'],
      ['Jon Smith', 'Jon Smith'],
    ].map(([a, b]) => ({ b, ...matchNames(a, b)! }));

    expect(matches.sort(compareNameMatches).map(({ b }) => b)).toEqual([
      'Jon Smith',
      'Jön Smith',
      'Jon Smith Jr.',
      'Jonathan Smith',
      'Jon Smyth',
      'Jonathan Smyth',
    ]);
  });
});

describe('getSearchWords', () => {
  it('should include every word without accents, case or punctuation, and joined surnames', () => {
    expect(getSearchWords('José De-La Cruz').sort()).toEqual(
      ['cruz', 'de', 'dela', 'delacruz', 'jose', 'la', 'pepe'].sort(),
    );
  });

  it('should include nicknames of given names and quoted nicknames, but not initials', () => {
    expect(getSearchWords('J. Bob “Bobby” Lee').sort()).toEqual(
      ['bert', 'bob', 'bobby', 'boblee', 'lee', 'robbie', 'robert'].sort(),
    );
  });

  it.each(['JT Smith', 'J.T. Smith', 'J. T. Smith', 'J T Smith'])(
    'should leave initials out of the words and joined surnames: "%s"',
    (name) => {
      expect(getSearchWords(name)).toEqual(['smith']);
    },
  );

  it('should search for a one-word name as a whole', () => {
    expect(getSearchWords('Chér')).toEqual(['cher']);
  });
});

describe('nicknames', () => {
  it('should match a name and its nickname, or two nicknames of one name', () => {
    expect(areNicknames('bob', 'robert')).toBe(true);
    expect(areNicknames('robert', 'bob')).toBe(true);
    expect(areNicknames('bob', 'robbie')).toBe(true);
    expect(areNicknames('dave', 'davy')).toBe(true);
  });

  it('should not match two names that only share a nickname, or a name with itself', () => {
    expect(areNicknames('edward', 'theodore')).toBe(false);
    // Patty is a nickname for both, but they're different names
    expect(areNicknames('patrick', 'patricia')).toBe(false);
    expect(areNicknames('robert', 'robert')).toBe(false);
    expect(getNicknames('ted').sort()).toEqual(
      ['ed', 'eddie', 'eddy', 'edward', 'ned', 'teddy', 'theodore'].sort(),
    );
  });
});
