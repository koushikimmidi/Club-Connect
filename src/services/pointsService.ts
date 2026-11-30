import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { attendanceRepository } from '../repositories/attendanceRepository';
import { eventRepository } from '../repositories/eventRepository';
import { catalogService } from './catalogService';
import { listStudentBadges } from './clubBadgeService';
import { POINTS_PER_BADGE, POINTS_PER_CHALLENGE, POINTS_PER_EVENT } from './leaderboardService';
import { Club, Event } from '../types';

export type PointsKind = 'event' | 'badge' | 'challenge';

export interface PointsItem {
  id: string;
  kind: PointsKind;
  title: string;
  clubName: string;
  /** When the points were earned (attendance marked / badge awarded / challenge completed), ms. */
  at: number;
  points: number;
  detail?: string;
}

export interface PointsBreakdown {
  total: number;
  items: PointsItem[]; // newest first
  byKind: Record<PointsKind, { count: number; points: number }>;
}

const ms = (t: any): number => (t?.toMillis ? t.toMillis() : t?.toDate ? t.toDate().getTime() : t ? new Date(t).getTime() || 0 : 0);

/**
 * Every point a student has, item by item. Points come from:
 * - attending an event (attendance marked): POINTS_PER_EVENT each, for any club's event;
 * - badges awarded by club managers: POINTS_PER_BADGE each;
 * - completed club challenges: POINTS_PER_CHALLENGE each.
 * Same rules as the leaderboard (which the Worker refreshes every 10 minutes).
 */
export async function getPointsBreakdown(userId: string): Promise<PointsBreakdown> {
  const [attendance, badges, completionsSnap, clubs, catalogEvents] = await Promise.all([
    attendanceRepository.getAttendanceByUser(userId).catch(() => []),
    listStudentBadges(userId).catch(() => []),
    getDocs(query(collection(db, 'challengeCompletions'), where('userId', '==', userId))).catch(() => null),
    catalogService.getClubs().catch(() => [] as Club[]),
    catalogService.getEvents().catch(() => [] as Event[]),
  ]);

  const clubName = new Map(clubs.map((c) => [c.clubId, (c.name || '').trim()]));
  const events = new Map<string, Event | null>(catalogEvents.map((e) => [e.eventId, e]));
  const missing = Array.from(new Set(attendance.map((a) => a.eventId))).filter((id) => id && !events.has(id));
  await Promise.all(missing.map(async (id) => events.set(id, await eventRepository.getEventById(id).catch(() => null))));

  const items: PointsItem[] = [];
  for (const a of attendance) {
    const ev = events.get(a.eventId);
    items.push({
      id: `att_${a.eventId}`,
      kind: 'event',
      title: ev?.name || 'Event',
      clubName: (ev && clubName.get(ev.clubId)) || 'Campus event',
      at: ms(a.timestamp),
      points: POINTS_PER_EVENT,
      detail: `Attended${ev?.startTime ? ` · ${new Date(ms(ev.startTime)).toLocaleDateString([], { dateStyle: 'medium' })}` : ''}${String(a.method || '').startsWith('QR') ? ' · QR check-in' : ' · marked by officer'}`,
    });
  }
  for (const b of badges) {
    items.push({
      id: `badge_${b.id}`,
      kind: 'badge',
      title: b.badgeName,
      clubName: (b.clubName || '').trim() || 'Club',
      at: ms(b.earnedAt),
      points: POINTS_PER_BADGE,
      detail: b.period ? 'Special badge of the month' : 'Badge awarded by the club',
    });
  }
  const completions = completionsSnap?.docs || [];
  const titles = await Promise.all(
    completions.map((d) => getDoc(doc(db, 'engagements', String(d.data().engagementId || ''))).then((s) => (s.exists() ? String(s.data().title || '') : '')).catch(() => '')),
  );
  completions.forEach((d, i) => {
    const c = d.data();
    items.push({
      id: `ch_${d.id}`,
      kind: 'challenge',
      title: titles[i] || 'Club challenge',
      clubName: clubName.get(c.clubId) || 'Club',
      at: ms(c.completedAt),
      points: POINTS_PER_CHALLENGE,
      detail: 'Challenge completed',
    });
  });

  items.sort((x, y) => y.at - x.at);
  const byKind: PointsBreakdown['byKind'] = { event: { count: 0, points: 0 }, badge: { count: 0, points: 0 }, challenge: { count: 0, points: 0 } };
  items.forEach((it) => { byKind[it.kind].count++; byKind[it.kind].points += it.points; });
  return { total: items.reduce((s, it) => s + it.points, 0), items, byKind };
}
