import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { schemaWithRelations } from '@/server/db/client';

export interface TestDb {
  db: ReturnType<typeof drizzle<typeof schemaWithRelations>>;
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
  const db = drizzle(pool, { schema: schemaWithRelations });

  // Enable pg_trgm extension for trigram indexes
  await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm');

  await migrate(db, { migrationsFolder: './server/db/migrations' });

  const tableNames = ['users', 'performances', 'people', 'cast_credits', 'seen'];

  const truncate = async () => {
    await pool.query(`TRUNCATE TABLE ${tableNames.join(', ')} RESTART IDENTITY CASCADE`);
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