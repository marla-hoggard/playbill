import { describe, it, expect } from 'vitest';
import { linkPerson, rejectPerson } from '@/components/performances/person-match/match-decisions';
import type { FoundBio } from '@/types/ai';
import {
  applyReadBios,
  type BioRow,
  createBioRows,
  getOtherErrors,
  isChanged,
  restoreSaved,
  retargetOther,
  toImportPayload,
} from './review-bios';

const members = [
  { id: 'chloe', nameAsBilled: 'Chloë Cheers', bio: 'Old Chloë bio' },
  { id: 'kyle', nameAsBilled: 'Kyle Mangold', bio: null },
  { id: 'joe', nameAsBilled: 'Joe Verga', bio: 'Old Joe bio' },
];

const found = (name: string, role = ''): FoundBio => ({ name, role, bio: `${name} bio` });

const texts = (rows: BioRow[]) => rows.map(({ memberId, text }) => [memberId, text]);

describe('createBioRows', () => {
  it('makes a row for every member, with the saved bio to edit', () => {
    expect(createBioRows(members)).toEqual([
      {
        memberId: 'chloe',
        nameAsBilled: 'Chloë Cheers',
        saved: 'Old Chloë bio',
        text: 'Old Chloë bio',
      },
      { memberId: 'kyle', nameAsBilled: 'Kyle Mangold', saved: '', text: '' },
      { memberId: 'joe', nameAsBilled: 'Joe Verga', saved: 'Old Joe bio', text: 'Old Joe bio' },
    ]);
  });
});

describe('applyReadBios', () => {
  it('fills in each member’s bio by name, ignoring accents, and leaves everyone else out', () => {
    const { rows, others } = applyReadBios(
      createBioRows(members),
      [found('Chloe Cheers', 'Younger Allie'), found('Ingrid Michaelson', 'Music and Lyrics')],
      'read-1',
    );

    expect(rows[0]).toMatchObject({
      text: 'Chloe Cheers bio',
      read: { name: 'Chloe Cheers', role: 'Younger Allie' },
    });
    expect(texts(rows.slice(1))).toEqual([
      ['kyle', ''],
      ['joe', 'Old Joe bio'],
    ]);
    expect(others).toEqual([
      {
        key: 'read-1-1',
        name: 'Ingrid Michaelson',
        role: 'Music and Lyrics',
        bio: 'Ingrid Michaelson bio',
        target: { type: 'none' },
      },
    ]);
  });

  it('replaces what an earlier photo filled in, but keeps what the user typed', () => {
    const first = applyReadBios(createBioRows(members), [found('Chloë Cheers')], 'read-1').rows;
    const typed = first.map((row) =>
      row.memberId === 'joe' ? { ...row, text: 'Typed Joe bio' } : row,
    );

    const { rows } = applyReadBios(typed, [found('Kyle Mangold')], 'read-2');

    expect(texts(rows)).toEqual([
      ['chloe', 'Old Chloë bio'],
      ['kyle', 'Kyle Mangold bio'],
      ['joe', 'Typed Joe bio'],
    ]);
  });

  it('uses only the first of two bios for one member, and lists the other', () => {
    const { rows, others } = applyReadBios(
      createBioRows(members),
      [found('Kyle Mangold'), found('KYLE MANGOLD')],
      'read',
    );

    expect(rows[1].text).toBe('Kyle Mangold bio');
    expect(others.map(({ name }) => name)).toEqual(['KYLE MANGOLD']);
  });
});

describe('restoreSaved', () => {
  it('puts the saved bio back and forgets the photo', () => {
    const [row] = applyReadBios(createBioRows(members), [found('Chloë Cheers')], 'read').rows;

    expect(restoreSaved(row)).toEqual(createBioRows(members)[0]);
  });
});

describe('retargetOther', () => {
  const read = () => applyReadBios(createBioRows(members), [found('Joe Vega')], 'read');

  it('gives the bio to a member whose name was misread, and gives it back', () => {
    const { rows, others } = read();

    const given = retargetOther(rows, others, 'read-0', { type: 'member', memberId: 'joe' });
    expect(given.rows[2]).toMatchObject({ text: 'Joe Vega bio', read: { name: 'Joe Vega' } });
    expect(given.others[0].target).toEqual({ type: 'member', memberId: 'joe' });

    const back = retargetOther(given.rows, given.others, 'read-0', { type: 'none' });
    expect(back.rows).toEqual(createBioRows(members));
  });

  it('moves the bio from one member to another', () => {
    const { rows, others } = read();
    const first = retargetOther(rows, others, 'read-0', { type: 'member', memberId: 'kyle' });

    const moved = retargetOther(first.rows, first.others, 'read-0', {
      type: 'member',
      memberId: 'joe',
    });

    expect(texts(moved.rows)).toEqual([
      ['chloe', 'Old Chloë bio'],
      ['kyle', ''],
      ['joe', 'Joe Vega bio'],
    ]);
  });
});

describe('getOtherErrors', () => {
  it('won’t add someone new who is already in the cast', () => {
    const others = [
      { key: 'a', name: 'joe verga', role: '', bio: 'bio', target: { type: 'new' as const } },
    ];

    expect(getOtherErrors(others, createBioRows(members))).toEqual({
      a: 'joe verga is already in the cast. Choose them instead.',
    });
  });
});

describe('toImportPayload', () => {
  it('saves only the changed bios, with an emptied one as null, and anyone added to the cast', () => {
    const rows = createBioRows(members).map((row): BioRow => {
      if (row.memberId === 'chloe') return { ...row, text: ' New Chloë bio\n' };
      if (row.memberId === 'joe') return { ...row, text: '  ' };
      return row;
    });
    const others = [
      {
        key: 'a',
        name: 'Ingrid Michaelson',
        role: '',
        bio: 'Ingrid bio',
        target: { type: 'new' as const },
      },
      {
        key: 'b',
        name: 'Bekah Brunstetter',
        role: '',
        bio: 'Bekah bio',
        target: { type: 'none' as const },
      },
    ];

    expect(rows.map(isChanged)).toEqual([true, false, true]);
    expect(toImportPayload('show', rows, others)).toEqual({
      performanceId: 'show',
      members: [
        { nameAsBilled: 'Chloë Cheers', castMemberId: 'chloe', bio: 'New Chloë bio' },
        { nameAsBilled: 'Joe Verga', castMemberId: 'joe', bio: null },
        { nameAsBilled: 'Ingrid Michaelson', isConfirmedNew: true, bio: 'Ingrid bio' },
      ],
    });
  });
});

describe('toImportPayload with people from other shows', () => {
  it('links or rules out people only for those added to the cast', () => {
    const others = [
      { key: 'a', name: 'Ingrid Michaelson', role: '', bio: '', target: { type: 'new' as const } },
      { key: 'b', name: 'Sam Smith', role: '', bio: '', target: { type: 'new' as const } },
      { key: 'c', name: 'Bekah Brunstetter', role: '', bio: '', target: { type: 'none' as const } },
    ];
    const match = { personId: 'ingrid', strength: 'exact' as const, appearances: [] };
    let decisions = linkPerson({}, 'Ingrid Michaelson', match);
    decisions = rejectPerson(decisions, 'Sam Smith', { ...match, personId: 'other-sam' });
    decisions = linkPerson(decisions, 'Bekah Brunstetter', { ...match, personId: 'bekah' });

    expect(toImportPayload('show', createBioRows(members), others, decisions).members).toEqual([
      { nameAsBilled: 'Ingrid Michaelson', isConfirmedNew: true, bio: null, personId: 'ingrid' },
      {
        nameAsBilled: 'Sam Smith',
        isConfirmedNew: true,
        bio: null,
        rejectedPersonIds: ['other-sam'],
      },
    ]);
  });
});
