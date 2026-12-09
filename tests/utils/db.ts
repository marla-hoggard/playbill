import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';

export interface TestDb {
  db: ReturnType<typeof drizzle>;
  pool: Pool;
  container: StartedPostgreSqlContainer;
  cleanup: () => Promise<void>;
  truncate: () => Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase('playbill_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  const pool = new Pool({ connectionString: container.getConnectionUri() });
  const db = drizzle(pool, { schema });

  // Enable pg_trgm extension for trigram indexes
  await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');

  await migrate(db, { migrationsFolder: './server/db/migrations' });

  const tableNames = Object.keys(schema).filter(key => {
    const table = schema[key as keyof typeof schema];
    return table && typeof table === 'object' && 'name' in table;
  });

  const truncate = async () => {
    if (tableNames.length > 0) {
      await pool.query(`TRUNCATE TABLE ${tableNames.join(', ')} RESTART IDENTITY CASCADE`);
    }
  };

  return {
    db,
    pool,
    container,
    cleanup: async () => {
      await pool.end();
      await container.stop();
    },
    truncate,
  };
}