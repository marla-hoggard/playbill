// Must be the first import: the services below connect to DATABASE_URL as soon as they are imported
import 'dotenv/config';
import { getDb } from '@/server/db/client';
import performanceService from '@/server/services/performance.service';
import castService from '@/server/services/cast.service';
import type { WriteCastCredit } from '@/types/cast';

/**
 * Dev-only seed: creates one performance with a cast list that covers each state
 * the cast list UI renders. Every run creates a new performance; delete old ones from the UI.
 *
 * Run with: pnpm db:seed-cast
 */

const LONG_BIO =
  'Margot is thrilled to return to the Harborlight stage after last season’s turn as Hedda. ' +
  'Regional credits include The Glass Orchard (Ensemble Theatre), Saltwater Hymns (Coastline Rep), ' +
  'and the national tour of Paper Kingdoms. She trained at the Conservatory of Dramatic Arts and ' +
  'teaches movement workshops for young performers across the state. Endless thanks to her family, ' +
  'her agents at North Star Talent, and to Pip, the world’s most patient rescue dog.';

const castList: WriteCastCredit[] = [
  // Headshot image + long bio in the Disclosure
  {
    nameAsBilled: 'Margot Ellery-Vance',
    role: 'Isolde Marsh',
    isUnderstudy: false,
    performed: true,
    bio: LONG_BIO,
    headshotUrl: 'https://i.pravatar.cc/150?img=47',
  },
  // No headshot: initials fallback; short bio
  {
    nameAsBilled: 'Theo Ramírez',
    role: 'Captain Ward',
    isUnderstudy: false,
    performed: true,
    bio: 'Theo makes his Harborlight debut. Love to Sam.',
  },
  // Principal who was out and covered by the understudy below: "Did not perform" badge
  {
    nameAsBilled: 'Priya Natarajan',
    role: 'Edie Marsh',
    isUnderstudy: false,
    performed: false,
    headshotUrl: 'https://i.pravatar.cc/150?img=32',
  },
  // Understudy who went on: "u/s" role prefix + "Understudy" + "Performed" badges
  {
    nameAsBilled: 'Jonah Whitfield',
    role: 'Edie Marsh',
    isUnderstudy: true,
    performed: true,
    bio: 'Jonah is a proud member of the ensemble and covers Edie and the Keeper.',
  },
  // Alternating child role, not on this performance: "Did not perform" badge
  {
    nameAsBilled: 'Sofia Lindqvist',
    role: 'Young Isolde',
    isUnderstudy: false,
    performed: false,
  },
  // Alternating child role, on this performance: no badge
  {
    nameAsBilled: 'Dashiell Okonkwo-Brandt',
    role: 'Young Isolde',
    isUnderstudy: false,
    performed: true,
  },
  // Single-word name: one-letter initial
  {
    nameAsBilled: 'Bex',
    role: 'The Lamplighter',
    isUnderstudy: false,
    performed: true,
  },
  // Long name and role, to check wrapping on narrow screens.
  // Ensemble/swing where it's unknown who went on: performed is null, so no badge
  {
    nameAsBilled: 'Annabelle Fitzgerald-Montgomery de la Cruz',
    role: 'Ensemble / Dance Captain / Fight Captain / Swing',
    isUnderstudy: false,
    performed: null,
    headshotUrl: 'https://i.pravatar.cc/150?img=5',
  },
];

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');

  const performance = await performanceService.createPerformance({
    name: 'The Lighthouse Keeper’s Daughter',
    venue: 'Harborlight Playhouse',
    city: 'Portland',
    state: 'ME',
    country: 'USA',
    level: 'Regional',
    datePerformed: '2026-11-21',
    timePerformed: '19:30',
    seenBy: [],
  });

  const result = await castService.setCastList({
    performanceId: performance.id,
    castList,
  });

  console.log(
    `Created "${result.name}" with ${result.castList.length} cast credits`,
  );
  console.log(`View it at /performances/${result.id}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  // The pool keeps the process alive until it is closed
  .finally(() => getDb().$client.end());
