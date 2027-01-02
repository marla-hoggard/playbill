import { describe, it, expect } from 'vitest';
import {
  addMemberForRole,
  type Cast,
  combineMembers,
  findSimilarMembers,
  importCastList,
} from './cast-list-import';
import { createMemberRow, createRoleRow, type MemberRow, type RoleRow } from './cast-rows';

const saved = (key: string, nameAsBilled: string): MemberRow => ({
  ...createMemberRow(key, nameAsBilled),
  id: key,
  headshotUrl: `https://example.com/${key}.jpg`,
});
const credit = (key: string, memberKey: string, role: string, changes: Partial<RoleRow> = {}) => ({
  ...createRoleRow(key, memberKey),
  role,
  ...changes,
});
const EMPTY: Cast = { members: [], roles: [] };
const REPLACE = { mode: 'replace', keyPrefix: 'photo' } as const;
const ADD = { mode: 'add', keyPrefix: 'photo' } as const;

/** The roles as "Role: Name", to compare without keys */
const list = ({ members, roles }: Cast) =>
  roles.map(
    ({ role, memberKey }) =>
      `${role}: ${members.find(({ key }) => key === memberKey)?.nameAsBilled}`,
  );

describe('importCastList', () => {
  it('should add each person once, with their roles in billing order', () => {
    const cast = importCastList(
      EMPTY,
      [
        { role: 'Juan de Marcos', name: 'Holiday' },
        { role: 'Compay', name: 'Frank Rodríguez' },
        { role: 'Man in Suit', name: 'Holiday' },
      ],
      REPLACE,
    );

    expect(cast.members.map(({ nameAsBilled }) => nameAsBilled)).toEqual([
      'Holiday',
      'Frank Rodríguez',
    ]);
    expect(list(cast)).toEqual([
      'Juan de Marcos: Holiday',
      'Compay: Frank Rodríguez',
      'Man in Suit: Holiday',
    ]);
  });

  it.each([
    ['Swing', null],
    ['Swings', null],
    ['swing', null],
    ['Ensemble', true],
    ['Ensemble / Swing', true],
    ['Omara', true],
  ])(
    'should mark the role "%s" as performed: %s, and never as an understudy',
    (role, performed) => {
      const { roles } = importCastList(EMPTY, [{ role, name: 'Jane Doe' }], REPLACE);

      expect(roles).toMatchObject([{ performed, isUnderstudy: false }]);
    },
  );

  it('should give roles to the saved member with the same name, whatever its case', () => {
    const cast = importCastList(
      { members: [saved('m1', "Calvin L'Mont Cooper")], roles: [] },
      [{ role: 'Priest', name: "Calvin L'mont Cooper" }],
      REPLACE,
    );

    expect(cast.members).toEqual([saved('m1', "Calvin L'Mont Cooper")]);
    expect(list(cast)).toEqual(["Priest: Calvin L'Mont Cooper"]);
  });

  it('should add a name with different accents as someone new, leaving the saved name alone', () => {
    const cast = importCastList(
      { members: [saved('m1', 'Chloë Cheers')], roles: [] },
      [{ role: 'Younger Allie', name: 'Chloe Cheers' }],
      REPLACE,
    );

    expect(cast.members.map(({ nameAsBilled }) => nameAsBilled)).toEqual([
      'Chloë Cheers',
      'Chloe Cheers',
    ]);
    expect(list(cast)).toEqual(['Younger Allie: Chloe Cheers']);
  });

  describe('replacing', () => {
    it('should replace every role but keep saved and typed members', () => {
      const typed = createMemberRow('typed', 'Typed Name');
      const cast = importCastList(
        {
          members: [saved('m1', 'Jane Doe'), typed],
          roles: [credit('r1', 'm1', 'Old Role')],
        },
        [{ role: 'New Role', name: 'Al Carter' }],
        REPLACE,
      );

      expect(cast.members.map(({ nameAsBilled }) => nameAsBilled)).toEqual([
        'Jane Doe',
        'Typed Name',
        'Al Carter',
      ]);
      expect(list(cast)).toEqual(['New Role: Al Carter']);
    });

    it('should remove people who only came from an earlier photo', () => {
      const first = importCastList(
        EMPTY,
        [
          { role: 'Omara', name: 'Misread Name' },
          { role: 'Compay', name: 'Frank Rodríguez' },
        ],
        { mode: 'replace', keyPrefix: 'first' },
      );
      const second = importCastList(first, [{ role: 'Compay', name: 'Frank Rodríguez' }], REPLACE);

      expect(second.members.map(({ nameAsBilled }) => nameAsBilled)).toEqual(['Frank Rodríguez']);
    });

    it('should list a role repeated on the page once', () => {
      const cast = importCastList(
        EMPTY,
        [
          { role: 'Ensemble', name: 'Jane Doe' },
          { role: 'ENSEMBLE', name: 'JANE DOE' },
        ],
        REPLACE,
      );

      expect(list(cast)).toEqual(['Ensemble: Jane Doe']);
    });
  });

  describe('adding', () => {
    const existing: Cast = {
      members: [saved('m1', 'José Ruiz')],
      roles: [credit('r1', 'm1', 'Rubén', { id: 'r1', isUnderstudy: true, performed: false })],
    };

    it('should skip an exact match, ignoring case, and keep the existing row’s edits', () => {
      const cast = importCastList(existing, [{ role: 'RUBÉN', name: 'JOSÉ RUIZ' }], ADD);

      expect(cast).toEqual(existing);
    });

    it.each([
      ['another role', { role: 'Ensemble', name: 'José Ruiz' }],
      ['a role with different accents', { role: 'Ruben', name: 'José Ruiz' }],
      ['a name with different accents', { role: 'Rubén', name: 'Jose Ruiz' }],
    ])('should add %s after the existing roles', (_, found) => {
      const cast = importCastList(existing, [found], ADD);

      expect(list(cast)).toEqual(['Rubén: José Ruiz', `${found.role}: ${found.name}`]);
      expect(cast.roles[0]).toEqual(existing.roles[0]);
    });
  });
});

describe('findSimilarMembers', () => {
  const pairs = (members: MemberRow[]) =>
    findSimilarMembers(members).map(({ original, added }) => [
      original.nameAsBilled,
      added.nameAsBilled,
    ]);

  it('should find a new member whose name differs only by accents or punctuation', () => {
    expect(
      pairs([
        saved('m1', 'Chloë Cheers'),
        saved('m2', 'Takia “Tiki” Hopson'),
        createMemberRow('a', 'Chloe Cheers'),
        createMemberRow('b', 'Takia "Tiki" Hopson'),
        createMemberRow('c', 'Someone Else'),
      ]),
    ).toEqual([
      ['Chloë Cheers', 'Chloe Cheers'],
      ['Takia “Tiki” Hopson', 'Takia "Tiki" Hopson'],
    ]);
  });

  it('should not ask about two people who are both saved', () => {
    expect(pairs([saved('m1', 'Chloë Cheers'), saved('m2', 'Chloe Cheers')])).toEqual([]);
  });
});

describe('addMemberForRole', () => {
  const cast: Cast = {
    members: [saved('m1', 'Chloë Cheers')],
    roles: [
      credit('r1', 'm1', 'Allie'),
      credit('r2', '', 'Allie', { isUnderstudy: true, newMemberName: 'typing' }),
    ],
  };

  it('should add the person and give them only that role', () => {
    const result = addMemberForRole(cast, 'r2', '  Ian   Liberto ', 'added-1');

    expect(result.members).toEqual([
      saved('m1', 'Chloë Cheers'),
      createMemberRow('added-1', 'Ian Liberto'),
    ]);
    expect(result.roles).toEqual([
      credit('r1', 'm1', 'Allie'),
      credit('r2', 'added-1', 'Allie', { isUnderstudy: true }),
    ]);
  });

  it('should use someone already in the cast, however their name is typed', () => {
    const result = addMemberForRole(cast, 'r2', 'chloe cheers', 'added-1');

    expect(result.members).toEqual(cast.members);
    expect(result.roles[1].memberKey).toBe('m1');
  });
});

describe('combineMembers', () => {
  it('should move the roles to the original member, under the chosen name', () => {
    const cast: Cast = {
      members: [saved('m1', 'Chloe Cheers'), createMemberRow('a', 'Chloë Cheers')],
      roles: [
        credit('r1', 'm1', 'Ensemble', { performed: false }),
        credit('r2', 'a', 'Ensemble'),
        credit('r3', 'a', 'Younger Allie'),
      ],
    };
    const [similar] = findSimilarMembers(cast.members);

    const combined = combineMembers(cast, similar, 'Chloë Cheers');

    expect(combined.members).toEqual([
      { ...saved('m1', 'Chloe Cheers'), nameAsBilled: 'Chloë Cheers' },
    ]);
    expect(combined.roles).toEqual([
      credit('r1', 'm1', 'Ensemble', { performed: false }),
      credit('r3', 'm1', 'Younger Allie'),
    ]);
  });
});
