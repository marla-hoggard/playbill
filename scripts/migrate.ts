// scripts/migrate.ts
import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

const MIGRATIONS_FOLDER = './server/db/migrations';

type Entry = { idx: number; tag: string; when: number; hash: string };

function readJournal(): Entry[] {
  const journal = JSON.parse(
    readFileSync(path.join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8'),
  ) as { entries: { idx: number; tag: string; when: number }[] };

  return journal.entries.map((e) => ({
    ...e,
    hash: createHash('sha256')
      .update(
        readFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), 'utf8'),
      )
      .digest('hex'),
  }));
}

// hash -> created_at, as stored by Drizzle
async function readApplied(pool: Pool): Promise<Map<string, number>> {
  const { rows: exists } = await pool.query(
    `select to_regclass('drizzle.__drizzle_migrations') as t`,
  );
  if (!exists[0].t) return new Map();
  const { rows } = await pool.query<{ hash: string; created_at: string }>(
    'select hash, created_at from drizzle.__drizzle_migrations',
  );
  return new Map(rows.map((r) => [r.hash, Number(r.created_at)]));
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const entries = readJournal();
  const pool = new Pool({ connectionString: url });

  try {
    const { host, pathname } = new URL(url);
    console.log(`Migrating ${host}${pathname}`);

    const before = await readApplied(pool);
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    const after = await readApplied(pool);

    await pool.query(`
      create table if not exists drizzle.migration_log (
        idx         integer primary key,
        tag         text    not null,
        hash        text    not null,
        when_ms     bigint  not null,
        applied_at  timestamptz  -- null = applied before the log existed
      )
    `);
    const { rows: logRows } = await pool.query<{ idx: number; hash: string }>(
      'select idx, hash from drizzle.migration_log',
    );
    const logged = new Map(logRows.map((r) => [r.idx, r.hash]));

    const ran: Entry[] = [];
    let backfilled = 0;
    const warnings: string[] = [];

    for (const e of entries) {
      const appliedNow = after.has(e.hash) && !before.has(e.hash);
      const appliedEarlier = before.has(e.hash);

      if (appliedNow) {
        ran.push(e);
      } else if (!after.has(e.hash)) {
        // Not applied, or applied under a different hash
        const sameWhen = [...after.values()].includes(e.when);
        warnings.push(
          sameWhen
            ? `${e.tag}: a row exists with this timestamp but a different hash (file edited, or row written by hand)`
            : `${e.tag}: not applied`,
        );
        continue;
      }

      if (after.get(e.hash) !== e.when) {
        warnings.push(
          `${e.tag}: created_at is ${after.get(e.hash)} but the journal says ${e.when}`,
        );
      }

      if (!logged.has(e.idx)) {
        await pool.query(
          `insert into drizzle.migration_log (idx, tag, hash, when_ms, applied_at)
           values ($1, $2, $3, $4, $5) on conflict (idx) do nothing`,
          [e.idx, e.tag, e.hash, e.when, appliedNow ? new Date() : null],
        );
        if (appliedEarlier) backfilled++;
      } else if (logged.get(e.idx) !== e.hash) {
        warnings.push(
          `${e.tag}: file hash differs from the logged hash (file edited after applying?)`,
        );
      }
    }

    // Primary output: what actually ran
    if (ran.length === 0) {
      console.log('Already up to date, nothing to apply.');
    } else {
      console.log(
        `Applied ${ran.length} migration${ran.length === 1 ? '' : 's'}:`,
      );
      for (const e of ran) console.log(`  + ${e.tag}`);
    }

    // Secondary output: one quiet line, only when it happens
    if (backfilled > 0) {
      console.log(
        `(backfilled ${backfilled} earlier migration${backfilled === 1 ? '' : 's'} into drizzle.migration_log)`,
      );
    }

    // Anything unexpected is always shown
    for (const w of warnings) console.warn(`  ! ${w}`);
    if (warnings.length > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
