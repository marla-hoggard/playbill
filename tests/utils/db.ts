import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { schemaWithRelations, type Db } from '@/server/db/client';
import { TEMPLATE_DB, urlFor } from './pg-url';

export interface TestDb {
  db: Db;
  url: string;
  truncate: () => Promise<void>;
  close: () => Promise<void>;
}

let current: TestDb | undefined;

export function getTestDb(): Db {
  if (!current)
    throw new Error('Test DB not initialised: is tests/setup.ts in setupFiles?');
  return current.db;
}

export async function initTestDb(adminUrl: string): Promise<TestDb> {
  const name = `test_${randomUUID().replaceAll('-', '')}`;

  const admin = new Pool({ connectionString: adminUrl, max: 1 });
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        await admin.query(`CREATE DATABASE ${name} TEMPLATE ${TEMPLATE_DB}`);
        break;
      } catch (error) {
        if (attempt >= 9) throw error;
        await new Promise((resolve) =>
          setTimeout(resolve, 200 * (attempt + 1)),
        );
      }
    }
  } finally {
    await admin.end();
  }

  const url = urlFor(adminUrl, name);
  const pool = new Pool({ connectionString: url });
  const db = drizzle(pool, { schema: schemaWithRelations });

  current = {
    db,
    url,
    truncate: async () => {
      const { rows } = await pool.query<{ tablename: string }>(
        `select tablename from pg_tables where schemaname = 'public'`,
      );
      if (rows.length === 0) return;
      const tables = rows.map((r) => `"${r.tablename}"`).join(', ');
      await pool.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
    },
    close: () => pool.end(),
  };
  return current;
}
