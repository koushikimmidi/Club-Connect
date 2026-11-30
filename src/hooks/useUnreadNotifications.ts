import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, where } from 'firebase/firestore';
import { db } from '../services/firebase';
import { isNotificationEnabled } from '../utils/notificationPrefs';

/**
 * Live count of the user's unread notifications (capped at 99 to bound reads).
 * Equality-only filters, so no composite index is needed. The listener only re-reads changed docs.
 */
export function useUnreadNotifications(userId?: string, prefs?: Record<string, any>): number {
    const [count, setCount] = useState(0);
    useEffect(() => {
        if (!userId) { setCount(0); return; }
        const q = query(collection(db, 'notifications'), where('userId', '==', userId), where('isRead', '==', false), limit(99));
        return onSnapshot(
            q,
            (snap) => setCount(snap.docs.filter((d) => isNotificationEnabled(prefs, d.data() as any)).length),
            () => setCount(0),
        );
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userId, JSON.stringify(prefs || {})]);
    return count;
}
