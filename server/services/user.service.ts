import * as schema from '@/server/db/schema';
import { eq, sql } from 'drizzle-orm';
import { generateId } from '@/server/db/id';
import bcrypt from 'bcryptjs';
import {
  type CreateUserData,
  type UpdateUserData,
  type User,
  ZUpdateUserData,
  ZCreateUserData,
} from '@/types/user';
import { getDb } from '@/server/db/client';
import { DuplicateResourceError } from '@/server/errors';
import { classifyDbError } from '@/server/db/errors';
import { users } from '@/server/db/schema';
import { AnyPgColumn } from 'drizzle-orm/pg-core';

const publicUserColumns = {
  id: users.id,
  username: users.username,
  email: users.email,
  firstName: users.firstName,
  lastName: users.lastName,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
} satisfies Record<keyof User, AnyPgColumn>;

export interface UserService {
  createUser(data: CreateUserData): Promise<User>;
  getUserById(id: string): Promise<User | null>;
  getUserByUsername(username: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  getAllUsers(): Promise<User[]>;
  updateUser(id: string, data: UpdateUserData): Promise<User | null>;
  deleteUser(id: string): Promise<boolean>;
  verifyPassword(password: string, passwordHash: string): Promise<boolean>;
  updatePassword(
    id: string,
    oldPassword: string,
    newPassword: string,
  ): Promise<boolean>;
}

function createUserService(
  db: ReturnType<typeof import('drizzle-orm/node-postgres').drizzle>,
): UserService {
  return {
    async createUser(data: CreateUserData): Promise<User> {
      const id = generateId();
      const normalizedData = ZCreateUserData.parse(data);
      const passwordHash = await bcrypt.hash(normalizedData.password, 10);

      try {
        const [user] = await db
          .insert(schema.users)
          .values({
            id,
            username: normalizedData.username,
            email: normalizedData.email,
            firstName: normalizedData.firstName,
            lastName: normalizedData.lastName,
            passwordHash,
          })
          .returning(publicUserColumns);

        return user;
      } catch (error) {
        const uniqueViolation = getUniqueViolation(error);
        if (uniqueViolation) {
          throw new DuplicateResourceError(
            uniqueViolation.field,
            uniqueViolation.message,
          );
        }
        throw error;
      }
    },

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
        .where(
          // Performs a case-insensitive lookup - usernames are stored/displayed with original casing
          eq(sql`lower(${schema.users.username})`, sql`lower(${username})`),
        );
      return user[0] ?? null;
    },

    /** Looks up a user by their email (case-insensitive) */
    async getUserByEmail(email: string): Promise<User | null> {
      const user = await db
        .select(publicUserColumns)
        .from(schema.users)
        // Performs a case-insensitive lookup - unlike usernames, emails are always stored in lowercase
        .where(eq(schema.users.email, email.toLowerCase()));
      return user[0] ?? null;
    },

    async getAllUsers(): Promise<User[]> {
      return await db.select(publicUserColumns).from(schema.users);
    },

    async updateUser(id: string, data: UpdateUserData): Promise<User | null> {
      const normalizedData = ZUpdateUserData.parse(data);

      const [updatedUser] = await db
        .update(schema.users)
        .set(normalizedData)
        .where(eq(schema.users.id, id))
        .returning(publicUserColumns);

      return updatedUser ?? null;
    },

    /**
     * Deletes a user by their id
     * @returns True if the user was deleted, false otherwise
     * */
    async deleteUser(id: string): Promise<boolean> {
      const result = await db
        .delete(schema.users)
        .where(eq(schema.users.id, id));
      return !!result.rowCount;
    },

    /**
     * @param userId The id of the user to verify
     * @param password The plain text password to verify (from user input)
     */
    async verifyPassword(userId: string, password: string): Promise<boolean> {
      const [user] = await db
        .select({ passwordHash: schema.users.passwordHash })
        .from(schema.users)
        .where(eq(schema.users.id, userId));

      if (!user?.passwordHash) return false;
      return bcrypt.compare(password, user.passwordHash);
    },

    /**
     * Updates a user's password if the old password is correct
     * @param id
     * @param oldPassword
     * @param newPassword
     * @returns boolean indicating success
     */
    async updatePassword(
      id: string,
      oldPassword: string,
      newPassword: string,
    ): Promise<boolean> {
      const isCorrectOldPassword = await this.verifyPassword(id, oldPassword);
      if (!isCorrectOldPassword) return false;

      const passwordHash = await bcrypt.hash(newPassword, 10);
      await db
        .update(schema.users)
        .set({ passwordHash })
        .where(eq(schema.users.id, id));

      return true;
    },
  };
}

type FieldMessage = { field: string; message: string };

const UNIQUE_MESSAGES: Record<string, FieldMessage> = {
  users_username_lower_idx: {
    field: 'username',
    message: 'This username is taken',
  },
  users_email_unique: {
    field: 'email',
    message: 'An account with this email already exists',
  },
};

function getUniqueViolation(err: unknown): FieldMessage | null {
  const e = classifyDbError(err);
  if (e?.kind !== 'unique') return null;
  return UNIQUE_MESSAGES[e.constraint] ?? null;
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
