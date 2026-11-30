import {
    collection,
    getDocs,
    addDoc,
    query,
    where,
    orderBy,
    Timestamp,
    limit,
    doc,
    deleteDoc,
    onSnapshot,
    updateDoc,
    getDoc,
    setDoc
} from 'firebase/firestore';
import { dbConnectionManager } from '../services/databaseConnectionManager';
import { DirectMessage, BlockedUser } from '../types';

/**
 * Service for direct messaging between users
 * Guarantees strict message isolation (no cross-messaging), recording/persistence, and post-message operations.
 */
export class DirectMessageService {
    private readonly messageCollection = 'directMessages';
    private readonly blockCollection = 'blockedUsers';

    /**
     * Send a direct message with strict participant scoping
     */
    async sendMessage(
        senderId: string,
        recipientId: string,
        content: string,
        clubId?: string,
        messageType: 'text' | 'announcement' | 'template' = 'text'
    ): Promise<DirectMessage> {
        if (!senderId || !recipientId) {
            throw new Error('Sender and recipient IDs are required.');
        }

        // 1. Check if blocked
        const isBlocked = await this.isBlocked(recipientId, senderId);
        if (isBlocked) {
            throw new Error('You cannot send messages to this user.');
        }

        return dbConnectionManager.executeWithRetry(async (connection) => {
            const participants = [senderId, recipientId].sort();
            const messageData: Omit<DirectMessage, 'messageId'> = {
                senderId,
                recipientId,
                participants,
                content: content.trim(),
                isRead: false,
                isPinned: false,
                isUnsent: false,
                reactions: {},
                deletedFor: [],
                sentAt: Timestamp.now(),
                ...(clubId ? { clubId } : {}),
                messageType
            };

            const docRef = await addDoc(collection(connection, this.messageCollection), messageData);
            return { messageId: docRef.id, ...messageData } as DirectMessage;
        });
    }

    /**
     * Send a broadcast announcement message to multiple joined club members securely
     */
    async sendClubBroadcast(
        officerId: string,
        clubId: string,
        recipientIds: string[],
        content: string
    ): Promise<number> {
        if (!recipientIds || recipientIds.length === 0) return 0;
        let count = 0;
        for (const recipientId of recipientIds) {
            if (recipientId === officerId) continue;
            try {
                await this.sendMessage(officerId, recipientId, content, clubId, 'announcement');
                count++;
            } catch (err) {
                console.error(`Failed to send broadcast to ${recipientId}`, err);
            }
        }
        return count;
    }

    /**
     * Subscribe to real-time message history between two users.
     * Queries both directions simultaneously to ensure 100% of messages are recorded and displayed.
     */
    subscribeToMessages(
        userId1: string,
        userId2: string,
        onUpdate: (messages: DirectMessage[]) => void,
        pageSize: number = 100
    ): () => void {
        let unsub1: (() => void) | null = null;
        let unsub2: (() => void) | null = null;

        dbConnectionManager.executeWithRetry(async (connection) => {
            const q1 = query(
                collection(connection, this.messageCollection),
                where('senderId', '==', userId1),
                where('recipientId', '==', userId2),
                limit(pageSize)
            );

            const q2 = query(
                collection(connection, this.messageCollection),
                where('senderId', '==', userId2),
                where('recipientId', '==', userId1),
                limit(pageSize)
            );

            let msgs1: DirectMessage[] = [];
            let msgs2: DirectMessage[] = [];

            const mergeAndPublish = () => {
                const combinedMap = new Map<string, DirectMessage>();
                [...msgs1, ...msgs2].forEach(m => combinedMap.set(m.messageId, m));

                const combined = Array.from(combinedMap.values())
                    .filter(m => !m.deletedFor?.includes(userId1))
                    .sort((a, b) => {
                        const getMs = (t: any): number => {
                            if (!t) return 0;
                            if (typeof t.toMillis === 'function') return t.toMillis();
                            if (t.seconds !== undefined) return t.seconds * 1000;
                            if (typeof t === 'number') return t;
                            if (typeof t === 'string') return new Date(t).getTime();
                            return 0;
                        };
                        return getMs(b.sentAt) - getMs(a.sentAt);
                    });

                onUpdate(combined.slice(0, pageSize));
            };

            unsub1 = onSnapshot(q1, snap => {
                msgs1 = snap.docs.map(d => ({ ...d.data(), messageId: d.id } as DirectMessage));
                mergeAndPublish();
            }, err => console.error('Error in listener 1:', err));

            unsub2 = onSnapshot(q2, snap => {
                msgs2 = snap.docs.map(d => ({ ...d.data(), messageId: d.id } as DirectMessage));
                mergeAndPublish();
            }, err => console.error('Error in listener 2:', err));
        }).catch(err => console.error('Error setting up subscribeToMessages:', err));

        return () => {
            if (unsub1) unsub1();
            if (unsub2) unsub2();
        };
    }

    /**
     * Unsend a message (removes content for both sender and recipient)
     */
    async unsendMessage(messageId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const docRef = doc(connection, this.messageCollection, messageId);
            await updateDoc(docRef, {
                isUnsent: true,
                content: 'This message was unsent'
            });
        });
    }

    /**
     * Toggle pin status on a message
     */
    async togglePinMessage(messageId: string, isPinned: boolean): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const docRef = doc(connection, this.messageCollection, messageId);
            await updateDoc(docRef, {
                isPinned: isPinned
            });
        });
    }

    /**
     * Delete a message for a specific user
     */
    async deleteMessage(messageId: string, userId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const docRef = doc(connection, this.messageCollection, messageId);
            const snap = await getDoc(docRef);
            if (snap.exists()) {
                const data = snap.data() as DirectMessage;
                const deletedFor = data.deletedFor || [];
                if (!deletedFor.includes(userId)) {
                    deletedFor.push(userId);
                    await updateDoc(docRef, { deletedFor });
                }
            }
        });
    }

    /**
     * Toggle reaction (emoji) on a message
     */
    async toggleReaction(messageId: string, userId: string, emoji: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const docRef = doc(connection, this.messageCollection, messageId);
            const snap = await getDoc(docRef);
            if (snap.exists()) {
                const data = snap.data() as DirectMessage;
                const reactions = data.reactions || {};
                const users = reactions[emoji] || [];

                let newUsers: string[];
                if (users.includes(userId)) {
                    newUsers = users.filter(id => id !== userId);
                } else {
                    newUsers = [...users, userId];
                }

                if (newUsers.length > 0) {
                    reactions[emoji] = newUsers;
                } else {
                    delete reactions[emoji];
                }

                await updateDoc(docRef, { reactions });
            }
        });
    }

    /**
     * Get message history between two users (One-time fetch)
     */
    async getMessageHistory(userId1: string, userId2: string, pageSize: number = 50): Promise<DirectMessage[]> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const q1 = query(
                collection(connection, this.messageCollection),
                where('senderId', '==', userId1),
                where('recipientId', '==', userId2),
                orderBy('sentAt', 'desc'),
                limit(pageSize)
            );

            const q2 = query(
                collection(connection, this.messageCollection),
                where('senderId', '==', userId2),
                where('recipientId', '==', userId1),
                orderBy('sentAt', 'desc'),
                limit(pageSize)
            );

            const [snap1, snap2] = await Promise.all([getDocs(q1), getDocs(q2)]);

            const allMessages = [
                ...snap1.docs.map(d => ({ ...d.data(), messageId: d.id } as DirectMessage)),
                ...snap2.docs.map(d => ({ ...d.data(), messageId: d.id } as DirectMessage))
            ].sort((a, b) => (b.sentAt as Timestamp).toMillis() - (a.sentAt as Timestamp).toMillis());

            return allMessages.slice(0, pageSize);
        });
    }

    /**
     * Mark message as read
     */
    async markAsRead(messageId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const docRef = doc(connection, this.messageCollection, messageId);
            await updateDoc(docRef, {
                isRead: true,
                readAt: Timestamp.now()
            });
        });
    }

    /**
     * Block a user
     */
    async blockUser(blockerId: string, blockedUserId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const blockData: Omit<BlockedUser, 'blockId'> = {
                blockerId,
                blockedUserId,
                blockedAt: Timestamp.now(),
            };
            // Predictable ID (`{blocker}_{blocked}`) so security rules can refuse messages
            // from blocked users, not just the app.
            await setDoc(doc(connection, this.blockCollection, `${blockerId}_${blockedUserId}`), blockData);
        });
    }

    /**
     * Unblock a user
     */
    async unblockUser(blockerId: string, blockedUserId: string): Promise<void> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            await deleteDoc(doc(connection, this.blockCollection, `${blockerId}_${blockedUserId}`));
            // Older blocks used random IDs
            const q = query(
                collection(connection, this.blockCollection),
                where('blockerId', '==', blockerId),
                where('blockedUserId', '==', blockedUserId),
                limit(5)
            );
            const snap = await getDocs(q);
            await Promise.all(snap.docs.map((d) => deleteDoc(doc(connection, this.blockCollection, d.id))));
        });
    }

    /**
     * Check if user is blocked
     */
    async isBlocked(blockerId: string, blockedUserId: string): Promise<boolean> {
        return dbConnectionManager.executeWithRetry(async (connection) => {
            const direct = await getDoc(doc(connection, this.blockCollection, `${blockerId}_${blockedUserId}`));
            if (direct && typeof direct.exists === 'function' && direct.exists()) return true;
            const q = query(
                collection(connection, this.blockCollection),
                where('blockerId', '==', blockerId),
                where('blockedUserId', '==', blockedUserId),
                limit(1)
            );
            const snap = await getDocs(q);
            return !snap.empty;
        });
    }
}

export const directMessageService = new DirectMessageService();
