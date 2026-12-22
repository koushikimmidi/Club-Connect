import {
  Timestamp, addDoc, collection, doc, getDocs, query, updateDoc, where,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { Club, NotificationType, User } from '../types';
import { eventRepository } from '../repositories/eventRepository';
import { engagementRepository } from '../repositories/engagementRepository';
import { notificationService } from './notificationService';
import { eventNotificationService } from './eventNotificationService';
import { venueBookingService } from './venueBookingService';
import { catalogService } from './catalogService';
import { ROLE_LABELS, clubRoleOf } from '../utils/clubPermissions';
import { audit } from '../repositories/auditRepository';
import { createAnnouncement } from './adminConsoleService';
import { CAMPUS_CLUB_ID } from '../utils/calendarImportHelpers';

/**
 * President approval for actions by other officers (Vice President, Secretary, Treasurer):
 * new events, engagements and venue requests are saved as clubApprovals/{id} instead of being published.
 * The club President approves (which publishes it exactly like a President would) or rejects with a note.
 */
export type ApprovalType = 'EVENT' | 'ENGAGEMENT' | 'VENUE';

export interface ClubApproval {
  approvalId: string;
  clubId: string;
  clubName: string;
  type: ApprovalType;
  title: string;
  /** Human-readable lines shown to the President ("When: …", "Venue: …"). */
  details: string[];
  /** What will be created on approval. */
  payload: Record<string, any>;
  requestedBy: string;
  requestedByName: string;
  requestedByRole: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: Timestamp;
  decidedBy?: string;
  decidedAt?: Timestamp;
  note?: string;
  resultId?: string;
}

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');
const COL = 'clubApprovals';
const TYPE_LABEL: Record<ApprovalType, string> = { EVENT: 'event', ENGAGEMENT: 'engagement', VENUE: 'venue booking' };

export function presidentOf(club: Club): string | null {
  if (club.managerId) return club.managerId;
  const entry = Object.entries(club.memberRoles || {}).find(([, r]) => r === 'PRESIDENT');
  return entry ? entry[0] : null;
}

// ─────────────── publishing (used directly by Presidents and on approval) ───────────────

/** One campus announcement (a single write shown on every student's dashboard), not thousands of notifications. */
async function announceCampusEvent(name: string, start: Date, venue: string, actorId: string): Promise<void> {
  const when = start.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  await createAnnouncement({
    title: `New event: ${name}`.slice(0, 100),
    body: `${when}${venue ? `, ${venue}` : ''}. Open to all students. Register from the Events page.`,
    audience: { type: 'role', value: 'STUDENT' },
    push: true,
    sendAt: Timestamp.now(),
    createdBy: actorId,
  }, true);
}

/**
 * Create an event; if it has a venue, the venue request goes to the admin. Returns the event ID and a status message.
 * Campus events (Student Affairs) are created by an admin, so their venue is confirmed straight away.
 */
export async function publishEvent(eventData: Record<string, any>, actorId: string, opts: { notifyMembers?: boolean; venueName?: string } = {}): Promise<{ eventId: string; message: string; venueOk: boolean }> {
  const venueId: string = eventData.venueId && eventData.venueId !== 'default-venue' ? eventData.venueId : '';
  const campus = eventData.clubId === CAMPUS_CLUB_ID;
  const data: Record<string, any> = {
    ...eventData,
    location: venueId ? '' : eventData.location || '',
    venueStatus: venueId ? 'PENDING' : 'NONE',
    ...(venueId ? { requestedVenueName: opts.venueName || eventData.requestedVenueName || '' } : {}),
    createdAt: Timestamp.now(),
  };
  const created = await eventRepository.createEvent(data as any);
  // Rebuild the shared list now so every student and manager sees the new event straight away.
  // (A campus event with a venue is refreshed below instead, once the venue is confirmed.)
  if (!campus || !venueId) catalogService.refreshShared().catch(() => undefined);
  const announce = async (venue: string) => {
    if (!campus || !opts.notifyMembers) return '';
    try {
      await announceCampusEvent(data.name, (data.startTime as Timestamp).toDate(), venue, actorId);
      return ' Students were told in a campus announcement.';
    } catch (e) {
      console.error('Campus announcement failed:', e);
      return ' The announcement could not be sent; you can post it from Messages.';
    }
  };
  if (campus && !venueId) return { eventId: created.eventId, message: `Event published for all students.${await announce(data.location)}`, venueOk: true };
  if (opts.notifyMembers && !campus) eventNotificationService.notifyEventCreated(created).catch((e) => console.error('Event notifications failed:', e));
  if (!venueId) return { eventId: created.eventId, message: 'Event published.', venueOk: true };
  try {
    await venueBookingService.requestBooking({
      venueId, eventId: created.eventId, clubId: data.clubId, title: data.name,
      start: (data.startTime as Timestamp).toDate(), end: (data.endTime as Timestamp).toDate(),
      requestedBy: actorId, expectedAttendees: Number(data.capacity) || 0, kind: 'EVENT', confirmed: campus,
    });
    if (campus) {
      catalogService.refreshShared().catch(() => undefined);
      return { eventId: created.eventId, message: `Event published for all students and the venue is booked.${await announce(opts.venueName || '')}`, venueOk: true };
    }
    return { eventId: created.eventId, message: 'Event published. The venue request was sent to an admin for approval.', venueOk: true };
  } catch (e: any) {
    await eventRepository.updateEvent(created.eventId, { venueStatus: 'NONE', location: '' } as any).catch(() => undefined);
    if (campus) {
      catalogService.refreshShared().catch(() => undefined);
      await announce('');
    }
    return { eventId: created.eventId, message: `Event published, but the venue request failed: ${e?.message || e}. Request another venue or time.`, venueOk: false };
  }
}

/** Create an engagement and optionally notify the club's members. */
export async function publishEngagement(engagementData: Record<string, any>, club: Club | undefined, notifyMembers: boolean): Promise<string> {
  const created: any = await engagementRepository.createEngagement({ ...engagementData, createdAt: Timestamp.now() } as any);
  if (notifyMembers && club) {
    await Promise.all((club.memberIds || []).map((userId) => notificationService.createNotification({
      userId,
      type: NotificationType.ANNOUNCEMENT,
      title: `New Club Activity in ${club.name}`,
      message: `A new ${String(engagementData.type || 'activity').toLowerCase()} was launched: "${String(engagementData.title || '').trim()}"`,
      data: { clubId: club.clubId },
    }).catch(() => undefined)));
  }
  return created?.engagementId || created?.id || '';
}

// ─────────────── approval requests ───────────────

export async function requestApproval(params: {
  club: Club; requester: User; type: ApprovalType; title: string; details: string[]; payload: Record<string, any>;
}): Promise<ClubApproval> {
  const { club, requester, type, title, details, payload } = params;
  const presidentId = presidentOf(club);
  if (!presidentId) throw new Error('This club has no President to approve requests. Ask an admin.');
  const role = clubRoleOf(club, requester.userId) || 'MEMBER';
  const requesterName = `${requester.profile?.firstName || ''} ${requester.profile?.lastName || ''}`.trim() || requester.email;
  const data = {
    clubId: club.clubId,
    clubName: club.name,
    type,
    title: title.slice(0, 160),
    details: details.slice(0, 20).map((d) => String(d).slice(0, 300)),
    payload,
    requestedBy: requester.userId,
    requestedByName: requesterName,
    requestedByRole: role,
    status: 'PENDING' as const,
    createdAt: Timestamp.now(),
  };
  const ref = await addDoc(collection(db, COL), data);
  await notificationService.createNotification({
    userId: presidentId,
    type: NotificationType.ANNOUNCEMENT,
    title: `Approval needed: ${TYPE_LABEL[type]}`,
    message: `${requesterName} (${ROLE_LABELS[role] || role}) wants to create the ${TYPE_LABEL[type]} "${data.title}". Review it in Approvals.`,
    data: { link: '/officer/approvals', approvalId: ref.id, clubId: club.clubId },
  }).catch(() => undefined);
  emailPresident(ref.id);
  audit('APPROVAL_REQUESTED', 'CLUB', club.clubId, `${requesterName} requested a ${TYPE_LABEL[type]}: ${data.title}`);
  return { approvalId: ref.id, ...data };
}

async function emailPresident(approvalId: string): Promise<void> {
  if (!WORKER_URL || !auth.currentUser) return;
  try {
    const token = await auth.currentUser.getIdToken();
    await fetch(`${WORKER_URL}/approvals/email`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ approvalId }),
    });
  } catch { /* in-app notification already sent */ }
}

export async function listApprovals(clubId: string): Promise<ClubApproval[]> {
  const snap = await getDocs(query(collection(db, COL), where('clubId', '==', clubId)));
  return snap.docs
    .map((d) => ({ ...d.data(), approvalId: d.id } as ClubApproval))
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function listMyRequests(clubId: string, userId: string): Promise<ClubApproval[]> {
  const snap = await getDocs(query(collection(db, COL), where('clubId', '==', clubId), where('requestedBy', '==', userId)));
  return snap.docs
    .map((d) => ({ ...d.data(), approvalId: d.id } as ClubApproval))
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

/** President: approve (publishes it) or reject. Returns a message for the President. */
export async function decideApproval(approval: ClubApproval, club: Club, president: User, approve: boolean, note = ''): Promise<string> {
  if (approval.status !== 'PENDING') throw new Error('This request was already handled.');
  let message = 'Request rejected.';
  let resultId = '';
  if (approve) {
    const p = approval.payload || {};
    if (approval.type === 'EVENT') {
      const r = await publishEvent(p.event || {}, president.userId, { notifyMembers: !!p.notifyMembers, venueName: p.venueName });
      resultId = r.eventId;
      message = r.message;
    } else if (approval.type === 'ENGAGEMENT') {
      resultId = await publishEngagement(p.engagement || {}, club, !!p.notifyMembers);
      message = 'Engagement published.';
    } else {
      const b = await venueBookingService.requestBooking({
        venueId: p.venueId, clubId: club.clubId, title: p.title, start: (p.start as Timestamp).toDate(), end: (p.end as Timestamp).toDate(),
        requestedBy: president.userId, expectedAttendees: Number(p.expectedAttendees) || 0, kind: 'CLUB',
      });
      resultId = b.bookingId;
      message = 'Approved. The venue request was sent to the admin.';
    }
  }
  await updateDoc(doc(db, COL, approval.approvalId), {
    status: approve ? 'APPROVED' : 'REJECTED',
    decidedBy: president.userId,
    decidedAt: Timestamp.now(),
    note: note.slice(0, 300),
    resultId,
  });
  notificationService.createNotification({
    userId: approval.requestedBy,
    type: NotificationType.ANNOUNCEMENT,
    title: approve ? `Approved: ${approval.title}` : `Not approved: ${approval.title}`,
    message: approve
      ? `The President approved your ${TYPE_LABEL[approval.type]}. ${message}${note ? ` Note: ${note}` : ''}`
      : `The President didn't approve your ${TYPE_LABEL[approval.type]}${note ? `: ${note}` : '.'}`,
    data: { link: '/officer/create-content', clubId: club.clubId },
  }).catch(() => undefined);
  audit(approve ? 'APPROVAL_APPROVED' : 'APPROVAL_REJECTED', 'CLUB', club.clubId, `${TYPE_LABEL[approval.type]} "${approval.title}" by ${approval.requestedByName}`);
  return message;
}
