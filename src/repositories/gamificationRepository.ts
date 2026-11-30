import {
    collection,
    getDocs,
    query,
    where,
    Timestamp,
} from 'firebase/firestore';
import { db } from '../services/firebase';
import { Badge, UserBadge, BadgeType } from '../types';
import { replicateAddDoc } from '../services/databaseConnectionManager';

/**
 * Repository for managing Gamification entities in Firestore
 */
export class GamificationRepository {
    private readonly badgeCollection = 'badges';
    private readonly userBadgeCollection = 'userBadges';

    /**
     * Get all badge definitions
     * @returns Promise<Badge[]>
     */
    async getAllBadges(): Promise<Badge[]> {
        try {
            const querySnapshot = await getDocs(collection(db, this.badgeCollection));
            if (querySnapshot.empty) {
                // Auto-seed default badges
                const defaultBadges: Omit<Badge, 'badgeId'>[] = [
                    {
                        name: 'Attendance Champion',
                        description: 'Earned by attending 5 or more events.',
                        type: BadgeType.ATTENDANCE_MILESTONE,
                        requiredCount: 5,
                        iconUrl: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=80&auto=format&fit=crop&q=60'
                    },
                    {
                        name: 'Club Pioneer',
                        description: 'Earned for active participation in club activities.',
                        type: BadgeType.CLUB_PARTICIPATION,
                        requiredCount: 1,
                        iconUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=80&auto=format&fit=crop&q=60'
                    },
                    {
                        name: 'Event Leader',
                        description: 'Earned for organizing/hosting a successful event.',
                        type: BadgeType.EVENT_ORGANIZATION,
                        requiredCount: 1,
                        iconUrl: 'https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?w=80&auto=format&fit=crop&q=60'
                    },
                    {
                        name: 'Valued Voice',
                        description: 'Earned for providing valuable feedback on events.',
                        type: BadgeType.FEEDBACK_CONTRIBUTOR,
                        requiredCount: 3,
                        iconUrl: 'https://images.unsplash.com/photo-1557683316-973673baf926?w=80&auto=format&fit=crop&q=60'
                    }
                ];

                const seededBadges: Badge[] = [];
                for (const badge of defaultBadges) {
                    const docRef = await replicateAddDoc(collection(db, this.badgeCollection), badge);
                    seededBadges.push({
                        badgeId: docRef.id,
                        ...badge
                    });
                }
                return seededBadges;
            }

            return querySnapshot.docs.map(doc => ({
                ...doc.data(),
                badgeId: doc.id,
            } as Badge));
        } catch (error) {
            console.error('Error getting all badges:', error);
            throw new Error('Failed to get badges');
        }
    }

    /**
     * Award a badge to a user
     * @param userBadge - The user badge data (without userBadgeId)
     * @returns Promise<UserBadge>
     */
    async awardBadge(userBadge: Omit<UserBadge, 'userBadgeId'>): Promise<UserBadge> {
        try {
            const docRef = await replicateAddDoc(collection(db, this.userBadgeCollection), {
                ...userBadge,
                earnedAt: userBadge.earnedAt || Timestamp.now(),
            });

            return {
                userBadgeId: docRef.id,
                ...userBadge,
            } as UserBadge;
        } catch (error) {
            console.error('Error awarding badge:', error);
            throw new Error('Failed to award badge');
        }
    }

    /**
     * Get all badges earned by a user
     * @param userId - The ID of the user
     * @returns Promise<UserBadge[]>
     */
    async getUserBadges(userId: string): Promise<UserBadge[]> {
        try {
            const q = query(
                collection(db, this.userBadgeCollection),
                where('userId', '==', userId)
            );

            const querySnapshot = await getDocs(q);

            return querySnapshot.docs.map(doc => ({
                ...doc.data(),
                userBadgeId: doc.id,
            } as UserBadge));
        } catch (error) {
            console.error('Error getting user badges:', error);
            throw new Error(`Failed to get badges for user ${userId}`);
        }
    }

}

export const gamificationRepository = new GamificationRepository();
