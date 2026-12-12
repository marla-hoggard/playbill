import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const pool = new Pool({ connectionString: url });

  try {
    const { host, pathname } = new URL(url);
    console.log(`Migrating ${host}${pathname} ...`);

    await migrate(drizzle(pool), {
      migrationsFolder: './server/db/migrations',
    });

    const { rows } = await pool.query(
      'select count(*)::int as n from drizzle.__drizzle_migrations',
    );
    console.log(`Done. ${rows[0].n} migration(s) recorded.`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
