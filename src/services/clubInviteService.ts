import {
  Timestamp, arrayUnion, collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { Club, ClubInvite, ClubRole, NotificationType, User, UserRole } from '../types';
import { userRepository } from '../repositories/userRepository';
import { notificationService } from './notificationService';
import { audit } from '../repositories/auditRepository';
import { OFFICER_ROLES, ROLE_LABELS, invitableRoles } from '../utils/clubPermissions';
import { catalogService } from './catalogService';

/**
 * Role invitations: a club leader invites an existing student (by email + college ID) to be
 * Vice President / Secretary / Treasurer / Member.
 *
 *   clubInvites/{clubId}_{studentId}   (one per student per club, so duplicates are impossible)
 *
 * The student gets an in-app notification and (when email is set up in the Worker) an email with
 * Accept / Decline links to /invites/{id}. Accepting writes the role in one batch; Firestore rules
 * allow that only for the invited student, the exact role offered, while the invite is PENDING.
 */
const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');
const COL = 'clubInvites';
export const inviteIdFor = (clubId: string, studentId: string) => `${clubId}_${studentId}`;

export class InviteError extends Error {
  constructor(message: string) { super(message); this.name = 'InviteError'; }
}

const fromDoc = (id: string, data: any): ClubInvite => ({ inviteId: id, ...data } as ClubInvite);

/** Find and check the student, then create (or re-issue) the invitation. */
export async function createInvite(params: {
  club: Club; inviter: User; isAdmin: boolean; role: ClubRole; email: string; collegeId: string;
}): Promise<ClubInvite> {
  const { club, inviter, isAdmin, role } = params;
  const email = params.email.trim().toLowerCase();
  const collegeId = params.collegeId.trim();
  if (!invitableRoles(club, inviter.userId, isAdmin).includes(role)) {
    throw new InviteError(`You can't invite people as ${ROLE_LABELS[role] || role}.`);
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new InviteError('Enter a valid email address.');
  if (!collegeId) throw new InviteError('Enter the student ID.');

  const student = await userRepository.getUserByEmail(email);
  if (!student) throw new InviteError('No ClubConnect account uses this email. The student needs to sign up first.');
  if ((student.profile?.collegeId || '').trim().toLowerCase() !== collegeId.toLowerCase()) {
    throw new InviteError("The student ID doesn't match the account with this email.");
  }
  if (student.userId === inviter.userId) throw new InviteError("You can't invite yourself.");
  const isOfficerRole = OFFICER_ROLES.includes(role);
  if (isOfficerRole) {
    if ((club.officerIds || []).includes(student.userId)) throw new InviteError(`${student.profile?.firstName || 'This student'} is already an officer of ${club.name}.`);
    if (student.role !== UserRole.STUDENT) throw new InviteError('This person already manages a club or is an admin, so they can only be invited as a Member.');
  } else if ((club.memberIds || []).includes(student.userId)) {
    throw new InviteError(`${student.profile?.firstName || 'This student'} is already a member of ${club.name}.`);
  }

  const id = inviteIdFor(club.clubId, student.userId);
  const ref = doc(db, COL, id);
  const existing = await getDoc(ref).catch(() => null);
  if (existing?.exists() && existing.data()?.status === 'PENDING') {
    throw new InviteError(`There's already a pending invitation for ${student.profile?.firstName || 'this student'} (${ROLE_LABELS[existing.data()?.role] || existing.data()?.role}). Cancel it first to change the role.`);
  }

  const inviterName = `${inviter.profile?.firstName || ''} ${inviter.profile?.lastName || ''}`.trim() || inviter.email;
  const data = {
    clubId: club.clubId,
    clubName: club.name,
    studentId: student.userId,
    studentEmail: email,
    studentName: `${student.profile?.firstName || ''} ${student.profile?.lastName || ''}`.trim() || email,
    collegeId: student.profile?.collegeId || collegeId,
    role,
    status: 'PENDING' as const,
    invitedBy: inviter.userId,
    invitedByName: inviterName,
    createdAt: Timestamp.now(),
    respondedAt: null,
    emailSentAt: null,
  };
  await setDoc(ref, data); // create, or re-issue a declined/cancelled one (rules decide)

  await notificationService.createNotification({
    userId: student.userId,
    type: NotificationType.ANNOUNCEMENT,
    title: `Invitation: ${ROLE_LABELS[role]} of ${club.name}`,
    message: `${inviterName} invited you to be ${ROLE_LABELS[role]} of ${club.name}. Open to accept or decline.`,
    data: { link: `/invites/${id}`, inviteId: id, clubId: club.clubId },
  }).catch((e) => console.error('Invite notification failed:', e));
  audit('ROLE_INVITE_SENT', 'CLUB', club.clubId, `Invited ${email} as ${ROLE_LABELS[role]}`);
  return fromDoc(id, data);
}

/** Ask the Worker to email the invitation (Accept / Decline links). Returns false if email isn't set up. */
export async function emailInvite(inviteId: string): Promise<{ sent: boolean; reason?: string }> {
  if (!WORKER_URL || !auth.currentUser) return { sent: false, reason: 'Email service is not configured.' };
  try {
    const token = await auth.currentUser.getIdToken();
    const res = await fetch(`${WORKER_URL}/invites/email`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ inviteId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { sent: false, reason: data?.error || `Email failed (${res.status})` };
    return { sent: !!data.sent, reason: data.reason };
  } catch (e: any) {
    return { sent: false, reason: e?.message || 'Email failed' };
  }
}

export async function listClubInvites(clubId: string): Promise<ClubInvite[]> {
  const snap = await getDocs(query(collection(db, COL), where('clubId', '==', clubId)));
  return snap.docs.map((d) => fromDoc(d.id, d.data())).sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function listMyInvites(studentId: string): Promise<ClubInvite[]> {
  const snap = await getDocs(query(collection(db, COL), where('studentId', '==', studentId)));
  return snap.docs.map((d) => fromDoc(d.id, d.data()));
}

export async function getInvite(inviteId: string): Promise<ClubInvite | null> {
  const snap = await getDoc(doc(db, COL, inviteId));
  return snap.exists() ? fromDoc(snap.id, snap.data()) : null;
}

export async function cancelInvite(inviteId: string): Promise<void> {
  await updateDoc(doc(db, COL, inviteId), { status: 'CANCELLED', respondedAt: Timestamp.now() });
}

/**
 * Student: accept or decline. Accepting adds the role to the club and, for officer roles, switches the
 * account to the Club Manager Portal — all in one batch, so it either fully happens or not at all.
 */
export async function respondToInvite(invite: ClubInvite, me: User, accept: boolean): Promise<void> {
  if (invite.studentId !== me.userId) throw new InviteError('This invitation is for another account.');
  if (invite.status !== 'PENDING') throw new InviteError(`This invitation was already ${invite.status.toLowerCase()}.`);
  const inviteRef = doc(db, COL, invite.inviteId);
  const now = Timestamp.now();

  if (!accept) {
    await updateDoc(inviteRef, { status: 'DECLINED', respondedAt: now });
  } else {
    const clubRef = doc(db, 'clubs', invite.clubId);
    const clubSnap = await getDoc(clubRef);
    if (!clubSnap.exists()) throw new InviteError('This club no longer exists.');
    const club = clubSnap.data() as Club;
    const isOfficer = OFFICER_ROLES.includes(invite.role);
    if (isOfficer && me.role !== UserRole.STUDENT) throw new InviteError('Your account already manages a club, so you can only join as a Member.');

    const memberIds = Array.from(new Set([...(club.memberIds || []), me.userId]));
    const batch = writeBatch(db);
    batch.update(inviteRef, { status: 'ACCEPTED', respondedAt: now });
    batch.update(clubRef, {
      memberIds,
      [`memberRoles.${me.userId}`]: invite.role,
      membersCount: memberIds.length,
      ...(isOfficer ? { officerIds: Array.from(new Set([...(club.officerIds || []), me.userId])) } : {}),
    });
    batch.update(doc(db, 'users', me.userId), {
      joinedClubs: arrayUnion(invite.clubId),
      ...(isOfficer ? { role: UserRole.CLUB_OFFICER, acceptedInviteClubId: invite.clubId } : {}),
    });
    await batch.commit();
    catalogService.invalidate();
  }

  notificationService.createNotification({
    userId: invite.invitedBy,
    type: NotificationType.ANNOUNCEMENT,
    title: accept ? 'Invitation accepted' : 'Invitation declined',
    message: `${invite.studentName} ${accept ? 'accepted' : 'declined'} your invitation to be ${ROLE_LABELS[invite.role]} of ${invite.clubName}.`,
    data: { link: '/officer/create-content?tab=club', clubId: invite.clubId },
  }).catch(() => undefined);
}
