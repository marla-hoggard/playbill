import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { TestProject } from 'vitest/node';
import { TEMPLATE_DB, urlFor } from './utils/pg-url';

declare module 'vitest' {
  export interface ProvidedContext {
    adminUrl: string;
  }
}

export default async function setup(project: TestProject) {
  const container = await new PostgreSqlContainer('postgres:18').start();
  try {
    const adminUrl = urlFor(container.getConnectionUri(), 'postgres');

    const admin = new Pool({ connectionString: adminUrl });
    try {
      await admin.query(`CREATE DATABASE ${TEMPLATE_DB}`);
    } finally {
      await admin.end();
    }

    const tpl = new Pool({ connectionString: urlFor(adminUrl, TEMPLATE_DB) });
    try {
      await migrate(drizzle(tpl), {
        migrationsFolder: './server/db/migrations',
      });
    } finally {
      await tpl.end();
    }

    project.provide('adminUrl', adminUrl);
  } catch (error) {
    await container.stop();
    throw error;
  }
  return () => container.stop();
}
