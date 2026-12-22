import {
  collection,
  doc,
  getDoc,
  Timestamp,
  query,
  where,
  limit,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  orderBy,
  startAfter,
  DocumentSnapshot,
  documentId,
  getCountFromServer,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { User, UserRole } from '../types';
import { replicateWrite } from '../services/databaseConnectionManager';

/**
 * Repository for managing User entities in Firestore
 * Provides CRUD operations and query methods with pagination
 */
export class UserRepository {
  private readonly collectionName = 'users';

  /**
   * Check if a UID belongs to an administrator
   * @param userId - The UID to check
   * @returns Promise<boolean>
   */
  async isAdminId(userId: string): Promise<boolean> {
    try {
      const user = await this.getUserById(userId);
      if (!user) return false;
      const role = user.role as any;
      return role === UserRole.ADMINISTRATOR || role === 'ADMINISTRATOR' || role === 'admin';
    } catch (error) {
      console.error('Error checking admin status:', error);
      return false;
    }
  }

  /**
   * Get a user by their ID
   * @param userId - The unique identifier of the user
   * @returns Promise<User | null> The user if found, null otherwise
   */
  async getUserById(userId: string): Promise<User | null> {
    try {
      const userDoc = await getDoc(doc(db, this.collectionName, userId));
      if (!userDoc.exists()) return null;
      return { ...userDoc.data(), userId: userDoc.id } as User;
    } catch (error) {
      console.error('Error getting user by ID:', error);
      throw new Error(`Failed to get user with ID ${userId}`);
    }
  }

  /** Find someone by the student ID on their profile (as typed, then in capitals). */
  async getUserByCollegeId(collegeId: string): Promise<User | null> {
    const id = collegeId.trim();
    for (const value of Array.from(new Set([id, id.toUpperCase()]))) {
      const snap = await getDocs(query(collection(db, this.collectionName), where('profile.collegeId', '==', value), limit(1)));
      if (!snap.empty) return { ...snap.docs[0].data(), userId: snap.docs[0].id } as User;
    }
    return null;
  }

  /**
   * Get a user by their email address
   * @param email - The email address of the user
   * @returns Promise<User | null> The user if found, null otherwise
   */
  async getUserByEmail(email: string): Promise<User | null> {
    try {
      const q = query(collection(db, this.collectionName), where('email', '==', email), limit(1));
      const querySnapshot = await getDocs(q);
      if (querySnapshot.empty) return null;
      const userDoc = querySnapshot.docs[0];
      return { ...userDoc.data(), userId: userDoc.id } as User;
    } catch (error) {
      console.error('Error getting user by email:', error);
      throw new Error(`Failed to get user with email ${email}`);
    }
  }

  /**
   * Create a new user with a specific ID (usually from Firebase Auth)
   * @param userData - The user data including userId
   * @returns Promise<User> The created user
   */
  async createUser(userData: User): Promise<User> {
    try {
      const { userId, ...data } = userData;
      await replicateWrite(async () => {
        await setDoc(doc(db, this.collectionName, userId), {
          ...data,
          createdAt: data.createdAt || Timestamp.now(),
          lastLogin: data.lastLogin || Timestamp.now(),
        });
      });

      return userData;
    } catch (error) {
      console.error('Error creating user:', error);
      throw new Error('Failed to create user');
    }
  }

  /**
   * Update an existing user
   * @param userId - The ID of the user to update
   * @param updates - Partial user data to update
   * @returns Promise<void>
   */
  async updateUser(userId: string, updates: Partial<Omit<User, 'userId'>>): Promise<void> {
    try {
      await replicateWrite(async () => {
        const userRef = doc(db, this.collectionName, userId);
        await updateDoc(userRef, updates);
      });
    } catch (error) {
      console.error('Error updating user:', error);
      throw new Error(`Failed to update user with ID ${userId}`);
    }
  }

  /**
   * Update a user's last login timestamp
   * @param userId - The ID of the user
   */
  async updateLastLogin(userId: string): Promise<void> {
    try {
      await this.updateUser(userId, { lastLogin: Timestamp.now() });
    } catch (error) {
      console.error('Error updating last login timestamp:', error);
    }
  }

  /**
   * Delete a user
   * @param userId - The ID of the user to delete
   * @returns Promise<void>
   */
  async deleteUser(userId: string): Promise<void> {
    try {
      await replicateWrite(async () => {
        await deleteDoc(doc(db, this.collectionName, userId));
      });
    } catch (error) {
      console.error('Error deleting user:', error);
      throw new Error(`Failed to delete user with ID ${userId}`);
    }
  }

  /**
   * Query users with pagination
   * @param pageSize - Number of users per page
   * @param lastDoc - Last document from previous page (for pagination)
   * @param role - Optional role filter
   * @returns Promise with users array and last document
   */
  async queryUsers(
    pageSize: number = 20,
    lastDoc?: DocumentSnapshot,
    role?: UserRole
  ): Promise<{ users: User[]; lastDoc: DocumentSnapshot | null }> {
    try {
      let q = query(
        collection(db, this.collectionName),
        orderBy('createdAt', 'desc'),
        limit(pageSize)
      );

      if (role) {
        q = query(
          collection(db, this.collectionName),
          where('role', '==', role),
          orderBy('createdAt', 'desc'),
          limit(pageSize)
        );
      }

      if (lastDoc) {
        q = query(
          collection(db, this.collectionName),
          orderBy('createdAt', 'desc'),
          startAfter(lastDoc),
          limit(pageSize)
        );

        if (role) {
          q = query(
            collection(db, this.collectionName),
            where('role', '==', role),
            orderBy('createdAt', 'desc'),
            startAfter(lastDoc),
            limit(pageSize)
          );
        }
      }

      const querySnapshot = await getDocs(q);

      const users: User[] = querySnapshot.docs.map(doc => ({
        ...doc.data(),
        userId: doc.id,
      } as User));

      const lastDocument = querySnapshot.docs.length > 0
        ? querySnapshot.docs[querySnapshot.docs.length - 1]
        : null;

      return { users, lastDoc: lastDocument };
    } catch (error) {
      console.error('Error querying users:', error);
      throw new Error('Failed to query users');
    }
  }

  /**
   * Get all users with a specific role
   * @param role - The role to filter by
   * @returns Promise<User[]> Array of users with the specified role
   */
  async getUsersByRole(role: UserRole): Promise<User[]> {
    try {
      const q = query(
        collection(db, this.collectionName),
        where('role', '==', role)
      );

      const querySnapshot = await getDocs(q);

      return querySnapshot.docs.map(doc => ({
        ...doc.data(),
        userId: doc.id,
      } as User));
    } catch (error) {
      console.error('Error getting users by role:', error);
      throw new Error(`Failed to get users with role ${role}`);
    }
  }

  /** In-memory cache so the same profile isn't re-read during a session. */
  private userCache = new Map<string, User>();

  /**
   * Fetch specific users by ID in batches of 30 (Firestore `in` limit).
   * Costs one read per user not already cached; never scans the whole collection.
   */
  async getUsersByIds(userIds: string[]): Promise<User[]> {
    const unique = Array.from(new Set(userIds.filter(Boolean)));
    const missing = unique.filter((id) => !this.userCache.has(id));
    for (let i = 0; i < missing.length; i += 30) {
      const chunk = missing.slice(i, i + 30);
      try {
        const snap = await getDocs(query(collection(db, this.collectionName), where(documentId(), 'in', chunk)));
        snap.docs.forEach((d) => this.userCache.set(d.id, { ...d.data(), userId: d.id } as User));
      } catch (error) {
        console.error('Error getting users by IDs:', error);
      }
    }
    return unique.map((id) => this.userCache.get(id)).filter((u): u is User => !!u);
  }

  /**
   * Search users by email prefix (server-side, max `max` reads).
   */
  async searchUsersByEmailPrefix(prefix: string, max: number = 10): Promise<User[]> {
    const p = prefix.trim().toLowerCase();
    if (p.length < 2) return [];
    try {
      const q = query(
        collection(db, this.collectionName),
        where('email', '>=', p),
        where('email', '<=', p + ''),
        limit(max)
      );
      const snap = await getDocs(q);
      const users = snap.docs.map((d) => ({ ...d.data(), userId: d.id } as User));
      users.forEach((u) => this.userCache.set(u.userId, u));
      return users;
    } catch (error) {
      console.error('Error searching users:', error);
      return [];
    }
  }

  /** Total number of user profiles (aggregation query: ~1 read per 1,000 users). */
  async countUsers(role?: UserRole): Promise<number> {
    const base = collection(db, this.collectionName);
    const q = role ? query(base, where('role', '==', role)) : base;
    const snap = await getCountFromServer(q);
    return snap.data().count;
  }

  /**
   * Get all users (without pagination).
   * WARNING: reads every user document (5,000+ reads). Admin export only; never call
   * from pages students or officers open.
   * @returns Promise<User[]> Array of all users
   */
  async getAllUsers(): Promise<User[]> {
    try {
      const querySnapshot = await getDocs(collection(db, this.collectionName));
      return querySnapshot.docs.map(doc => ({
        ...doc.data(),
        userId: doc.id,
      } as User));
    } catch (error) {
      console.error('Error getting all users:', error);
      throw new Error('Failed to get all users');
    }
  }
}

export const userRepository = new UserRepository();
