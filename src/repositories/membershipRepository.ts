import {
    collection,
    doc,
    getDoc,
    getDocs,
    setDoc,
    updateDoc,
    deleteDoc,
    query,
    where,
    limit,
    Timestamp,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { Membership, ClubRole } from '../types';
import { replicateWrite } from '../services/databaseConnectionManager';

/**
 * Repository for managing Membership entities in Firestore
 * Provides CRUD operations and queries for student memberships in clubs
 */
export class MembershipRepository {
  private readonly collectionName = 'memberships';

  /**
   * Get a membership by its ID
   * @param membershipId - The unique identifier of the membership
   * @returns Promise<Membership | null> The membership if found, null otherwise
   */
  async getMembershipById(membershipId: string): Promise<Membership | null> {
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, membershipId));
      if (!docSnap.exists()) {
        return null;
      }
      return {
        ...docSnap.data(),
        membershipId: docSnap.id,
      } as Membership;
    } catch (error) {
      console.error('Error getting membership by ID:', error);
      throw new Error(`Failed to get membership with ID ${membershipId}`);
    }
  }

  /**
   * Get a membership record for a specific student in a specific club
   * @param studentId - The ID of the student
   * @param clubId - The ID of the club
   * @returns Promise<Membership | null> The membership if found
   */
  async getMembershipByStudentAndClub(studentId: string, clubId: string): Promise<Membership | null> {
    try {
      const q = query(
        collection(db, this.collectionName),
        where('studentId', '==', studentId),
        where('clubId', '==', clubId),
        limit(1)
      );
      const snap = await getDocs(q);
      if (snap.empty) {
        return null;
      }
      const docSnap = snap.docs[0];
      return {
        ...docSnap.data(),
        membershipId: docSnap.id,
      } as Membership;
    } catch (error) {
      console.error('Error getting membership by student and club:', error);
      throw new Error(`Failed to get membership for student ${studentId} and club ${clubId}`);
    }
  }

  /**
   * Create a new membership record
   * @param membershipData - The membership data (without membershipId)
   * @returns Promise<Membership> The created membership record
   */
  async createMembership(membershipData: Omit<Membership, 'membershipId'>): Promise<Membership> {
    try {
      const docRef = doc(collection(db, this.collectionName));
      const membershipId = docRef.id;

      const createdMembership: Membership = {
        membershipId,
        ...membershipData,
        joinedAt: membershipData.joinedAt || Timestamp.now(),
      };

      await replicateWrite(async () => {
        await setDoc(doc(db, this.collectionName, membershipId), {
          ...membershipData,
          joinedAt: membershipData.joinedAt || Timestamp.now(),
        });
      });

      return createdMembership;
    } catch (error) {
      console.error('Error creating membership:', error);
      throw new Error('Failed to create membership record');
    }
  }

  /**
   * Update a member's role in a club
   * @param studentId - The ID of the student
   * @param clubId - The ID of the club
   * @param role - The new role to assign
   * @returns Promise<void>
   */
  async updateMembershipRole(studentId: string, clubId: string, role: ClubRole): Promise<void> {
    try {
      const membership = await this.getMembershipByStudentAndClub(studentId, clubId);
      if (!membership) {
        throw new Error(`Membership not found for student ${studentId} and club ${clubId}`);
      }
      await replicateWrite(async () => {
        await updateDoc(doc(db, this.collectionName, membership.membershipId), { role });
      });
    } catch (error) {
      console.error('Error updating membership role:', error);
      throw new Error(`Failed to update membership role for student ${studentId} and club ${clubId}`);
    }
  }

  /**
   * Delete a membership record for a student in a club
   * @param studentId - The ID of the student
   * @param clubId - The ID of the club
   * @returns Promise<void>
   */
  async deleteMembershipByStudentAndClub(studentId: string, clubId: string): Promise<void> {
    try {
      const membership = await this.getMembershipByStudentAndClub(studentId, clubId);
      if (!membership) {
        return;
      }
      await replicateWrite(async () => {
        await deleteDoc(doc(db, this.collectionName, membership.membershipId));
      });
    } catch (error) {
      console.error('Error deleting membership:', error);
      throw new Error(`Failed to delete membership for student ${studentId} and club ${clubId}`);
    }
  }

  /**
   * Get all memberships for a specific student
   * @param studentId - The ID of the student
   * @returns Promise<Membership[]> Array of active/inactive memberships
   */
  async getMembershipsByStudent(studentId: string): Promise<Membership[]> {
    try {
      const q = query(
        collection(db, this.collectionName),
        where('studentId', '==', studentId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(doc => ({
        ...doc.data(),
        membershipId: doc.id,
      } as Membership));
    } catch (error) {
      console.error('Error getting memberships by student:', error);
      throw new Error(`Failed to get memberships for student ${studentId}`);
    }
  }

  /**
   * Get all memberships for a specific club
   * @param clubId - The ID of the club
   * @returns Promise<Membership[]> Array of memberships in the club
   */
  async getMembershipsByClub(clubId: string): Promise<Membership[]> {
    try {
      const q = query(
        collection(db, this.collectionName),
        where('clubId', '==', clubId)
      );
      const snap = await getDocs(q);
      return snap.docs.map(doc => ({
        ...doc.data(),
        membershipId: doc.id,
      } as Membership));
    } catch (error) {
      console.error('Error getting memberships by club:', error);
      throw new Error(`Failed to get memberships for club ${clubId}`);
    }
  }
}

export const membershipRepository = new MembershipRepository();
