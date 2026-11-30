import { collection, doc, getDoc, getDocs, query, setDoc, where, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import { UserRole } from '../types';

/**
 * Precomputed leaderboard (free-tier friendly).
 *
 * Computing ranks needs every student, badge and attendance record. Doing that in each
 * student's browser cost 10,000+ reads per dashboard view. Instead the leaderboard is built
 * once (by the Cloudflare Worker cron, or by an admin pressing "Rebuild") and stored in a few
 * documents under `publicStats/`. Each student then reads 1–3 documents.
 *
 * Layout:
 *   publicStats/leaderboard        { updatedAt, shardCount, totalStudents, avatars: {uid: url} (top 100) }
 *   publicStats/leaderboard_0..n   { rows: CompactRow[] }   (2,000 rows per shard, sorted by points)
 */

export const POINTS_PER_EVENT = 10;
export const POINTS_PER_BADGE = 50;
export const POINTS_PER_CHALLENGE = 30;
const ROWS_PER_SHARD = 2000;
const META_DOC = 'leaderboard';
const STATS_COLLECTION = 'publicStats';

/** Compact row stored in Firestore (short keys keep shards well under the 1 MB doc limit). */
interface CompactRow {
  u: string; // userId
  n: string; // display name
  e: number; // events attended
  b: number; // badges
  c?: number; // challenges completed
}

export interface LeaderboardRow {
  userId: string;
  name: string;
  points: number;
  badgesCount: number;
  eventsCount: number;
  challengesCount: number;
  rank: number;
  avatarUrl?: string;
  /** Privacy: the student chose to hide these numbers (points still count for ranking). */
  hideBadges?: boolean;
  hideEvents?: boolean;
}

export interface Leaderboard {
  rows: LeaderboardRow[];
  updatedAt: Date | null;
  totalStudents: number;
}

export const computePoints = (events: number, badges: number, challenges = 0) =>
  events * POINTS_PER_EVENT + badges * POINTS_PER_BADGE + challenges * POINTS_PER_CHALLENGE;

let cached: { at: number; data: Leaderboard } | null = null;
const CACHE_MS = 5 * 60 * 1000;

export class LeaderboardService {
  /** Read the precomputed leaderboard (1 + shardCount reads, cached for 5 minutes). */
  async getLeaderboard(forceRefresh = false): Promise<Leaderboard> {
    if (!forceRefresh && cached && Date.now() - cached.at < CACHE_MS) return cached.data;

    const metaSnap = await getDoc(doc(db, STATS_COLLECTION, META_DOC));
    if (!metaSnap.exists()) {
      const empty: Leaderboard = { rows: [], updatedAt: null, totalStudents: 0 };
      cached = { at: Date.now(), data: empty };
      return empty;
    }
    const meta = metaSnap.data() as any;
    const shardCount: number = meta.shardCount || 0;
    const avatars: Record<string, string> = meta.avatars || {};

    const shardSnaps = await Promise.all(
      Array.from({ length: shardCount }, (_, i) => getDoc(doc(db, STATS_COLLECTION, `${META_DOC}_${i}`)))
    );
    const compact: CompactRow[] = shardSnaps.flatMap((s) => (s.exists() ? ((s.data() as any).rows as CompactRow[]) || [] : []));

    // Current privacy choices, applied right away (the stored leaderboard is only rebuilt nightly).
    // Three small queries that return only students who switched something off.
    const optedOut = async (field: string) => {
      try {
        const snap = await getDocs(query(collection(db, 'users'), where(`privacySettings.${field}`, '==', false)));
        return new Set(snap.docs.map((d) => d.id));
      } catch {
        return new Set<string>();
      }
    };
    const [hiddenProfiles, hiddenBadges, hiddenEvents] = await Promise.all([
      optedOut('showProfileInLeaderboard'),
      optedOut('showBadgesPublicly'),
      optedOut('showEventParticipation'),
    ]);

    const rows: LeaderboardRow[] = compact.map((r, index) => {
      const anon = hiddenProfiles.has(r.u);
      return {
        userId: r.u,
        name: anon ? 'Anonymous student' : r.n,
        eventsCount: r.e,
        badgesCount: r.b,
        challengesCount: r.c || 0,
        points: computePoints(r.e, r.b, r.c || 0),
        rank: index + 1,
        avatarUrl: anon ? undefined : avatars[r.u],
        hideBadges: hiddenBadges.has(r.u),
        hideEvents: hiddenEvents.has(r.u),
      };
    });

    const data: Leaderboard = {
      rows,
      updatedAt: meta.updatedAt?.toDate ? meta.updatedAt.toDate() : null,
      totalStudents: meta.totalStudents || rows.length,
    };
    cached = { at: Date.now(), data };
    return data;
  }

  /** Rank + points for one user (uses the cached leaderboard). */
  async getRankForUser(userId: string): Promise<{ rank: number | null; points: number; total: number }> {
    const lb = await this.getLeaderboard();
    const row = lb.rows.find((r) => r.userId === userId);
    return { rank: row ? row.rank : null, points: row ? row.points : 0, total: lb.totalStudents };
  }

  /**
   * Rebuild from source data. ADMIN ONLY (rules allow only admins to write publicStats).
   * Costs one read per student + badge + attendance record, so run it at most a few times a day.
   * The Cloudflare Worker runs the same computation on a schedule.
   */
  async rebuildLeaderboard(): Promise<{ totalStudents: number; shards: number }> {
    const [studentsSnap, badgesSnap, attendanceSnap, challengesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users'), where('role', '==', UserRole.STUDENT))),
      getDocs(collection(db, 'userBadges')),
      getDocs(collection(db, 'attendance')),
      getDocs(collection(db, 'challengeCompletions')),
    ]);
    const challengeCounts: Record<string, number> = {};
    challengesSnap.docs.forEach((d) => {
      const uid = (d.data() as any).userId;
      if (uid) challengeCounts[uid] = (challengeCounts[uid] || 0) + 1;
    });

    const badgeCounts: Record<string, number> = {};
    badgesSnap.docs.forEach((d) => {
      const uid = (d.data() as any).userId;
      if (uid) badgeCounts[uid] = (badgeCounts[uid] || 0) + 1;
    });
    const attendanceCounts: Record<string, number> = {};
    attendanceSnap.docs.forEach((d) => {
      const uid = (d.data() as any).studentId;
      if (uid) attendanceCounts[uid] = (attendanceCounts[uid] || 0) + 1;
    });

    const avatarsAll: Record<string, string> = {};
    const rows: CompactRow[] = studentsSnap.docs.map((d) => {
      const u = d.data() as any;
      const visible = u.privacySettings?.showProfileInLeaderboard !== false;
      const name = visible
        ? `${u.profile?.firstName || 'Student'} ${u.profile?.lastName || ''}`.trim()
        : 'Anonymous student';
      const avatar = visible ? u.photoURL || u.profile?.photoUrl : '';
      if (avatar) avatarsAll[d.id] = avatar;
      return { u: d.id, n: name.slice(0, 40), e: attendanceCounts[d.id] || 0, b: badgeCounts[d.id] || 0, c: challengeCounts[d.id] || 0 };
    });

    rows.sort((a, b) => computePoints(b.e, b.b, b.c) - computePoints(a.e, a.b, a.c) || a.n.localeCompare(b.n));

    const avatars: Record<string, string> = {};
    rows.slice(0, 100).forEach((r) => {
      if (avatarsAll[r.u]) avatars[r.u] = avatarsAll[r.u];
    });

    const shards = Math.max(1, Math.ceil(rows.length / ROWS_PER_SHARD));
    for (let i = 0; i < shards; i++) {
      await setDoc(doc(db, STATS_COLLECTION, `${META_DOC}_${i}`), {
        rows: rows.slice(i * ROWS_PER_SHARD, (i + 1) * ROWS_PER_SHARD),
      });
    }
    await setDoc(doc(db, STATS_COLLECTION, META_DOC), {
      updatedAt: Timestamp.now(),
      shardCount: shards,
      totalStudents: rows.length,
      avatars,
    });

    cached = null;
    return { totalStudents: rows.length, shards };
  }
}

export const leaderboardService = new LeaderboardService();
