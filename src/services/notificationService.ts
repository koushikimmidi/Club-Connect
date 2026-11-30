import { Timestamp } from 'firebase/firestore';
import { notificationRepository } from '../repositories/notificationRepository';
import { Notification, NotificationType } from '../types';

/**
 * Service for delivering and managing notifications
 * Validates: Requirements 10.1, 10.4, 29.1, 29.2, 29.3, 29.4
 */
export class NotificationService {
    /**
     * Create and deliver a notification to a user
     * @param payload - Notification details
     */
    async createNotification(payload: {
        userId: string;
        type: NotificationType;
        title: string;
        message: string;
        data?: Record<string, string>;
    }): Promise<Notification> {
        const notificationData: Omit<Notification, 'notificationId'> = {
            userId: payload.userId,
            type: payload.type,
            title: payload.title,
            message: payload.message,
            data: payload.data || {},
            isRead: false,
            createdAt: Timestamp.now(),
            retryCount: 0,
        };

        // Persist to Firestore. The recipient's NotificationCenter listens to its own
        // notifications query, so no separate real-time channel is needed.
        // (Previously this also wrote to the Realtime Database and re-created the
        // Firestore document, which duplicated every notification.)
        return notificationRepository.createNotification(notificationData);
    }

    /**
     * Mark a notification as read
     */
    async markAsRead(_userId: string, notificationId: string): Promise<void> {
        await notificationRepository.markAsRead(notificationId);
    }

    /**
     * Mark all for a user as read
     */
    async markAllAsRead(userId: string): Promise<void> {
        await notificationRepository.markAllAsRead(userId);
    }

    /**
     * Get notification count for grouping (Requirement 29.4)
     * If unread count > 50, UI should group them
     */
    async getUnreadCount(userId: string): Promise<number> {
        const { notifications } = await notificationRepository.getNotificationsByUser(userId, 100);
        return notifications.filter(n => !n.isRead).length;
    }
}

export const notificationService = new NotificationService();
