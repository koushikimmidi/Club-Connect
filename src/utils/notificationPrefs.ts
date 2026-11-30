/**
 * Which Settings switch controls a notification. Notifications are filtered with this when shown (list and bell),
 * and the Worker uses the same rules (worker/src/jobs.ts) for phone pushes and emails.
 */
export type NotificationCategory = 'eventReminders' | 'certificateIssued' | 'badgeEarned' | 'clubAnnouncements' | 'adminVenueRequests'
    | 'managerApprovals' | 'managerVenue' | 'managerMembers' | null;

interface NotificationLike {
    type?: string;
    title?: string;
    data?: Record<string, any> | null;
}

export function notificationCategory(n: NotificationLike): NotificationCategory {
    const type = String(n.type || '');
    const link = String(n.data?.link || '');
    const title = String(n.title || '').toLowerCase();
    if (type === 'EVENT_REMINDER_24H' || type === 'EVENT_REMINDER_1H') return 'eventReminders';
    if (type === 'BADGE_EARNED') return 'badgeEarned';
    if (link === '/admin/venues') return 'adminVenueRequests';
    // Club managers
    if (link.startsWith('/officer/approvals') || title.startsWith('approval needed') || title.startsWith('approved: ') || title.startsWith('not approved: ')) return 'managerApprovals';
    if (n.data?.bookingId) return 'managerVenue';
    if (title === 'new member joined') return 'managerMembers';
    if (link === '/certificates' || title.includes('certificate')) return 'certificateIssued';
    if (type === 'EVENT_CREATED' || (type === 'ANNOUNCEMENT' && (n.data?.clubId || title.includes('announcement')))) return 'clubAnnouncements';
    return null; // always shown: account, seat, venue, moderation messages
}

/** True when the user's preferences allow this notification (missing settings count as "on"). */
export function isNotificationEnabled(prefs: Record<string, any> | undefined | null, n: NotificationLike): boolean {
    const cat = notificationCategory(n);
    if (!cat) return true;
    return prefs?.[cat] !== false;
}
