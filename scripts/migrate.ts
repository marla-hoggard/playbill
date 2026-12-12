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
    // same hash Drizzle stores: sha256 of the exact .sql file contents
    hash: createHash('sha256')
      .update(
        readFileSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), 'utf8'),
      )
      .digest('hex'),
  }));
}

async function appliedHashes(pool: Pool): Promise<Set<string>> {
  const { rows: exists } = await pool.query(
    `select to_regclass('drizzle.__drizzle_migrations') as t`,
  );
  if (!exists[0].t) return new Set();
  const { rows } = await pool.query<{ hash: string }>(
    'select hash from drizzle.__drizzle_migrations',
  );
  return new Set(rows.map((r) => r.hash));
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const entries = readJournal();
  const pool = new Pool({ connectionString: url });

  try {
    const { host, pathname } = new URL(url);
    console.log(`Migrating ${host}${pathname} ...`);

    const before = await appliedHashes(pool);
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    const after = await appliedHashes(pool);

    await pool.query(`
      create table if not exists drizzle.migration_log (
        idx         integer primary key,
        tag         text    not null,
        hash        text    not null,
        when_ms     bigint  not null,
        applied_at  timestamptz  -- null = already applied before this log existed
      )
    `);

    // Log anything the database now has that the log doesn't know about yet
    for (const e of entries) {
      if (!after.has(e.hash)) continue;
      const newlyApplied = !before.has(e.hash);
      await pool.query(
        `insert into drizzle.migration_log (idx, tag, hash, when_ms, applied_at)
         values ($1, $2, $3, $4, $5)
         on conflict (idx) do nothing`,
        [e.idx, e.tag, e.hash, e.when, newlyApplied ? new Date() : null],
      );
    }

    // Report: journal files vs. Drizzle's table vs. our log
    const { rows: log } = await pool.query<{ idx: number; hash: string }>(
      'select idx, hash from drizzle.migration_log',
    );
    const logged = new Map(log.map((r) => [r.idx, r.hash]));

    for (const e of entries) {
      const status = !after.has(e.hash)
        ? '✗ not applied'
        : logged.get(e.idx) !== e.hash
          ? '! hash differs from log (file edited?)'
          : '✓';
      console.log(`  ${status}  ${e.tag}`);
    }

    // Logged as applied but the Drizzle row has vanished (the situation you just hit)
    for (const e of entries) {
      if (logged.get(e.idx) === e.hash && !after.has(e.hash)) {
        console.warn(
          `\n  ! ${e.tag} was applied before, but its row is missing from drizzle.__drizzle_migrations.` +
            `\n    Restore it with:` +
            `\n    insert into drizzle.__drizzle_migrations (hash, created_at) values ('${e.hash}', ${e.when});`,
        );
      }
    }
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
