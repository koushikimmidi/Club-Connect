import {
    collection,
    doc,
    getDocs,
    addDoc,
    updateDoc,
    query,
    where,
    orderBy,
    Timestamp,
    arrayUnion,
    limit,
    deleteDoc,
} from 'firebase/firestore';
import { dbConnectionManager } from '../services/databaseConnectionManager';
import { ForumThread, ForumReply, NotificationType } from '../types';
import { clubRepository } from '../repositories/clubRepository';
import { notificationService } from './notificationService';

/**
 * Service for managing club forums
 * Validates: Requirements 11.1, 11.2, 11.3, 11.4
 */
export class ForumService {
    private readonly threadCollection = 'forumThreads';
    private readonly replyCollection = 'forumReplies';

    /**
     * Create a new forum thread
     */
    async createThread(clubId: string, authorId: string, title: string, content: string): Promise<ForumThread> {
        const result = await dbConnectionManager.executeWithRetry(async (connection) => {
            const threadData: Omit<ForumThread, 'threadId'> = {
                clubId,
                authorId,
                title,
                content,
                isPinned: false,
                replyIds: [],
                createdAt: Timestamp.now(),
                lastActivityAt: Timestamp.now(),
            };

            const docRef = await addDoc(collection(connection, this.threadCollection), threadData);
            return { threadId: docRef.id, ...threadData } as ForumThread;
        });

        // Trigger notifications for club members
        try {
            const club = await clubRepository.getClubById(clubId);
            if (club) {
                // Notify officers only. Notifying every member costs one write per member
                // (500 writes for a big club) and would eat the free 20k writes/day quota.
                // Members see new topics in the club's Discussion tab.
                const officerIds = Array.from(new Set([...(club.officerIds || []), ...(club.managerId ? [club.managerId] : [])]));
                const notificationPromises = officerIds
                    .filter(userId => userId !== authorId)
                    .map(userId =>
                        notificationService.createNotification({
                            userId,
                            type: NotificationType.ANNOUNCEMENT,
                            title: `New Discussion in ${club.name}`,
                            message: `A new discussion topic was posted: "${title.trim()}"`,
                            data: { clubId, threadId: result.threadId }
                        })
                    );
                await Promise.all(notificationPromises);
            }
        } catch (notificationError) {
            console.error('Failed to send forum thread notifications:', notificationError);
        }

        return result;
    }

    /**
     * Post a reply to a thread
     */
    async postReply(threadId: string, authorId: string, content: string): Promise<ForumReply> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const replyData: Omit<ForumReply, 'replyId'> = {
                threadId,
                authorId,
                content,
                createdAt: Timestamp.now(),
            };

            const replyRef = await addDoc(collection(connection, this.replyCollection), replyData);
            const replyId = replyRef.id;

            // Update thread's reply list and last activity
            const threadRef = doc(connection, this.threadCollection, threadId);
            await updateDoc(threadRef, {
                replyIds: arrayUnion(replyId),
                lastActivityAt: Timestamp.now(),
            });

            return { replyId, ...replyData } as ForumReply;
        });
    }

    /**
     * Get all threads for a club, sorted by pin status and activity
     */
    async getClubThreads(clubId: string, maxThreads: number = 50): Promise<ForumThread[]> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q = query(
                collection(connection, this.threadCollection),
                where('clubId', '==', clubId),
                orderBy('isPinned', 'desc'),
                orderBy('lastActivityAt', 'desc'),
                limit(maxThreads)
            );

            const querySnapshot = await getDocs(q);
            return querySnapshot.docs.map(doc => ({
                ...doc.data(),
                threadId: doc.id,
            } as ForumThread));
        });
    }

    /**
     * Get replies for a thread
     */
    async getThreadReplies(threadId: string): Promise<ForumReply[]> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q = query(
                collection(connection, this.replyCollection),
                where('threadId', '==', threadId),
                orderBy('createdAt', 'asc')
            );

            const querySnapshot = await getDocs(q);
            return querySnapshot.docs.map(doc => ({
                ...doc.data(),
                replyId: doc.id,
            } as ForumReply));
        });
    }

    /**
     * Pin or unpin a thread
     */
    async setThreadPinned(threadId: string, isPinned: boolean): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const threadRef = doc(connection, this.threadCollection, threadId);
            await updateDoc(threadRef, { isPinned });
        });
    }

    /**
     * Delete a thread (author or officer; enforced by security rules)
     */
    async deleteThread(threadId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            await deleteDoc(doc(connection, this.threadCollection, threadId));
        });
    }

    /**
     * Delete a reply (author or officer; enforced by security rules)
     */
    async deleteReply(replyId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            await deleteDoc(doc(connection, this.replyCollection, replyId));
        });
    }
}

export const forumService = new ForumService();
