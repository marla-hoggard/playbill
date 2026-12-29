import { attachDatabasePool } from '@vercel/functions';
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
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // How long Vercel keeps the function running after its last query, to close idle connections
    idleTimeoutMillis: 5_000,
  });
  // Without a listener, an idle connection dropped by the server crashes the whole process.
  // Neon can drop them whenever it suspends. The pool discards the dead client by itself.
  pool.on('error', (error) => {
    console.error('Idle database connection lost:', error.message);
  });
  // Vercel pauses the function between requests, when its open connections can go dead without the
  // pool noticing, and the next query on one fails. This closes them first. Does nothing elsewhere.
  attachDatabasePool(pool);
  defaultDb = drizzle(pool, { schema: schemaWithRelations });
  return defaultDb;
}

export function setDb(db: Db) {
  defaultDb = db;
}
