import { describe, it, expect } from 'vitest';
import { createMemberRow, sortMembersByName } from './cast-rows';

describe('sortMembersByName', () => {
  const sort = (names: string[]) =>
    sortMembersByName(names.map((name, i) => createMemberRow(`${i}`, name))).map(
      ({ nameAsBilled }) => nameAsBilled,
    );

  it('sorts by full name, ignoring case and filing accented letters with plain ones', () => {
    expect(sort(['Zoe Adams', 'ian Liberto', 'Élodie Park', 'Eric Moss', 'Ian Kane'])).toEqual([
      'Élodie Park',
      'Eric Moss',
      'Ian Kane',
      'ian Liberto',
      'Zoe Adams',
    ]);
  });
});
