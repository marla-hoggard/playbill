// Must be the first import: the services below connect to DATABASE_URL as soon as they are imported
import 'dotenv/config';
import { getDb } from '@/server/db/client';
import { generateId } from '@/server/db/id';
import * as schema from '@/server/db/schema';
import performanceService from '@/server/services/performance.service';
import castService from '@/server/services/cast.service';
import type { WriteCastCredit } from '@/types/cast';
import type { CreatePerformanceData } from '@/types/performance';

/**
 * Dev-only seed: creates several performances with overlapping casts, covering each state the
 * cast list and performer pages render. People are shared between the performances of one run,
 * but every run creates new performances and new people; delete old performances from the UI,
 * which also deletes the people left without credits.
 *
 * Run with: pnpm db:seed-cast
 */

type SeedRole = Pick<WriteCastCredit, 'role' | 'isUnderstudy' | 'performed'>;

/**
 * One person's entry in a playbill. The headshot and bio belong to the entry rather than to each
 * role, because a playbill prints them once per person no matter how many roles they play.
 */
interface SeedCastMember {
  /** Canonical name. Entries with the same name are linked to the same person */
  person: string;
  /** Defaults to the canonical name */
  nameAsBilled?: string;
  bio?: string;
  headshotUrl?: string;
  roles: SeedRole[];
}

interface SeedShow {
  performance: Omit<CreatePerformanceData, 'seenBy'>;
  cast: SeedCastMember[];
}

const LONG_BIO =
  'Margot is thrilled to return to the Harborlight stage after last season’s turn as Hedda. ' +
  'Regional credits include The Glass Orchard (Ensemble Theatre), Saltwater Hymns (Coastline Rep), ' +
  'and the national tour of Paper Kingdoms. She trained at the Conservatory of Dramatic Arts and ' +
  'teaches movement workshops for young performers across the state. Endless thanks to her family, ' +
  'her agents at North Star Talent, and to Pip, the world’s most patient rescue dog.';

const LIGHTHOUSE = {
  name: 'The Lighthouse Keeper’s Daughter',
  venue: 'Harborlight Playhouse',
  city: 'Portland',
  state: 'ME',
  country: 'USA',
  level: 'Regional',
  datePerformed: '2026-11-21',
} as const;

const lighthouseEvening: SeedShow = {
  performance: { ...LIGHTHOUSE, timePerformed: '19:30' },
  cast: [
    // Headshot image + long bio in the Disclosure
    {
      person: 'Margot Ellery-Vance',
      bio: LONG_BIO,
      headshotUrl: 'https://i.pravatar.cc/150?img=47',
      roles: [{ role: 'Isolde Marsh', isUnderstudy: false, performed: true }],
    },
    // No headshot: initials fallback; short bio.
    // The performer page header falls back to the headshot from Saltwater Hymns
    {
      person: 'Theo Ramírez',
      bio: 'Theo makes his Harborlight debut. Love to Sam.',
      roles: [{ role: 'Captain Ward', isUnderstudy: false, performed: true }],
    },
    // Principal who was out and covered by the understudy below: "Did not perform" badge
    {
      person: 'Priya Natarajan',
      headshotUrl: 'https://i.pravatar.cc/150?img=32',
      roles: [{ role: 'Edie Marsh', isUnderstudy: false, performed: false }],
    },
    // Multiple roles: an ensemble part, an understudy role they went on for
    // ("u/s" role prefix + "Understudy" + "Performed" badges), and one they didn't
    {
      person: 'Jonah Whitfield',
      bio: 'Jonah is a proud member of the ensemble and covers Edie and the Keeper.',
      roles: [
        { role: 'Ensemble', isUnderstudy: false, performed: false },
        { role: 'Edie Marsh', isUnderstudy: true, performed: true },
        { role: 'The Keeper', isUnderstudy: true, performed: false },
      ],
    },
    // Alternating child role, not on this performance: "Did not perform" badge
    {
      person: 'Sofia Lindqvist',
      roles: [{ role: 'Young Isolde', isUnderstudy: false, performed: false }],
    },
    // Alternating child role, on this performance: no badge
    {
      person: 'Dashiell Okonkwo-Brandt',
      roles: [{ role: 'Young Isolde', isUnderstudy: false, performed: true }],
    },
    // Single-word name: one-letter initial
    {
      person: 'Bex',
      roles: [{ role: 'The Lamplighter', isUnderstudy: false, performed: true }],
    },
    // Long name and role, to check wrapping on narrow screens.
    // Ensemble/swing where it's unknown who went on: performed is null, so no badge
    {
      person: 'Annabelle Fitzgerald-Montgomery de la Cruz',
      headshotUrl: 'https://i.pravatar.cc/150?img=5',
      roles: [
        {
          role: 'Ensemble / Dance Captain / Fight Captain / Swing',
          isUnderstudy: false,
          performed: null,
        },
      ],
    },
  ],
};

// Same day as the evening show, so it should be listed above it
const lighthouseMatinee: SeedShow = {
  performance: { ...LIGHTHOUSE, timePerformed: '14:00' },
  cast: [
    {
      person: 'Margot Ellery-Vance',
      bio: LONG_BIO,
      headshotUrl: 'https://i.pravatar.cc/150?img=47',
      roles: [{ role: 'Isolde Marsh', isUnderstudy: false, performed: true }],
    },
    {
      person: 'Priya Natarajan',
      headshotUrl: 'https://i.pravatar.cc/150?img=32',
      roles: [{ role: 'Edie Marsh', isUnderstudy: false, performed: true }],
    },
    {
      person: 'Jonah Whitfield',
      bio: 'Jonah is a proud member of the ensemble and covers Edie and the Keeper.',
      roles: [
        { role: 'Ensemble', isUnderstudy: false, performed: true },
        { role: 'Edie Marsh', isUnderstudy: true, performed: false },
        { role: 'The Keeper', isUnderstudy: true, performed: false },
      ],
    },
    {
      person: 'Sofia Lindqvist',
      roles: [{ role: 'Young Isolde', isUnderstudy: false, performed: true }],
    },
    {
      person: 'Dashiell Okonkwo-Brandt',
      roles: [{ role: 'Young Isolde', isUnderstudy: false, performed: false }],
    },
  ],
};

// Small cast where everyone plays several roles
const saltwaterHymns: SeedShow = {
  performance: {
    name: 'Saltwater Hymns',
    venue: 'Coastline Rep',
    city: 'Wilmington',
    state: 'NC',
    country: 'USA',
    level: 'Regional',
    datePerformed: '2025-06-14',
    timePerformed: '20:00',
  },
  cast: [
    {
      person: 'Theo Ramírez',
      bio: 'Theo is a multi-instrumentalist and actor. This is his third season at Coastline Rep.',
      headshotUrl: 'https://i.pravatar.cc/150?img=12',
      roles: [
        { role: 'Father Amos', isUnderstudy: false, performed: true },
        { role: 'The Ferryman', isUnderstudy: false, performed: true },
        { role: 'Radio Announcer', isUnderstudy: false, performed: true },
      ],
    },
    // Different headshot and bio than in later shows
    {
      person: 'Margot Ellery-Vance',
      bio: 'Margot is delighted to make her Coastline Rep debut.',
      headshotUrl: 'https://i.pravatar.cc/150?img=44',
      roles: [
        { role: 'Ruth', isUnderstudy: false, performed: true },
        { role: 'The Tide', isUnderstudy: false, performed: true },
      ],
    },
    // Only in this show
    {
      person: 'Callum Reyes',
      roles: [
        { role: 'Young Amos', isUnderstudy: false, performed: true },
        { role: 'Dockhand', isUnderstudy: false, performed: true },
      ],
    },
  ],
};

// Outside the US, so the location shows the country; the time is unknown
const glassOrchard: SeedShow = {
  performance: {
    name: 'The Glass Orchard',
    venue: 'Ensemble Theatre',
    city: 'Toronto',
    state: 'NA',
    country: 'Canada',
    level: 'Regional',
    datePerformed: '2023-03-04',
  },
  cast: [
    // Billed under an earlier name, but the same person
    {
      person: 'Margot Ellery-Vance',
      nameAsBilled: 'Margot Ellery',
      roles: [{ role: 'Anya', isUnderstudy: false, performed: true }],
    },
    {
      person: 'Bex',
      bio: 'Bex is a clown, a puppeteer, and occasionally an actor.',
      roles: [
        { role: 'The Gardener', isUnderstudy: false, performed: true },
        { role: 'The Fox', isUnderstudy: false, performed: true },
      ],
    },
  ],
};

const shows = [
  lighthouseEvening,
  lighthouseMatinee,
  saltwaterHymns,
  glassOrchard,
];

/** Creates the show, adding anyone not yet in `personIds` as a new person */
async function seedShow(
  { performance, cast }: SeedShow,
  personIds: Map<string, string>,
) {
  const { id: performanceId } = await performanceService.createPerformance({
    ...performance,
    seenBy: [],
  });

  // setCastList creates a separate person for every credit without a personId, so people with
  // several roles have to exist beforehand. It also deletes everyone without credits, so people
  // can only be created right before the first show they're in, not all up front.
  const newPeople = cast
    .filter(({ person }) => !personIds.has(person))
    .map(({ person }) => ({ id: generateId(), canonicalName: person }));
  if (newPeople.length) {
    await getDb().insert(schema.people).values(newPeople);
    newPeople.forEach(({ id, canonicalName }) =>
      personIds.set(canonicalName, id),
    );
  }

  return castService.setCastList({
    performanceId,
    castList: cast.flatMap(
      ({ person, nameAsBilled = person, bio, headshotUrl, roles }) =>
        roles.map((role) => ({
          ...role,
          personId: personIds.get(person),
          nameAsBilled,
          bio,
          headshotUrl,
        })),
    ),
  });
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  const personIds = new Map<string, string>();
  for (const show of shows) {
    const { id, name, castList } = await seedShow(show, personIds);
    console.log(
      `Created "${name}" with ${castList.length} cast credits: /performances/${id}`,
    );
  }

  console.log('\nPerformers:');
  personIds.forEach((id, name) => console.log(`  ${name}: /performers/${id}`));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  // The pool keeps the process alive until it is closed
  .finally(() => getDb().$client.end());
