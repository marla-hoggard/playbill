import { describe, it, expect } from 'vitest';
import { testDb, UserService } from '../../tests/setup';
import * as schema from '@/server/db/schema';
import { eq } from 'drizzle-orm';
import assert from 'assert';

describe('User Service', () => {
  describe('createUser', () => {
    it('should create a new user with hashed password', async () => {
      const user = await UserService.createUser({
        username: 'testuser',
        email: 'test@example.com',
        firstName: 'Test',
        lastName: 'User',
        password: 'password123',
      });

      expect(user.id).toBeDefined();
      expect(user.username).toBe('testuser');
      expect(user.email).toBe('test@example.com');
      expect(user.firstName).toBe('Test');
      expect(user.lastName).toBe('User');
      expect(user.createdAt).toBeInstanceOf(Date);
      expect(user.updatedAt).toBeInstanceOf(Date);

      // Verify password is hashed in DB
      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, user.id));
      expect(dbUser?.[0].passwordHash).not.toBe('password123');
      expect(dbUser?.[0].passwordHash).toMatch(/^\$2[aby]\$\d+\$/);
    });

    it('should downcase the email address', async () => {
      const user = await UserService.createUser({
        username: 'testuser',
        email: ' TEST@EXAMPLE.COM ',
        firstName: 'Test',
        lastName: 'User',
        password: 'password123',
      });

      expect(user.id).toBeDefined();
      expect(user.username).toBe('testuser');
      expect(user.email).toBe('test@example.com');

      // Verify email is trimmed and downcased in DB
      const response = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, user.id));
      const dbUser = response?.[0];
      assert(dbUser);
      expect(dbUser.email).toBe('test@example.com');
    });

    it('should throw on duplicate username', async () => {
      await UserService.createUser({
        username: 'duplicate',
        email: 'first@example.com',
        firstName: 'First',
        lastName: 'User',
        password: 'password123',
      });

      await expect(
        UserService.createUser({
          username: 'duplicate',
          email: 'second@example.com',
          firstName: 'Second',
          lastName: 'User',
          password: 'password123',
        }),
      ).rejects.toThrow();
    });

    it('should throw on duplicate email', async () => {
      await UserService.createUser({
        username: 'first',
        email: 'duplicate@example.com',
        firstName: 'First',
        lastName: 'User',
        password: 'password123',
      });

      await expect(
        UserService.createUser({
          username: 'second',
          email: 'duplicate@example.com',
          firstName: 'Second',
          lastName: 'User',
          password: 'password123',
        }),
      ).rejects.toThrow();
    });
  });

  describe('getUserById', () => {
    it('should return user by id', async () => {
      const created = await UserService.createUser({
        username: 'findbyid',
        email: 'findbyid@example.com',
        firstName: 'Find',
        lastName: 'ById',
        password: 'password123',
      });

      const user = await UserService.getUserById(created.id);

      assert(user);
      expect(user.id).toBe(created.id);
      expect(user.username).toBe('findbyid');
    });

    it('should return null for non-existent id', async () => {
      const user = await UserService.getUserById('nonexistent');
      expect(user).toBeNull();
    });
  });

  describe('getUserByUsername', () => {
    it('should return user by username', async () => {
      await UserService.createUser({
        username: 'findbyusername',
        email: 'findbyusername@example.com',
        firstName: 'Find',
        lastName: 'ByUsername',
        password: 'password123',
      });

      const user = await UserService.getUserByUsername('findbyusername');

      assert(user);
      expect(user.username).toBe('findbyusername');
    });

    it('should be case insensitive', async () => {
      await UserService.createUser({
        username: 'FindByUsername',
        email: 'findbyusername@example.com',
        firstName: 'Find',
        lastName: 'ByUsername',
        password: 'password123',
      });

      const user = await UserService.getUserByUsername('findbyusername');
      assert(user);
      expect(user.username).toBe('FindByUsername');
    });

    it('should not find a partial match', async () => {
      await UserService.createUser({
        username: 'FindByUsername',
        email: 'findbyusername@example.com',
        firstName: 'Find',
        lastName: 'ByUsername',
        password: 'password123',
      });

      const user1 = await UserService.getUserByUsername('findbyuser');
      expect(user1).toBeNull();
      const user2 = await UserService.getUserByUsername('FindByUsername2');
      expect(user2).toBeNull();
    });

    it('should return null for non-existent username', async () => {
      const user = await UserService.getUserByUsername('nonexistent');
      expect(user).toBeNull();
    });
  });

  describe('getUserByEmail', () => {
    it('should return user by email', async () => {
      await UserService.createUser({
        username: 'findbyemail',
        email: 'findbyemail@example.com',
        firstName: 'Find',
        lastName: 'ByEmail',
        password: 'password123',
      });

      const user = await UserService.getUserByEmail('findbyemail@example.com');

      assert(user);
      expect(user.email).toBe('findbyemail@example.com');
    });

    it('should return null for non-existent email', async () => {
      const user = await UserService.getUserByEmail('nonexistent@example.com');
      expect(user).toBeNull();
    });

    it('should be case insensitive', async () => {
      await UserService.createUser({
        username: 'FindByEmail',
        email: 'findbyemail@example.com',
        firstName: 'Find',
        lastName: 'ByEmail',
        password: 'password123',
      });

      const user = await UserService.getUserByEmail('FINDBYEMAIL@example.com');
      assert(user);
      expect(user.email).toBe('findbyemail@example.com');
    });

    it('should not find a partial match', async () => {
      await UserService.createUser({
        username: 'FindByEmail',
        email: 'findbyemail@example.com',
        firstName: 'Find',
        lastName: 'ByEmail',
        password: 'password123',
      });

      const user1 = await UserService.getUserByEmail('findbyemail@example.co');
      expect(user1).toBeNull();
      const user2 = await UserService.getUserByEmail(
        'findbyemail@example.comcom',
      );
      expect(user2).toBeNull();
    });
  });

  describe('getAllUsers', () => {
    it('should return all users', async () => {
      await UserService.createUser({
        username: 'user1',
        email: 'user1@example.com',
        firstName: 'User',
        lastName: 'One',
        password: 'password',
      });
      await UserService.createUser({
        username: 'user2',
        email: 'user2@example.com',
        firstName: 'User',
        lastName: 'Two',
        password: 'password',
      });
      await UserService.createUser({
        username: 'user3',
        email: 'user3@example.com',
        firstName: 'User',
        lastName: 'Three',
        password: 'password',
      });

      const users = await UserService.getAllUsers();

      expect(users).toHaveLength(3);
      expect(users.map((u) => u.username).sort()).toEqual([
        'user1',
        'user2',
        'user3',
      ]);
    });

    it('should return empty array when no users exist', async () => {
      const users = await UserService.getAllUsers();
      expect(users).toEqual([]);
    });
  });

  describe('updateUser', () => {
    it('should update user username', async () => {
      const created = await UserService.createUser({
        username: 'updateuser',
        email: 'old@example.com',
        firstName: 'Update',
        lastName: 'User',
        password: 'password123',
      });

      const updated = await UserService.updateUser(created.id, {
        username: 'newusername',
      });

      assert(updated);
      expect(updated.email).toBe('old@example.com');
      expect(updated.username).toBe('newusername');
    });

    it('should update user email', async () => {
      const created = await UserService.createUser({
        username: 'updateuser',
        email: 'old@example.com',
        firstName: 'Update',
        lastName: 'User',
        password: 'password123',
      });

      const updated = await UserService.updateUser(created.id, {
        email: 'new@example.com',
      });

      assert(updated);
      expect(updated.email).toBe('new@example.com');
      expect(updated.username).toBe('updateuser');
    });

    it('should update user email with a lowercase email', async () => {
      const created = await UserService.createUser({
        username: 'updateuser',
        email: 'old@example.com',
        firstName: 'Update',
        lastName: 'User',
        password: 'password123',
      });

      const updated = await UserService.updateUser(created.id, {
        email: 'NEW123@example.com',
      });

      assert(updated);
      expect(updated.email).toBe('new123@example.com');
      expect(updated.username).toBe('updateuser');
    });

    it('should update name fields', async () => {
      const created = await UserService.createUser({
        username: 'updatename',
        email: 'updatename@example.com',
        firstName: 'Old',
        lastName: 'Name',
        password: 'password123',
      });

      const updated = await UserService.updateUser(created.id, {
        firstName: 'New',
        lastName: 'Name',
      });

      assert(updated);
      expect(updated.firstName).toBe('New');
      expect(updated.lastName).toBe('Name');
    });

    it('should return null for non-existent id', async () => {
      const updated = await UserService.updateUser('nonexistent', {
        email: 'new@example.com',
      });
      expect(updated).toBeNull();
    });
  });

  describe('deleteUser', () => {
    it('should delete user and return true', async () => {
      const created = await UserService.createUser({
        username: 'deleteuser',
        email: 'deleteuser@example.com',
        firstName: 'Delete',
        lastName: 'User',
        password: 'password123',
      });

      const result = await UserService.deleteUser(created.id);
      expect(result).toBe(true);

      const user = await UserService.getUserById(created.id);
      expect(user).toBeNull();
    });

    it('should return false for non-existent id', async () => {
      const result = await UserService.deleteUser('nonexistent');
      expect(result).toBe(false);
    });
  });

  describe('verifyPassword', () => {
    it('should return true for correct password', async () => {
      const created = await UserService.createUser({
        username: 'verifypass',
        email: 'verifypass@example.com',
        firstName: 'Verify',
        lastName: 'Pass',
        password: 'correctpassword',
      });

      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, created.id));

      const result = await UserService.verifyPassword(
        dbUser![0],
        'correctpassword',
      );
      expect(result).toBe(true);
    });

    it('should return false for incorrect password', async () => {
      const created = await UserService.createUser({
        username: 'verifypass2',
        email: 'verifypass2@example.com',
        firstName: 'Verify',
        lastName: 'Pass2',
        password: 'correctpassword',
      });

      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, created.id));

      const result = await UserService.verifyPassword(
        dbUser![0],
        'wrongpassword',
      );
      expect(result).toBe(false);
    });

    it('should return false for user without password hash', async () => {
      const result = await UserService.verifyPassword(
        { passwordHash: null },
        'anypassword',
      );
      expect(result).toBe(false);
    });
  });

  describe('updatePassword', () => {
    it('should update the password and return true when old password is correct', async () => {
      const created = await UserService.createUser({
        username: 'updpass',
        email: 'updpass@example.com',
        firstName: 'Update',
        lastName: 'Pass',
        password: 'oldpassword123',
      });

      const result = await UserService.updatePassword(
        created.id,
        'oldpassword123',
        'newpassword456',
      );
      expect(result).toBe(true);

      // Verify the old password no longer works
      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, created.id));
      const oldCheck = await UserService.verifyPassword(dbUser![0], 'oldpassword123');
      expect(oldCheck).toBe(false);

      // Verify the new password works
      const newCheck = await UserService.verifyPassword(dbUser![0], 'newpassword456');
      expect(newCheck).toBe(true);
    });

    it('should return false when old password is incorrect', async () => {
      const created = await UserService.createUser({
        username: 'updpass2',
        email: 'updpass2@example.com',
        firstName: 'Update',
        lastName: 'Pass2',
        password: 'oldpassword123',
      });

      const result = await UserService.updatePassword(
        created.id,
        'wrongoldpassword',
        'newpassword456',
      );
      expect(result).toBe(false);

      // Verify password was not changed
      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, created.id));
      const stillValid = await UserService.verifyPassword(dbUser![0], 'oldpassword123');
      expect(stillValid).toBe(true);
      const newInvalid = await UserService.verifyPassword(dbUser![0], 'newpassword456');
      expect(newInvalid).toBe(false);
    });

    it('should return false for non-existent user', async () => {
      const result = await UserService.updatePassword(
        'nonexistent',
        'oldpassword123',
        'newpassword456',
      );
      expect(result).toBe(false);
    });

    it('should hash the new password in the database', async () => {
      const created = await UserService.createUser({
        username: 'hashpass',
        email: 'hashpass@example.com',
        firstName: 'Hash',
        lastName: 'Pass',
        password: 'oldpassword123',
      });

      await UserService.updatePassword(created.id, 'oldpassword123', 'newpassword456');

      const dbUser = await testDb?.db
        .select()
        .from(schema.users)
        .where(eq(schema.users.id, created.id));
      expect(dbUser?.[0].passwordHash).not.toBe('newpassword456');
      expect(dbUser?.[0].passwordHash).toMatch(/^\$2[aby]\$\d+\$/);
    });
  });
});
