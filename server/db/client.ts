import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';
import * as relations from '@/server/db/relations';

export const schemaWithRelations = { ...schema, ...relations } as const;

let defaultDb: ReturnType<typeof drizzle<typeof schemaWithRelations>> | null = null;

export function getDb(): ReturnType<typeof drizzle<typeof schemaWithRelations>> {
  if (defaultDb) return defaultDb;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  defaultDb = drizzle(pool, { schema: schemaWithRelations });
  return defaultDb;
}

export function setDb(db: ReturnType<typeof drizzle<typeof schemaWithRelations>>) {
  defaultDb = db;
}

export function resetDb() {
  defaultDb = null;
}