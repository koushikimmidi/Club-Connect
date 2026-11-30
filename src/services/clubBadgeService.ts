import {
  Timestamp, collection, deleteDoc, doc, getDocs, query, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { Club } from '../types';
import { eventRepository } from '../repositories/eventRepository';
import { attendanceRepository } from '../repositories/attendanceRepository';
import { feedbackRepository } from '../repositories/feedbackRepository';
import { userRepository } from '../repositories/userRepository';

/**
 * Club badges, designed and awarded by each club's managers (nothing is awarded automatically).
 *  - Badge definitions: `clubBadges/{badgeId}`
 *  - Awards: `userBadges/{badgeId}_{studentId}[_{period}]` with the badge's name and design copied in, so
 *    students see exactly what they won even if the badge is edited later. Leaderboard counts these too.
 */
export type BadgeShape = 'circle' | 'shield' | 'hexagon' | 'star';
export interface BadgeDesign {
  mode: 'designed' | 'image';
  shape: BadgeShape;
  color: string;
  color2: string;
  icon: string;
  label: string;
  imageUrl?: string;
}
export type BadgeTaskType = 'ATTEND_EVENTS' | 'GIVE_FEEDBACK';
export interface ClubBadge {
  badgeId: string;
  clubId: string;
  clubName: string;
  name: string;
  description: string;
  kind: 'TASK' | 'SPECIAL';
  task?: { type: BadgeTaskType; count: number };
  design: BadgeDesign;
  createdBy: string;
  createdAt?: Timestamp;
}
export interface BadgeAward {
  id: string;
  userId: string;
  badgeId: string;
  clubId: string;
  clubName: string;
  badgeName: string;
  description: string;
  kind: 'TASK' | 'SPECIAL';
  design: BadgeDesign;
  period?: string;
  studentName?: string;
  awardedBy: string;
  awardedByName?: string;
  earnedAt: Timestamp;
}

export const DEFAULT_DESIGN: BadgeDesign = { mode: 'designed', shape: 'circle', color: '#5b3fff', color2: '#f5a524', icon: '🏅', label: '' };

export const TASK_LABELS: Record<BadgeTaskType, (n: number) => string> = {
  ATTEND_EVENTS: (n) => `Attend ${n} event${n === 1 ? '' : 's'} of the club`,
  GIVE_FEEDBACK: (n) => `Give feedback on ${n} event${n === 1 ? '' : 's'}`,
};

export const SPECIAL_PRESETS: Array<{ name: string; icon: string; description: string; color: string; color2: string; shape: BadgeShape }> = [
  { name: 'Top Performer of the Month', icon: '🏆', description: 'Outstanding contribution to the club this month.', color: '#b45309', color2: '#fde047', shape: 'star' },
  { name: 'Speedy Learner of the Month', icon: '⚡', description: 'Picked up new skills fastest this month.', color: '#1d4ed8', color2: '#67e8f9', shape: 'hexagon' },
  { name: 'Most Active Member', icon: '🔥', description: 'Showed up and joined in the most.', color: '#c2410c', color2: '#fdba74', shape: 'circle' },
  { name: 'Star Volunteer', icon: '🤝', description: 'Went above and beyond to help the club.', color: '#047857', color2: '#6ee7b7', shape: 'shield' },
  { name: 'Best Project of the Month', icon: '🚀', description: 'Built something great this month.', color: '#6d28d9', color2: '#f0abfc', shape: 'hexagon' },
];

export const monthLabel = (period?: string) => {
  if (!period) return '';
  const [y, m] = period.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
};
export const currentPeriod = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const nameOf = (u: any) => `${u?.profile?.firstName || ''} ${u?.profile?.lastName || ''}`.trim() || u?.email || 'Student';

export async function listClubBadges(clubId: string): Promise<ClubBadge[]> {
  const snap = await getDocs(query(collection(db, 'clubBadges'), where('clubId', '==', clubId)));
  return snap.docs.map((d) => ({ ...(d.data() as any), badgeId: d.id }) as ClubBadge)
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function saveClubBadge(b: Omit<ClubBadge, 'badgeId'> & { badgeId?: string }): Promise<string> {
  const ref = b.badgeId ? doc(db, 'clubBadges', b.badgeId) : doc(collection(db, 'clubBadges'));
  const data: Record<string, unknown> = {
    clubId: b.clubId, clubName: b.clubName, name: b.name.trim().slice(0, 60), description: (b.description || '').trim().slice(0, 200),
    kind: b.kind, design: { ...b.design, label: (b.design.label || '').slice(0, 18) }, createdBy: b.createdBy, createdAt: b.createdAt || Timestamp.now(),
  };
  if (b.kind === 'TASK' && b.task) data.task = { type: b.task.type, count: Math.max(1, Math.min(100, Math.round(b.task.count))) };
  await setDoc(ref, data);
  return ref.id;
}

export const deleteClubBadge = (badgeId: string) => deleteDoc(doc(db, 'clubBadges', badgeId));

export async function listAwards(badgeId: string): Promise<BadgeAward[]> {
  const snap = await getDocs(query(collection(db, 'userBadges'), where('badgeId', '==', badgeId)));
  return snap.docs.map((d) => ({ ...(d.data() as any), id: d.id }) as BadgeAward)
    .sort((a, b) => (b.earnedAt?.toMillis?.() || 0) - (a.earnedAt?.toMillis?.() || 0));
}

/** Badges a student was awarded by club managers (older automatic badges are left out). */
export async function listStudentBadges(userId: string): Promise<BadgeAward[]> {
  const snap = await getDocs(query(collection(db, 'userBadges'), where('userId', '==', userId)));
  return snap.docs.map((d) => ({ ...(d.data() as any), id: d.id }) as BadgeAward)
    .filter((a) => !!a.clubId)
    .sort((a, b) => (b.earnedAt?.toMillis?.() || 0) - (a.earnedAt?.toMillis?.() || 0));
}

/**
 * Task badge: who in the club has completed the task (e.g. attended 2 of the club's events) and doesn't
 * have the badge yet. Returns everyone who qualifies with their count.
 */
export async function findQualifiers(club: Club, badge: ClubBadge): Promise<Array<{ userId: string; name: string; count: number }>> {
  if (badge.kind !== 'TASK' || !badge.task) return [];
  const events = (await eventRepository.getEventsByClub(club.clubId)).filter((e) => e.status !== 'CANCELLED');
  const counts: Record<string, number> = {};
  if (badge.task.type === 'ATTEND_EVENTS') {
    const lists = await Promise.all(events.map((e) => attendanceRepository.getAttendanceByEvent(e.eventId).catch(() => [])));
    lists.forEach((list) => new Set(list.map((a: any) => a.studentId)).forEach((id) => { if (id) counts[id] = (counts[id] || 0) + 1; }));
  } else {
    const forms = await Promise.all(events.map((e) => feedbackRepository.getFormByEvent(e.eventId).catch(() => null)));
    const responses = await Promise.all(forms.filter(Boolean).map((f) => feedbackRepository.getResponsesByForm(f!.formId).catch(() => [])));
    responses.forEach((list) => new Set(list.map((r: any) => r.studentId)).forEach((id) => { if (id) counts[id] = (counts[id] || 0) + 1; }));
  }
  const already = new Set((await listAwards(badge.badgeId)).map((a) => a.userId));
  const ids = Object.keys(counts).filter((id) => counts[id] >= badge.task!.count && !already.has(id));
  const users = ids.length ? await userRepository.getUsersByIds(ids) : [];
  return ids.map((id) => ({ userId: id, name: nameOf(users.find((u) => u.userId === id)), count: counts[id] }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Award a badge to students (one record each) and notify them. Returns how many were awarded. */
export async function awardBadge(
  badge: ClubBadge,
  students: Array<{ userId: string; name: string }>,
  by: { userId: string; name: string },
  period?: string,
): Promise<number> {
  const now = Timestamp.now();
  for (let i = 0; i < students.length; i += 200) {
    const batch = writeBatch(db);
    students.slice(i, i + 200).forEach((s) => {
      const id = `${badge.badgeId}_${s.userId}${period ? `_${period}` : ''}`;
      batch.set(doc(db, 'userBadges', id), {
        userId: s.userId, badgeId: badge.badgeId, clubId: badge.clubId, clubName: badge.clubName, badgeName: badge.name,
        description: badge.description || '', kind: badge.kind, design: badge.design, studentName: s.name,
        awardedBy: by.userId, awardedByName: by.name, earnedAt: now, ...(period ? { period } : {}),
      });
      batch.set(doc(collection(db, 'notifications')), {
        userId: s.userId, type: 'BADGE_EARNED', title: `New badge: ${badge.name} 🏅`,
        message: `${badge.clubName} awarded you "${badge.name}"${period ? ` for ${monthLabel(period)}` : ''}.`,
        data: { link: '/certificates', clubId: badge.clubId }, isRead: false, createdAt: now, retryCount: 0,
      });
    });
    await batch.commit();
  }
  return students.length;
}

export const revokeAward = (awardId: string) => deleteDoc(doc(db, 'userBadges', awardId));
