/**
 * Daily incremental gamification (keeps the nightly job to a few hundred reads).
 *
 * The leaderboard rows ARE the running totals (events, badges, challenges, clubs, feedback).
 * Each night we read only what changed since `publicStats/leaderboard.lastProcessedAt`, update
 * the rows, award badges for thresholds just crossed and check challenges. A full rebuild
 * (runNightlyGamification) runs every Sunday to correct any drift.
 */
import { W } from './firestore.ts';
import type { FirestoreRest, FsDoc } from './firestore.ts';
import { runNightlyGamification, sortRows } from './jobs.ts';
import type { LeaderRow } from './jobs.ts';

/** Automatic threshold badges are off: club managers award badges from the portal. */
const AUTO_BADGES = false;

const ROWS_PER_SHARD = 2000;
const ts = (ms: number) => ({ timestampValue: new Date(ms).toISOString() });
const msOf = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);

function randomId(len = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(len)), (b) => chars[b % chars.length]).join('');
}

/** Documents in `collection` whose `field` is in (from, to]. */
export function changedSince(fs: FirestoreRest, collection: string, field: string, from: number, to: number, fields?: string[]): Promise<FsDoc[]> {
  return fs.runQuery({
    from: [{ collectionId: collection }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN', value: ts(from) } },
          { fieldFilter: { field: { fieldPath: field }, op: 'LESS_THAN_OR_EQUAL', value: ts(to) } },
        ],
      },
    },
    ...(fields?.length ? { select: { fields: fields.map((fieldPath) => ({ fieldPath })) } } : {}),
  });
}

const istDay = (now: number) => new Date(now + 5.5 * 3600_000).getUTCDay(); // 0 = Sunday

/**
 * `quick` = the 10-minute points update: never does a full rebuild, and stops after a handful of reads
 * when nobody's attendance, badges or feedback changed. So points show up minutes after attendance is marked.
 */
export async function runDailyGamification(fs: FirestoreRest, now = Date.now(), forceFull = false, quick = false) {
  const meta = await fs.getDoc('publicStats/leaderboard');
  const cursor = msOf(meta?.data?.lastProcessedAt);
  if (quick && (!meta || !cursor)) return { mode: 'quick', skipped: 'no leaderboard yet' };
  if (!quick && (forceFull || !meta || !cursor || istDay(now) === 0)) {
    return runNightlyGamification(fs, now);
  }

  // Only what changed since the last run
  const [newUsers, newAttendance, newBadgesRaw, newMemberships, newFeedback] = await Promise.all([
    changedSince(fs, 'users', 'createdAt', cursor, now, ['role', 'profile.firstName', 'profile.lastName', 'privacySettings.showProfileInLeaderboard']),
    changedSince(fs, 'attendance', 'timestamp', cursor, now, ['studentId', 'eventId', 'timestamp']),
    changedSince(fs, 'userBadges', 'earnedAt', cursor, now, ['userId', 'clubId']),
    changedSince(fs, 'memberships', 'joinedAt', cursor, now, ['studentId', 'status']),
    changedSince(fs, 'feedbackResponses', 'submittedAt', cursor, now, ['studentId']),
  ]);
  // Points count only badges awarded by club managers (the old automatic badges have no clubId).
  const newBadges = newBadgesRaw.filter((b) => !!b.data.clubId);
  if (quick && !newUsers.length && !newAttendance.length && !newBadges.length && !newMemberships.length && !newFeedback.length) {
    return { mode: 'quick', changed: false, readsUsed: fs.readsUsed };
  }
  const [badgeDefs, challenges] = await Promise.all([
    AUTO_BADGES ? fs.listAll('badges') : Promise.resolve([] as FsDoc[]),
    fs.runQuery({
      from: [{ collectionId: 'engagements' }],
      where: { fieldFilter: { field: { fieldPath: 'type' }, op: 'EQUAL', value: { stringValue: 'CHALLENGE' } } },
    }),
  ]);

  // Current totals
  const shardCount = Number(meta!.data.shardCount || 1);
  const shardDocs = await fs.batchGet(Array.from({ length: shardCount }, (_, i) => `publicStats/leaderboard_${i}`));
  const rows = new Map<string, LeaderRow>();
  for (const d of shardDocs.values()) {
    for (const r of (d?.data?.rows || []) as Partial<LeaderRow>[]) {
      if (r.u) rows.set(r.u, { u: r.u, n: r.n || "Student", e: r.e || 0, b: r.b || 0, c: r.c || 0, j: r.j || 0, f: r.f || 0 });
    }
  }

  for (const u of newUsers) {
    if (u.data.role !== 'STUDENT' || rows.has(u.id)) continue;
    const visible = u.data.privacySettings?.showProfileInLeaderboard !== false;
    const name = visible ? `${u.data.profile?.firstName || 'Student'} ${u.data.profile?.lastName || ''}`.trim() : 'Anonymous student';
    rows.set(u.id, { u: u.id, n: name.slice(0, 40), e: 0, b: 0, c: 0, j: 0, f: 0 });
  }

  const before = new Map(Array.from(rows.values()).map((r) => [r.u, { ...r }]));
  const bump = (uid: string, key: 'e' | 'b' | 'j' | 'f' | 'c') => {
    const r = rows.get(uid);
    if (r) r[key] = (r[key] || 0) + 1;
  };
  newAttendance.forEach((a) => bump(a.data.studentId, 'e'));
  newBadges.forEach((b) => bump(b.data.userId, 'b'));
  newMemberships.forEach((m) => m.data.status !== 'INACTIVE' && bump(m.data.studentId, 'j'));
  newFeedback.forEach((f) => bump(f.data.studentId, 'f'));

  const writes: any[] = [];
  const note = (userId: string, type: string, title: string, message: string, link: string) =>
    W.set(fs.name(`notifications/${randomId()}`), { userId, type, title, message, data: { link }, isRead: false, createdAt: new Date(now), retryCount: 0 });

  // Badges are awarded by club managers now (Club Manager Portal → Certificates & Badges); nothing automatic here.
  // Badges they award still count on the leaderboard (picked up from userBadges above).
  const metricKey: Record<string, keyof LeaderRow> = { ATTENDANCE_MILESTONE: 'e', CLUB_PARTICIPATION: 'j', FEEDBACK_CONTRIBUTOR: 'f' };
  let badgesAwarded = 0;
  if (AUTO_BADGES) for (const r of rows.values()) {
    const prev = before.get(r.u)!;
    for (const def of badgeDefs) {
      const key = metricKey[def.data.type];
      const need = Number(def.data.requiredCount || 0);
      if (!key || !need) continue;
      if ((prev[key] as number) < need && (r[key] as number) >= need) {
        writes.push(W.set(fs.name(`userBadges/${r.u}_${def.id}`), { userId: r.u, badgeId: def.id, earnedAt: new Date(now) }));
        writes.push(note(r.u, 'BADGE_EARNED', `New badge: ${def.data.name} 🏅`, def.data.description || 'Well done!', '/profile'));
        r.b += 1;
        badgesAwarded++;
      }
    }
  }

  // Challenges: per-challenge progress kept in challengeState/{id}
  let challengesCompleted = 0;
  const active = challenges.filter((c) => c.data.challengeGoal && c.data.status !== 'CLOSED');
  if (active.length > 0 && newAttendance.length > 0) {
    const eventIds = Array.from(new Set(newAttendance.map((a) => a.data.eventId)));
    const docs = await fs.batchGet([
      ...eventIds.map((id) => `events/${id}`),
      ...active.map((c) => `challengeState/${c.id}`),
      ...active.map((c) => `clubs/${c.data.clubId}`),
    ]);
    for (const ch of active) {
      const goal = ch.data.challengeGoal;
      const start = msOf(ch.data.createdAt);
      const end = msOf(ch.data.deadline) || Number.MAX_SAFE_INTEGER;
      const members = new Set<string>(docs.get(`clubs/${ch.data.clubId}`)?.data?.memberIds || []);
      const state = docs.get(`challengeState/${ch.id}`)?.data || { progress: {}, completed: [] };
      const progress: Record<string, number> = { ...(state.progress || {}) };
      const completed = new Set<string>(state.completed || []);
      let changed = false;
      for (const a of newAttendance) {
        const uid = a.data.studentId;
        const t = msOf(a.data.timestamp);
        if (!members.has(uid) || t < start || t > end) continue;
        const ev = docs.get(`events/${a.data.eventId}`)?.data;
        if (goal.eventType && ev?.type !== goal.eventType) continue;
        if (goal.sameClubOnly && ev?.clubId !== ch.data.clubId) continue;
        progress[uid] = (progress[uid] || 0) + 1;
        changed = true;
        if (progress[uid] >= Number(goal.target || 0) && !completed.has(uid)) {
          completed.add(uid);
          writes.push(W.set(fs.name(`challengeCompletions/${ch.id}_${uid}`), { engagementId: ch.id, clubId: ch.data.clubId, userId: uid, completedAt: new Date(now) }));
          writes.push(note(uid, 'ANNOUNCEMENT', 'Challenge complete! 🎯', `You completed "${ch.data.title}".`, '/dashboard'));
          bump(uid, 'c');
          challengesCompleted++;
        }
      }
      if (changed) writes.push(W.set(fs.name(`challengeState/${ch.id}`), { progress, completed: Array.from(completed) }));
    }
  }

  // Rewrite leaderboard
  const list = sortRows(Array.from(rows.values()));
  const shards = Math.max(1, Math.ceil(list.length / ROWS_PER_SHARD));
  for (let i = 0; i < shards; i++) {
    writes.push(W.set(fs.name(`publicStats/leaderboard_${i}`), { rows: list.slice(i * ROWS_PER_SHARD, (i + 1) * ROWS_PER_SHARD) }));
  }
  writes.push(
    W.set(fs.name('publicStats/leaderboard'), {
      updatedAt: new Date(now),
      lastProcessedAt: new Date(now),
      shardCount: shards,
      totalStudents: list.length,
      avatars: meta!.data.avatars || {},
    })
  );
  await fs.commit(writes);

  return {
    mode: quick ? 'quick' : 'incremental',
    readsUsed: fs.readsUsed,
    newStudents: newUsers.length,
    newAttendance: newAttendance.length,
    badgesAwarded,
    challengesCompleted,
  };
}
