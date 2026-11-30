import { UserRepository } from './userRepository';
import { User, UserRole, UserProfile, NotificationPreferences } from '../types';
import { Timestamp } from 'firebase/firestore';

// Mock Firebase Firestore
jest.mock('firebase/firestore');
jest.mock('../services/firebase', () => ({
  db: {},
  adminDb: {},
  managerDb: {},
  studentDb: {},
  setDatabaseForRole: jest.fn(),
}));

import {
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore';

describe('UserRepository', () => {
  let userRepository: UserRepository;

  beforeEach(() => {
    userRepository = new UserRepository();
    jest.clearAllMocks();
  });

  const createTestUser = (overrides?: Partial<User>): User => {
    const profile: UserProfile = {
      firstName: 'John',
      lastName: 'Doe',
      email: overrides?.email || `test${Date.now()}@example.com`,
      interests: ['coding', 'music'],
    };

    const preferences: NotificationPreferences = {
      emailNotifications: true,
      pushNotifications: true,
      eventReminders: true,
      clubAnnouncements: true,
    };

    return {
      userId: overrides?.userId || `user_${Math.random().toString(36).substr(2, 9)}_${Date.now()}`,
      email: profile.email,
      passwordHash: 'hashed_password_123',
      role: UserRole.STUDENT,
      profile,
      preferences,
      createdAt: Timestamp.now(),
      lastLogin: Timestamp.now(),
      ...overrides,
    };
  };

  describe('isAdminId', () => {
    it('should return true if user has admin role', async () => {
      const mockDoc = {
        exists: () => true,
        data: () => ({ role: UserRole.ADMINISTRATOR }),
      };
      (getDoc as jest.Mock).mockResolvedValue(mockDoc);

      const result = await userRepository.isAdminId('admin-id');
      expect(result).toBe(true);
    });

    it('should return false if user role is not admin', async () => {
      const mockDoc = {
        exists: () => true,
        data: () => ({ role: UserRole.STUDENT }),
      };
      (getDoc as jest.Mock).mockResolvedValue(mockDoc);

      const result = await userRepository.isAdminId('student-id');
      expect(result).toBe(false);
    });

    it('should return false if user doc does not exist', async () => {
      const mockDoc = {
        exists: () => false,
      };
      (getDoc as jest.Mock).mockResolvedValue(mockDoc);

      const result = await userRepository.isAdminId('unknown-id');
      expect(result).toBe(false);
    });
  });

  describe('createUser', () => {
    it('should create a user with valid data', async () => {
      const userData = createTestUser();
      (setDoc as jest.Mock).mockResolvedValue(undefined);

      const user = await userRepository.createUser(userData);

      expect(user.userId).toBe(userData.userId);
      expect(user.email).toBe(userData.email);
      expect(setDoc).toHaveBeenCalled();
    });
  });

  describe('getUserById', () => {
    it('should retrieve a user by ID', async () => {
      const userData = createTestUser();
      const mockDoc = {
        exists: () => true,
        id: userData.userId,
        data: () => userData,
      };
      (getDoc as jest.Mock).mockResolvedValue(mockDoc);

      const retrievedUser = await userRepository.getUserById(userData.userId);

      expect(retrievedUser).not.toBeNull();
      expect(retrievedUser?.userId).toBe(userData.userId);
      expect(getDoc).toHaveBeenCalled();
    });

    it('should return null for non-existent user ID', async () => {
      const mockDoc = {
        exists: () => false,
      };
      (getDoc as jest.Mock).mockResolvedValue(mockDoc);

      const user = await userRepository.getUserById('non-existent-id');
      expect(user).toBeNull();
    });
  });

  describe('getUserByEmail', () => {
    it('should retrieve a user by email', async () => {
      const userData = createTestUser();
      const mockSnapshot = {
        empty: false,
        docs: [{
          id: userData.userId,
          data: () => userData,
        }],
      };
      (getDocs as jest.Mock).mockResolvedValue(mockSnapshot);

      const retrievedUser = await userRepository.getUserByEmail(userData.email);

      expect(retrievedUser).not.toBeNull();
      expect(retrievedUser?.email).toBe(userData.email);
    });

    it('should return null for non-existent email', async () => {
      const mockSnapshot = {
        empty: true,
        docs: [],
      };
      (getDocs as jest.Mock).mockResolvedValue(mockSnapshot);

      const user = await userRepository.getUserByEmail('nonexistent@example.com');
      expect(user).toBeNull();
    });
  });

  describe('updateUser', () => {
    it('should update user profile', async () => {
      (updateDoc as jest.Mock).mockResolvedValue(undefined);

      await userRepository.updateUser('user-1', { role: UserRole.CLUB_OFFICER });
      expect(updateDoc).toHaveBeenCalled();
    });
  });

  describe('deleteUser', () => {
    it('should delete a user', async () => {
      (deleteDoc as jest.Mock).mockResolvedValue(undefined);

      await userRepository.deleteUser('user-1');
      expect(deleteDoc).toHaveBeenCalled();
    });
  });

  describe('queryUsers', () => {
    it('should query users with pagination', async () => {
      const userData = createTestUser();
      const mockSnapshot = {
        docs: [{
          id: userData.userId,
          data: () => userData,
        }],
      };
      (getDocs as jest.Mock).mockResolvedValue(mockSnapshot);

      const result = await userRepository.queryUsers(10);

      expect(result.users.length).toBe(1);
      expect(result.lastDoc).not.toBeNull();
    });

    it('should filter users by role', async () => {
      const userData = createTestUser({ role: UserRole.CLUB_OFFICER });
      const mockSnapshot = {
        docs: [{
          id: userData.userId,
          data: () => userData,
        }],
      };
      (getDocs as jest.Mock).mockResolvedValue(mockSnapshot);

      const result = await userRepository.queryUsers(10, undefined, UserRole.CLUB_OFFICER);

      expect(result.users.length).toBe(1);
      expect(result.users[0].role).toBe(UserRole.CLUB_OFFICER);
    });
  });

  describe('getUsersByRole', () => {
    it('should get all users with a specific role', async () => {
      const userData = createTestUser({ role: UserRole.STUDENT });
      const mockSnapshot = {
        docs: [{
          id: userData.userId,
          data: () => userData,
        }],
      };
      (getDocs as jest.Mock).mockResolvedValue(mockSnapshot);

      const users = await userRepository.getUsersByRole(UserRole.STUDENT);

      expect(users.length).toBe(1);
      expect(users[0].role).toBe(UserRole.STUDENT);
    });
  });
});
