import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';

let defaultDb: ReturnType<typeof drizzle> | null = null;

export function getDb(): ReturnType<typeof drizzle> {
  if (defaultDb) return defaultDb;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  defaultDb = drizzle(pool, { schema });
  return defaultDb;
}

export function setDb(db: ReturnType<typeof drizzle>) {
  defaultDb = db;
}

export function resetDb() {
  defaultDb = null;
}