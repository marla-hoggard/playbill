import { describe, it, expect } from 'vitest';
import type { FoundBio } from '@/types/ai';
import {
  findMembersWithoutBios,
  getBioErrors,
  matchBios,
  NEW_MEMBER,
  type ReviewBio,
  toImportPayload,
} from './review-bios';

const members = [
  { id: 'chloe', nameAsBilled: 'Chloë Cheers' },
  { id: 'kyle', nameAsBilled: 'Kyle Mangold' },
  { id: 'joe', nameAsBilled: 'Joe Verga' },
];

const found = (name: string, role = ''): FoundBio => ({ name, role, bio: `${name} bio` });

const review = (overrides: Partial<ReviewBio>): ReviewBio => ({
  key: 'bio',
  name: 'Kyle Mangold',
  role: '',
  bio: 'Kyle bio',
  target: 'kyle',
  matchedId: 'kyle',
  ...overrides,
});

describe('matchBios', () => {
  it('matches cast members by name, ignoring accents, and leaves everyone else out', () => {
    const bios = matchBios(
      [found('Chloe Cheers', 'Younger Allie'), found('Ingrid Michaelson', 'Music and Lyrics'), found('kyle mangold')],
      members,
      'read-1',
    );

    expect(bios.map(({ key, name, role, target, matchedId }) => ({ key, name, role, target, matchedId }))).toEqual([
      { key: 'read-1-0', name: 'Chloe Cheers', role: 'Younger Allie', target: 'chloe', matchedId: 'chloe' },
      { key: 'read-1-1', name: 'Ingrid Michaelson', role: 'Music and Lyrics', target: null, matchedId: null },
      { key: 'read-1-2', name: 'kyle mangold', role: '', target: 'kyle', matchedId: 'kyle' },
    ]);
  });

  it('uses only the first of two bios for one member', () => {
    const bios = matchBios([found('Kyle Mangold'), found('KYLE MANGOLD')], members, 'read');

    expect(bios.map(({ target, matchedId }) => [target, matchedId])).toEqual([
      ['kyle', 'kyle'],
      [null, null],
    ]);
  });
});

describe('findMembersWithoutBios', () => {
  it('lists the members that no bio is going to', () => {
    const bios = [review({ target: 'kyle' }), review({ key: 'other', target: null })];

    expect(findMembersWithoutBios(bios, members).map(({ id }) => id)).toEqual(['chloe', 'joe']);
  });
});

describe('getBioErrors', () => {
  it('ignores bios that are left out', () => {
    expect(getBioErrors([review({ bio: ' ', target: null })], members)).toEqual({});
  });

  it('allows an empty bio, which removes the saved one', () => {
    expect(getBioErrors([review({ bio: ' ' })], members)).toEqual({});
  });

  it('allows one bio per member', () => {
    const errors = getBioErrors([review({ key: 'a' }), review({ key: 'b', name: 'Kyle M.' })], members);

    expect(errors).toEqual({ b: 'Another bio is already going to this cast member' });
  });

  it('won’t add someone new who is already in the cast', () => {
    const errors = getBioErrors([review({ name: 'Joe Verga', target: NEW_MEMBER, matchedId: null })], members);

    expect(errors).toEqual({ bio: 'Joe Verga is already in the cast. Choose them instead.' });
  });
});

describe('toImportPayload', () => {
  it('saves each bio to its member, or as someone new, trimmed, with an empty one as null, leaving out the rest', () => {
    const payload = toImportPayload(
      'show',
      [
        review({ key: 'a', name: 'Kyle Mangld', bio: ' Kyle bio \n' }),
        review({ key: 'b', name: 'Ingrid Michaelson', bio: 'Ingrid bio', target: NEW_MEMBER }),
        review({ key: 'c', name: 'Bekah Brunstetter', target: null }),
        review({ key: 'd', name: 'Joe Verga', bio: ' ', target: 'joe' }),
      ],
      members,
    );

    expect(payload).toEqual({
      performanceId: 'show',
      members: [
        { nameAsBilled: 'Kyle Mangold', castMemberId: 'kyle', bio: 'Kyle bio' },
        { nameAsBilled: 'Ingrid Michaelson', isConfirmedNew: true, bio: 'Ingrid bio' },
        { nameAsBilled: 'Joe Verga', castMemberId: 'joe', bio: null },
      ],
    });
  });
});
