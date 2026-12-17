import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { assertSafeMigrationTarget } from '@/server/db/migration-target';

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

let pending: Entry[] = [];

function statementsOf(tag: string): string[] {
  return readFileSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`), 'utf8')
    .split('--> statement-breakpoint')
    .map((s) => s.trim())
    .filter(Boolean);
}

function reportFailure(err: unknown) {
  const e = err as { query?: string; cause?: unknown; message?: string };
  const query = e.query?.trim();

  // Drizzle's error doesn't name the migration, so find the file containing the failed statement
  if (query && pending.length > 0) {
    const matches = pending.filter((p) => statementsOf(p.tag).includes(query));
    if (matches.length === 1) {
      console.error(`\nMigration FAILED: ${matches[0].tag}`);
    } else if (matches.length > 1) {
      console.error(
        `\nMigration FAILED: one of ${matches.map((m) => m.tag).join(', ')} (same statement appears in each)`,
      );
    } else {
      console.error(
        '\nMigration FAILED (could not match the statement to a migration file)',
      );
    }
  } else {
    console.error('\nMigration FAILED');
  }

  const pg = (e.cause ?? err) as Record<string, unknown>;
  console.error(`  Error:     ${String(pg.message ?? e.message)}`);
  for (const key of [
    'code',
    'detail',
    'hint',
    'position',
    'where',
    'table',
    'column',
    'constraint',
  ]) {
    if (pg[key] !== undefined && pg[key] !== null)
      console.error(
        `  ${key[0].toUpperCase() + key.slice(1)}:`.padEnd(12) +
          ` ${String(pg[key])}`,
      );
  }
  if (query) console.error(`  Statement: ${query}`);

  if (pending.length > 0) {
    console.error(
      '\nThe pending migrations run in one transaction, so none of these were applied:',
    );
    for (const p of pending) console.error(`  - ${p.tag}`);
  }
  if (process.env.DEBUG) console.error('\nFull error:', err);
  else console.error('\n(set DEBUG=1 to print the full error and stack)');
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  assertSafeMigrationTarget(url, process.env);
  const entries = readJournal();
  const pool = new Pool({ connectionString: url });

  try {
    const { host, pathname } = new URL(url);
    console.log(`Migrating ${host}${pathname}`);

    const before = await readApplied(pool);
    // Same rule Drizzle uses: pending = journal entries newer than the latest applied created_at
    const latest = Math.max(0, ...before.values());
    pending = entries.filter((e) => e.when > latest);
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    const after = await readApplied(pool);

    await pool.query(`
      create table if not exists drizzle.migration_log (
        idx integer primary key, tag text not null, hash text not null,
        when_ms bigint not null, applied_at timestamptz
      )`);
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

    if (ran.length === 0) {
      console.log('Already up to date, nothing to apply.');
    } else {
      console.log(
        `Applied ${ran.length} migration${ran.length === 1 ? '' : 's'}:`,
      );
      for (const e of ran) console.log(`  + ${e.tag}`);
    }
    if (backfilled > 0) {
      console.log(
        `(backfilled ${backfilled} earlier migration${backfilled === 1 ? '' : 's'} into drizzle.migration_log)`,
      );
    }
    for (const w of warnings) console.warn(`  ! ${w}`);
    if (warnings.length > 0) process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  reportFailure(err);
  process.exit(1);
});
