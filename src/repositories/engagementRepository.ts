import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { Engagement, EngagementResponse } from '../types';
import { replicateAddDoc, replicateUpdateDoc, replicateDeleteDoc } from '../services/databaseConnectionManager';

export const getTimestampMs = (timestamp: any): number => {
  if (!timestamp) return 0;
  if (typeof timestamp.toMillis === 'function') {
    return timestamp.toMillis();
  }
  if (timestamp.seconds !== undefined && typeof timestamp.seconds === 'number') {
    return timestamp.seconds * 1000;
  }
  if (timestamp instanceof Date) {
    return timestamp.getTime();
  }
  if (typeof timestamp === 'string' || typeof timestamp === 'number') {
    const d = new Date(timestamp);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }
  return 0;
};

export const isEngagementExpired = (engagement: Engagement): boolean => {
  if (engagement.status === 'EXPIRED' || engagement.status === 'CLOSED') {
    return true;
  }
  if (engagement.deadline) {
    const deadlineMs = getTimestampMs(engagement.deadline);
    if (deadlineMs > 0 && deadlineMs <= Date.now()) {
      return true;
    }
  }
  return false;
};

export const normalizeEngagementStatus = (engagement: Engagement): Engagement => {
  if (isEngagementExpired(engagement)) {
    return { ...engagement, status: 'EXPIRED' };
  }
  return engagement;
};

export class EngagementRepository {
  private readonly collectionName = 'engagements';
  private readonly responsesCollectionName = 'engagementResponses';

  async getEngagementById(engagementId: string): Promise<Engagement | null> {
    try {
      const docSnap = await getDoc(doc(db, this.collectionName, engagementId));
      if (!docSnap.exists()) return null;
      let engagement = { ...docSnap.data(), engagementId: docSnap.id } as Engagement;
      if (isEngagementExpired(engagement) && engagement.status !== 'EXPIRED') {
        engagement = { ...engagement, status: 'EXPIRED' };
        replicateUpdateDoc(doc(db, this.collectionName, engagementId), { status: 'EXPIRED' }).catch(() => {});
      }
      return engagement;
    } catch (error) {
      console.error('Error getting engagement:', error);
      throw error;
    }
  }

  async getEngagementsByClub(clubId: string): Promise<Engagement[]> {
    try {
      const q = query(
        collection(db, this.collectionName),
        where('clubId', '==', clubId)
      );
      const querySnapshot = await getDocs(q);
      const engagements = querySnapshot.docs.map(docSnap => {
        let eng = { ...docSnap.data(), engagementId: docSnap.id } as Engagement;
        if (isEngagementExpired(eng) && eng.status !== 'EXPIRED') {
          eng = { ...eng, status: 'EXPIRED' };
          replicateUpdateDoc(doc(db, this.collectionName, docSnap.id), { status: 'EXPIRED' }).catch(() => {});
        }
        return eng;
      });

      return engagements.sort((a, b) => {
        const aTime = getTimestampMs(a.createdAt);
        const bTime = getTimestampMs(b.createdAt);
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting engagements by club:', error);
      throw error;
    }
  }

  async createEngagement(engagementData: Omit<Engagement, 'engagementId'>): Promise<Engagement> {
    try {
      let status = engagementData.status || 'ACTIVE';
      if (engagementData.deadline) {
        const dlMs = getTimestampMs(engagementData.deadline);
        if (dlMs > 0 && dlMs <= Date.now()) {
          status = 'EXPIRED';
        }
      }
      const dataToSave = { ...engagementData, status };
      const docRef = await replicateAddDoc(collection(db, this.collectionName), {
        ...dataToSave,
        createdAt: dataToSave.createdAt || Timestamp.now(),
      });
      return { engagementId: docRef.id, ...dataToSave } as Engagement;
    } catch (error) {
      console.error('Error creating engagement:', error);
      throw error;
    }
  }

  async updateEngagement(engagementId: string, updates: Partial<Engagement>): Promise<void> {
    try {
      const docRef = doc(db, this.collectionName, engagementId);
      await replicateUpdateDoc(docRef, updates);
    } catch (error) {
      console.error('Error updating engagement:', error);
      throw error;
    }
  }

  async deleteEngagement(engagementId: string): Promise<void> {
    try {
      await replicateDeleteDoc(doc(db, this.collectionName, engagementId));
    } catch (error) {
      console.error('Error deleting engagement:', error);
      throw error;
    }
  }

  async getAllEngagements(limitCount: number = 50): Promise<Engagement[]> {
    try {
      const q = query(
        collection(db, this.collectionName),
        orderBy('createdAt', 'desc'),
        limit(limitCount)
      );
      const querySnapshot = await getDocs(q);
      return querySnapshot.docs.map(docSnap => {
        let eng = { ...docSnap.data(), engagementId: docSnap.id } as Engagement;
        if (isEngagementExpired(eng) && eng.status !== 'EXPIRED') {
          eng = { ...eng, status: 'EXPIRED' };
          replicateUpdateDoc(doc(db, this.collectionName, docSnap.id), { status: 'EXPIRED' }).catch(() => {});
        }
        return eng;
      });
    } catch (error) {
      console.error('Error getting all engagements:', error);
      throw error;
    }
  }

  async getEngagementResponses(engagementId: string): Promise<EngagementResponse[]> {
    try {
      const q = query(
        collection(db, this.responsesCollectionName),
        where('engagementId', '==', engagementId)
      );
      const querySnapshot = await getDocs(q);
      const responses = querySnapshot.docs.map(docSnap => ({
        ...docSnap.data(),
        responseId: docSnap.id,
      } as EngagementResponse));

      return responses.sort((a, b) => {
        const aTime = getTimestampMs(a.submittedAt);
        const bTime = getTimestampMs(b.submittedAt);
        return bTime - aTime;
      });
    } catch (error) {
      console.error('Error getting engagement responses:', error);
      throw error;
    }
  }

  async submitEngagementResponse(responseData: Omit<EngagementResponse, 'responseId'>): Promise<EngagementResponse> {
    try {
      const engagement = await this.getEngagementById(responseData.engagementId);
      if (engagement && isEngagementExpired(engagement)) {
        throw new Error('The deadline for this activity has passed. Responses are no longer accepted.');
      }
      const docRef = await replicateAddDoc(collection(db, this.responsesCollectionName), {
        ...responseData,
        submittedAt: responseData.submittedAt || Timestamp.now(),
      });
      return { responseId: docRef.id, ...responseData } as EngagementResponse;
    } catch (error) {
      console.error('Error submitting engagement response:', error);
      throw error;
    }
  }

  async hasStudentResponded(engagementId: string, studentId: string): Promise<boolean> {
    try {
      const q = query(
        collection(db, this.responsesCollectionName),
        where('engagementId', '==', engagementId),
        where('studentId', '==', studentId)
      );
      const querySnapshot = await getDocs(q);
      return !querySnapshot.empty;
    } catch (error) {
      console.error('Error checking if student responded:', error);
      throw error;
    }
  }

  async getEngagementsForClubs(clubIds: string[]): Promise<Engagement[]> {
    if (!clubIds || clubIds.length === 0) return [];
    try {
      const all = await this.getAllEngagements(100);
      return all.filter(e => clubIds.includes(e.clubId));
    } catch (error) {
      console.error('Error getting engagements for clubs:', error);
      throw error;
    }
  }
}

export const engagementRepository = new EngagementRepository();

