import * as schema from '@/server/db/schema';
import { eq, sql } from 'drizzle-orm';
import {
  type UpdateUserData,
  type User,
  ZUpdateUserData,
} from '@/types/user';
import { getDb, type Db } from '@/server/db/client';
import { users } from '@/server/db/schema';
import { AnyPgColumn } from 'drizzle-orm/pg-core';

/** Selects only the public fields. Keep in sync with ZUser */
const publicUserColumns = {
  id: users.id,
  username: users.username,
  displayUsername: users.displayUsername,
  firstName: users.firstName,
  lastName: users.lastName,
  name: users.name,
} satisfies Record<keyof User, AnyPgColumn>;

/**
 * Reads and updates users. Creating users and anything involving passwords or sessions
 * goes through Better Auth (server/auth/auth.ts) instead.
 */
function createUserService(db: Db) {
  const service = {
    async getUserById(id: string): Promise<User | null> {
      const user = await db
        .select(publicUserColumns)
        .from(schema.users)
        .where(eq(schema.users.id, id));
      return user[0] ?? null;
    },

    /** Looks up a user by their username (case-insensitive) */
    async getUserByUsername(username: string): Promise<User | null> {
      const user = await db
        .select(publicUserColumns)
        .from(schema.users)
        // Usernames are always stored in lowercase, the original casing is in displayUsername
        .where(eq(schema.users.username, username.trim().toLowerCase()));
      return user[0] ?? null;
    },

    /** Looks up a user by their email (case-insensitive) */
    async getUserByEmail(email: string): Promise<User | null> {
      const user = await db
        .select(publicUserColumns)
        .from(schema.users)
        // Performs a case-insensitive lookup - emails are always stored in lowercase
        .where(eq(schema.users.email, email.trim().toLowerCase()));
      return user[0] ?? null;
    },

    async getAllUsers(): Promise<User[]> {
      return await db.select(publicUserColumns).from(schema.users);
    },

    async updateUser(id: string, data: UpdateUserData): Promise<User | null> {
      const normalizedData = ZUpdateUserData.parse(data);
      const { firstName, lastName } = normalizedData;

      const [updatedUser] = await db
        .update(schema.users)
        .set({
          ...normalizedData,
          // name is derived from first and last names. Postgres evaluates the columns in SET with
          // their old values, so an omitted name part keeps its current value
          name: sql`${firstName ?? schema.users.firstName} || ' ' || ${lastName ?? schema.users.lastName}`,
        })
        .where(eq(schema.users.id, id))
        .returning(publicUserColumns);

      return updatedUser ?? null;
    },

    /**
     * Deletes a user by their id, along with their sessions and accounts
     * @returns True if the user was deleted, false otherwise
     * */
    async deleteUser(id: string): Promise<boolean> {
      const result = await db
        .delete(schema.users)
        .where(eq(schema.users.id, id));
      return !!result.rowCount;
    },
  };

  return service;
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 * Use this export for any application code that should connect to the main database
 */
export default createUserService(getDb());

/**
 * Factory function to create a new user service with a custom database connection
 * Use this for testing or multi-tenancy scenarios
 */
export { createUserService };
