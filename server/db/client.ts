import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';
import * as relations from '@/server/db/relations';

export const schemaWithRelations = { ...schema, ...relations } as const;

export type Db = ReturnType<typeof drizzle<typeof schemaWithRelations>>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

let defaultDb: Db | null = null;

export function getDb(): Db {
  if (defaultDb) return defaultDb;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  defaultDb = drizzle(pool, { schema: schemaWithRelations });
  return defaultDb;
}

export function setDb(db: Db) {
  defaultDb = db;
}
