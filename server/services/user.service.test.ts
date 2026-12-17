import { describe, it, expect } from 'vitest';
import { getTestDb } from '@/tests/utils/db';
import { insertTestUser } from '@/tests/utils/fixtures';
import { createUserService } from '@/server/services/user.service';
import assert from 'assert';

const testDb = getTestDb();
const UserService = createUserService(testDb);

describe('User Service', () => {
  describe('getUserById', () => {
    it('should return user by id', async () => {
      const created = await insertTestUser(testDb, { username: 'findbyid' });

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
      const created = await insertTestUser(testDb, {
        username: 'findbyusername',
      });

      const user = await UserService.getUserByUsername('findbyusername');

      assert(user);
      expect(user.id).toBe(created.id);
    });

    it('should find the user regardless of casing', async () => {
      const created = await insertTestUser(testDb, { username: 'MixedCase' });

      const user = await UserService.getUserByUsername('mIXEDcASE');

      assert(user);
      expect(user.id).toBe(created.id);
      expect(user.username).toBe('mixedcase');
      expect(user.displayUsername).toBe('MixedCase');
    });

    it('should return null for non-existent username', async () => {
      const user = await UserService.getUserByUsername('nobody');
      expect(user).toBeNull();
    });
  });

  describe('getUserByEmail', () => {
    it('should find the user regardless of casing', async () => {
      const created = await insertTestUser(testDb, {
        email: 'findme@example.com',
      });

      const user = await UserService.getUserByEmail(' FindMe@Example.com ');

      assert(user);
      expect(user.id).toBe(created.id);
    });

    it('should return null for non-existent email', async () => {
      const user = await UserService.getUserByEmail('nobody@example.com');
      expect(user).toBeNull();
    });
  });

  describe('getAllUsers', () => {
    it('should return all users', async () => {
      await insertTestUser(testDb, { username: 'user1' });
      await insertTestUser(testDb, { username: 'user2' });
      await insertTestUser(testDb, { username: 'user3' });

      const users = await UserService.getAllUsers();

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
    it('should update both name fields and the full name', async () => {
      const created = await insertTestUser(testDb, {
        firstName: 'Old',
        lastName: 'Name',
      });

      const updated = await UserService.updateUser(created.id, {
        firstName: 'New',
        lastName: 'Person',
      });

      assert(updated);
      expect(updated.firstName).toBe('New');
      expect(updated.lastName).toBe('Person');
      expect(updated.name).toBe('New Person');
    });

    it('should keep the full name in sync when only one name changes', async () => {
      const created = await insertTestUser(testDb, {
        firstName: 'Jane',
        lastName: 'Doe',
      });

      const updated = await UserService.updateUser(created.id, {
        lastName: ' Smith ',
      });

      assert(updated);
      expect(updated.firstName).toBe('Jane');
      expect(updated.lastName).toBe('Smith');
      expect(updated.name).toBe('Jane Smith');
    });

    it('should reject an empty update', async () => {
      const created = await insertTestUser(testDb);
      await expect(UserService.updateUser(created.id, {})).rejects.toThrow();
    });

    it('should return null for non-existent id', async () => {
      const updated = await UserService.updateUser('nonexistent', {
        firstName: 'Nobody',
      });
      expect(updated).toBeNull();
    });
  });

  describe('deleteUser', () => {
    it('should delete user and return true', async () => {
      const created = await insertTestUser(testDb);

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
});
