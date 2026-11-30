/**
 * Scheduled jobs (free plan friendly).
 *
 * Cloudflare's free plan allows 50 outgoing requests and ~10 ms CPU per Worker run, so the
 * cron handler starts each job as its own run (service binding to itself), and push delivery
 * is split into batches of 40 devices per run.
 */
import { W, quotePath } from './firestore.ts';
import type { FirestoreRest, FsDoc } from './firestore.ts';
import { computePointsWithChallenges, rankRowsWithChallenges } from './features.ts';

/** Automatic threshold badges are off: club managers award badges from the portal. */
export const AUTO_BADGES = false;

export interface JobEnv {
  FIREBASE_PROJECT_ID: string;
  APP_URL?: string;
  BREVO_API_KEY?: string;
  EMAIL_FROM?: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_DAILY_LIMIT?: string;
}

const MIN = 60_000;
const HOUR = 60 * MIN;
const PUSH_BATCH = 40;
const MAX_TOKENS_PER_USER = 5;

const ts = (ms: number) => ({ timestampValue: new Date(ms).toISOString() });
const ms = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);
const fmtTime = (t: number) =>
  new Date(t).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

function notification(userId: string, type: string, title: string, message: string, data: Record<string, string> = {}) {
  return { userId, type, title, message, data, isRead: false, createdAt: new Date(), retryCount: 0 };
}

function randomId(len = 20): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

// ───────────────────────────── Email (Brevo free plan) ─────────────────────────────

/** Send the same templated email to many people in ONE request, within the daily budget. */
export async function sendEmails(
  env: JobEnv,
  fs: FirestoreRest,
  subject: string,
  recipients: { email: string; name: string; html: string }[]
): Promise<number> {
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM || recipients.length === 0) return 0;
  const cfg = await fs.getDoc('config/app').catch(() => null);
  if (cfg?.data?.features?.emailReminders === false) return 0; // turned off in Admin → Settings
  const limit = Number(env.EMAIL_DAILY_LIMIT || 280);
  const day = new Date().toISOString().slice(0, 10);
  const quota = await fs.getDoc('system/emailQuota');
  const used = quota?.data?.day === day ? Number(quota.data.count || 0) : 0;
  const allowed = Math.max(0, limit - used);
  const batch = recipients.slice(0, Math.min(allowed, 900));
  if (batch.length === 0) return 0;

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({
      sender: { email: env.EMAIL_FROM, name: env.EMAIL_FROM_NAME || 'ClubConnect' },
      subject,
      htmlContent: '<html><body>{{params.html}}</body></html>',
      messageVersions: batch.map((r) => ({ to: [{ email: r.email, name: r.name }], params: { html: r.html } })),
    }),
  });
  if (!res.ok) {
    console.error('Brevo error', res.status, await res.text());
    return 0;
  }
  await fs.setDoc('system/emailQuota', { day, count: used + batch.length });
  return batch.length;
}

export const emailHtml = (name: string, body: string, link: string, cta: string) =>
  `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto">
     <h2 style="color:#5b3fff">ClubConnect</h2>
     <p>Hi ${escapeHtml(name)},</p><p>${body}</p>
     <p><a href="${link}" style="background:#5b3fff;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${cta}</a></p>
     <p style="color:#888;font-size:12px">You can turn off emails in your ClubConnect profile settings.</p>
   </div>`;

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// ───────────────────────────── Event reminders ─────────────────────────────

/**
 * 24 h and 1 h reminders. Runs every 10 minutes; each event is marked in
 * `remindersSent` so a delayed or repeated run never sends twice.
 */
export async function sendEventReminders(env: JobEnv, fs: FirestoreRest, now = Date.now()): Promise<{ events: number; notified: number; emailed: number }> {
  const windows = [
    { key: 'h24', type: 'EVENT_REMINDER_24H', from: now + 23 * HOUR + 40 * MIN, to: now + 24 * HOUR + 20 * MIN, label: 'tomorrow', email: true },
    { key: 'h1', type: 'EVENT_REMINDER_1H', from: now + 40 * MIN, to: now + 80 * MIN, label: 'in about an hour', email: false },
  ];
  let events = 0;
  let notified = 0;
  let emailed = 0;
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');

  for (const w of windows) {
    const due = await fs.runQuery({
      from: [{ collectionId: 'events' }],
      where: {
        compositeFilter: {
          op: 'AND',
          filters: [
            { fieldFilter: { field: { fieldPath: 'startTime' }, op: 'GREATER_THAN_OR_EQUAL', value: ts(w.from) } },
            { fieldFilter: { field: { fieldPath: 'startTime' }, op: 'LESS_THAN', value: ts(w.to) } },
          ],
        },
      },
      limit: 8,
    });

    for (const ev of due) {
      if (ev.data.status === 'CANCELLED' || ev.data.remindersSent?.[w.key]) continue;
      events++;
      const rsvps = await fs.runQuery({
        from: [{ collectionId: 'eventRegistrations' }],
        where: {
          compositeFilter: {
            op: 'AND',
            filters: [
              { fieldFilter: { field: { fieldPath: 'eventId' }, op: 'EQUAL', value: { stringValue: ev.id } } },
              { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'CONFIRMED' } } },
            ],
          },
        },
        select: { fields: [{ fieldPath: 'studentId' }] },
      });
      const studentIds = Array.from(new Set(rsvps.map((r) => r.data.studentId).filter(Boolean))) as string[];
      const when = fmtTime(ms(ev.data.startTime));
      const where = ev.data.location ? ` at ${ev.data.location}` : '';

      const writes: any[] = studentIds.map((uid) =>
        W.set(
          fs.name(`notifications/${randomId()}`),
          notification(uid, w.type, `Reminder: ${ev.data.name}`, `Starts ${w.label} (${when})${where}.`, { eventId: ev.id, link: `/events/${ev.id}` })
        )
      );
      writes.push(W.merge(fs.name(`events/${ev.id}`), { remindersSent: { ...(ev.data.remindersSent || {}), [w.key]: true } }));
      await fs.commit(writes);
      notified += studentIds.length;

      if (w.email && studentIds.length > 0) {
        const users = await fs.batchGet(studentIds.map((id) => `users/${id}`), ['email', 'profile.firstName', 'preferences']);
        const recipients = studentIds
          .map((id) => users.get(`users/${id}`))
          .filter((u): u is FsDoc => !!u && !!u.data.email && u.data.preferences?.emailNotifications !== false && u.data.preferences?.eventReminders !== false)
          .map((u) => ({
            email: u.data.email,
            name: u.data.profile?.firstName || 'there',
            html: emailHtml(
              u.data.profile?.firstName || 'there',
              `Reminder: <b>${escapeHtml(ev.data.name)}</b> is ${w.label}, ${escapeHtml(when)}${escapeHtml(where)}.`,
              `${appUrl}/events/${ev.id}`,
              'View event'
            ),
          }));
        emailed += await sendEmails(env, fs, `Reminder: ${ev.data.name} is tomorrow`, recipients);
      }
    }
  }
  return { events, notified, emailed };
}

// ───────────────────────────── Push delivery ─────────────────────────────

export interface PushMessage {
  uid: string;
  token: string;
  title: string;
  body: string;
  link: string;
}

/**
 * Turn new in-app notifications into push messages (cursor in `system/pushCursor`).
 * Returns batches of ≤40 messages; the caller sends each batch in its own Worker run.
 */
export async function collectPushBatches(fs: FirestoreRest, now = Date.now()): Promise<PushMessage[][]> {
  const cursorDoc = await fs.getDoc('system/pushCursor');
  const since = ms(cursorDoc?.data?.lastCreatedAt) || now - 15 * MIN;

  const fresh = await fs.runQuery({
    from: [{ collectionId: 'notifications' }],
    where: { fieldFilter: { field: { fieldPath: 'createdAt' }, op: 'GREATER_THAN', value: ts(since) } },
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'ASCENDING' }],
    limit: 1500,
  });
  if (fresh.length === 0) return [];

  const latest = Math.max(...fresh.map((n) => ms(n.data.createdAt)));
  await fs.setDoc('system/pushCursor', { lastCreatedAt: { __ts: latest } });

  const userIds = Array.from(new Set(fresh.map((n) => n.data.userId).filter(Boolean))) as string[];
  const docs = await fs.batchGet([...userIds.map((u) => `pushTokens/${u}`), ...userIds.map((u) => `users/${u}`)]);

  const messages: PushMessage[] = [];
  for (const n of fresh) {
    const uid = n.data.userId as string;
    const prefs = docs.get(`users/${uid}`)?.data?.preferences;
    if (prefs?.pushNotifications === false) continue;
    if (!notificationAllowed(prefs, n.data)) continue;
    const tokens: string[] = (docs.get(`pushTokens/${uid}`)?.data?.tokens || []).slice(-MAX_TOKENS_PER_USER);
    for (const token of tokens) {
      messages.push({ uid, token, title: n.data.title || 'ClubConnect', body: n.data.message || '', link: n.data.data?.link || '/notifications' });
    }
  }
  const batches: PushMessage[][] = [];
  for (let i = 0; i < messages.length; i += PUSH_BATCH) batches.push(messages.slice(i, i + PUSH_BATCH));
  return batches;
}

/** Send one batch through FCM HTTP v1 and prune dead tokens. */
export async function sendPushBatch(
  env: JobEnv,
  fs: FirestoreRest,
  getFcmToken: () => Promise<string>,
  batch: PushMessage[]
): Promise<{ sent: number; removed: number }> {
  const accessToken = await getFcmToken();
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const dead = new Map<string, string[]>();
  let sent = 0;

  await Promise.all(
    batch.slice(0, PUSH_BATCH).map(async (m) => {
      const res = await fetch(`https://fcm.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/messages:send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: {
            token: m.token,
            notification: { title: m.title.slice(0, 100), body: m.body.slice(0, 240) },
            data: { link: m.link },
            webpush: appUrl ? { fcm_options: { link: `${appUrl}${m.link}` } } : undefined,
          },
        }),
      });
      if (res.ok) {
        sent++;
      } else if (res.status === 404 || res.status === 400) {
        const list = dead.get(m.uid) || [];
        list.push(m.token);
        dead.set(m.uid, list);
      }
    })
  );

  if (dead.size > 0) {
    await fs.commit(Array.from(dead.entries()).map(([uid, tokens]) => W.arrayRemove(fs.name(`pushTokens/${uid}`), 'tokens', tokens)));
  }
  return { sent, removed: Array.from(dead.values()).reduce((a, b) => a + b.length, 0) };
}

// ───────────────────────── Nightly: badges, challenges, leaderboard ─────────────────────────

const DEFAULT_BADGES = [
  { id: 'default_first_event', name: 'First Step', description: 'Attended your first event', type: 'ATTENDANCE_MILESTONE', requiredCount: 1 },
  { id: 'default_5_events', name: 'Regular', description: 'Attended 5 events', type: 'ATTENDANCE_MILESTONE', requiredCount: 5 },
  { id: 'default_10_events', name: 'Enthusiast', description: 'Attended 10 events', type: 'ATTENDANCE_MILESTONE', requiredCount: 10 },
  { id: 'default_25_events', name: 'Campus Legend', description: 'Attended 25 events', type: 'ATTENDANCE_MILESTONE', requiredCount: 25 },
  { id: 'default_3_clubs', name: 'Club Explorer', description: 'Joined 3 clubs', type: 'CLUB_PARTICIPATION', requiredCount: 3 },
  { id: 'default_3_feedback', name: 'Voice Heard', description: 'Gave feedback on 3 events', type: 'FEEDBACK_CONTRIBUTOR', requiredCount: 3 },
];

/** Full rebuild: reads everything. Runs weekly (Sunday) or when there's no stored state. */
export async function runNightlyGamification(fs: FirestoreRest, now = Date.now()) {
  const [students, userBadges, attendance, badgeDefsRaw, feedback, challenges, completionsRaw, events, clubs] = await Promise.all([
    fs.runQuery({
      from: [{ collectionId: 'users' }],
      select: {
        fields: ['profile.firstName', 'profile.lastName', 'photoURL', 'profile.photoUrl', 'privacySettings.showProfileInLeaderboard', 'joinedClubs'].map(
          (fieldPath) => ({ fieldPath })
        ),
      },
      where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'STUDENT' } } },
    }),
    fs.listAll('userBadges', ['userId', 'badgeId', 'clubId']),
    fs.listAll('attendance', ['studentId', 'eventId', 'timestamp']),
    fs.listAll('badges'),
    fs.listAll('feedbackResponses', ['studentId']),
    fs.runQuery({
      from: [{ collectionId: 'engagements' }],
      where: { fieldFilter: { field: { fieldPath: 'type' }, op: 'EQUAL', value: { stringValue: 'CHALLENGE' } } },
    }),
    fs.listAll('challengeCompletions', ['userId']),
    fs.listAll('events', ['type', 'clubId']),
    fs.listAll('clubs', ['memberIds', 'name']),
  ]);

  const writes: any[] = [];

  // Badge definitions (seed defaults on first run)
  let badgeDefs = badgeDefsRaw.map((b) => ({ id: b.id, ...b.data }));
  if (badgeDefs.length === 0) {
    for (const b of DEFAULT_BADGES) {
      const { id, ...data } = b;
      writes.push(W.set(fs.name(`badges/${id}`), { ...data, badgeId: id, iconUrl: '' }));
    }
    badgeDefs = DEFAULT_BADGES.map((b) => ({ ...b }));
  }

  const count = (ids: string[]) => {
    const m: Record<string, number> = {};
    ids.forEach((id) => id && (m[id] = (m[id] || 0) + 1));
    return m;
  };
  const attended = count(attendance.map((a) => a.data.studentId));
  const feedbackGiven = count(feedback.map((f) => f.data.studentId));
  const earned = new Set(userBadges.map((ub) => `${ub.data.userId}|${ub.data.badgeId}`));

  // Badges are awarded by club managers now; the automatic awards below stay off.
  let badgesAwarded = 0;
  if (AUTO_BADGES) for (const s of students) {
    const metrics: Record<string, number> = {
      ATTENDANCE_MILESTONE: attended[s.id] || 0,
      CLUB_PARTICIPATION: (s.data.joinedClubs || []).length,
      FEEDBACK_CONTRIBUTOR: feedbackGiven[s.id] || 0,
    };
    for (const b of badgeDefs as any[]) {
      const value = metrics[b.type];
      if (value === undefined || value < Number(b.requiredCount || 0) || earned.has(`${s.id}|${b.id}`)) continue;
      earned.add(`${s.id}|${b.id}`);
      writes.push(W.set(fs.name(`userBadges/${s.id}_${b.id}`), { userId: s.id, badgeId: b.id, earnedAt: new Date() }));
      writes.push(W.set(fs.name(`notifications/${randomId()}`), notification(s.id, 'BADGE_EARNED', `New badge: ${b.name} 🏅`, b.description || 'Well done!', { link: '/profile' })));
      badgesAwarded++;
    }
  }

  // Challenges: { challengeGoal: { metric: 'EVENTS_ATTENDED', target, eventType?, sameClubOnly? } }
  const eventInfo = new Map(events.map((e) => [e.id, e.data]));
  const clubMembers = new Map(clubs.map((c) => [c.id, new Set<string>(c.data.memberIds || [])]));
  const completed = new Set(completionsRaw.map((c) => c.id));
  let challengesCompleted = 0;
  for (const ch of challenges) {
    const goal = ch.data.challengeGoal;
    if (!goal || ch.data.status === 'CLOSED') continue;
    const start = ms(ch.data.createdAt);
    const end = ms(ch.data.deadline) || Number.MAX_SAFE_INTEGER;
    if (start > now) continue;
    const members = clubMembers.get(ch.data.clubId) || new Set<string>();
    const progress: Record<string, number> = {};
    for (const a of attendance) {
      const uid = a.data.studentId;
      const t = ms(a.data.timestamp);
      if (!members.has(uid) || t < start || t > end) continue;
      const ev = eventInfo.get(a.data.eventId);
      if (goal.eventType && ev?.type !== goal.eventType) continue;
      if (goal.sameClubOnly && ev?.clubId !== ch.data.clubId) continue;
      progress[uid] = (progress[uid] || 0) + 1;
    }
    for (const [uid, value] of Object.entries(progress)) {
      const id = `${ch.id}_${uid}`;
      if (value < Number(goal.target || 0) || completed.has(id)) continue;
      completed.add(id);
      writes.push(W.set(fs.name(`challengeCompletions/${id}`), { engagementId: ch.id, clubId: ch.data.clubId, userId: uid, completedAt: new Date() }));
      writes.push(W.set(fs.name(`notifications/${randomId()}`), notification(uid, 'ANNOUNCEMENT', 'Challenge complete! 🎯', `You completed "${ch.data.title}".`, { link: '/dashboard' })));
      challengesCompleted++;
    }
  }

  // Leaderboard (same format the app reads; includes challenge points)
  // Points count badges awarded by club managers (with a clubId); the old automatic ones don't.
  const badgeIdsByUser = userBadges.filter((ub) => !!ub.data.clubId).map((ub) => ub.data.userId as string);
  const completionUserIds = Array.from(completed).map((id) => id.slice(id.indexOf('_') + 1));
  const ranked = rankRowsWithChallenges(students, badgeIdsByUser, attendance.map((a) => a.data.studentId), completionUserIds);
  const joined = new Map(students.map((s) => [s.id, (s.data.joinedClubs || []).length]));
  const rows: LeaderRow[] = ranked.rows.map((r) => ({ ...r, j: joined.get(r.u) || 0, f: feedbackGiven[r.u] || 0 }));
  writes.push(...leaderboardWrites(fs, rows, ranked.avatars, now));

  await fs.commit(writes);
  void computePointsWithChallenges;
  return { mode: 'full', students: students.length, badgesAwarded, challengesCompleted, shards: Math.max(1, Math.ceil(rows.length / ROWS_PER_SHARD)) };
}

// Leaderboard rows also keep the metrics badges need, so daily runs never re-read history.
export interface LeaderRow {
  u: string; // userId
  n: string; // name
  e: number; // events attended
  b: number; // badges
  c: number; // challenges completed
  j: number; // clubs joined
  f: number; // feedback given
}

const ROWS_PER_SHARD = 2000;

export function sortRows(rows: LeaderRow[]): LeaderRow[] {
  return rows.sort((a, b) => computePointsWithChallenges(b.e, b.b, b.c) - computePointsWithChallenges(a.e, a.b, a.c) || a.n.localeCompare(b.n));
}

function leaderboardWrites(fs: FirestoreRest, rows: LeaderRow[], avatars: Record<string, string>, now: number): any[] {
  sortRows(rows);
  const shards = Math.max(1, Math.ceil(rows.length / ROWS_PER_SHARD));
  const out: any[] = [];
  for (let i = 0; i < shards; i++) {
    out.push(W.set(fs.name(`publicStats/leaderboard_${i}`), { rows: rows.slice(i * ROWS_PER_SHARD, (i + 1) * ROWS_PER_SHARD) }));
  }
  const top = new Set(rows.slice(0, 100).map((r) => r.u));
  const topAvatars: Record<string, string> = {};
  Object.entries(avatars).forEach(([u, url]) => top.has(u) && (topAvatars[u] = url));
  out.push(
    W.set(fs.name('publicStats/leaderboard'), {
      updatedAt: new Date(now),
      lastProcessedAt: new Date(now),
      shardCount: shards,
      totalStudents: rows.length,
      avatars: topAvatars,
    })
  );
  return out;
}

// ───────────────────────────── Certificates ─────────────────────────────

/**
 * Issue participation certificates for events that ended in the last 14 days and haven't been
 * processed yet (`certificatesIssuedAt`). One record per attendee: `certificates/{eventId}_{uid}`.
 * The PDF itself is drawn in the student's browser from the admin's template.
 */
export async function issueCertificates(env: JobEnv, fs: FirestoreRest, now = Date.now(), maxEvents = 6) {
  const ended = await fs.runQuery({
    from: [{ collectionId: 'events' }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          { fieldFilter: { field: { fieldPath: 'endTime' }, op: 'GREATER_THAN', value: ts(now - 14 * 24 * HOUR) } },
          { fieldFilter: { field: { fieldPath: 'endTime' }, op: 'LESS_THAN', value: ts(now) } },
        ],
      },
    },
    limit: 60,
  });
  const todo = ended.filter((e) => !e.data.certificatesIssuedAt && e.data.status !== 'CANCELLED').slice(0, maxEvents);
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  let issued = 0;
  let emailed = 0;

  for (const ev of todo) {
    const att = await fs.runQuery({
      from: [{ collectionId: 'attendance' }],
      where: { fieldFilter: { field: { fieldPath: 'eventId' }, op: 'EQUAL', value: { stringValue: ev.id } } },
      select: { fields: [{ fieldPath: 'studentId' }] },
    });
    const studentIds = Array.from(new Set(att.map((a) => a.data.studentId).filter(Boolean))) as string[];
    const docs = await fs.batchGet([
      ...studentIds.map((id) => `users/${id}`),
      ...studentIds.map((id) => `certificates/${ev.id}_${id}`),
      ...(ev.data.clubId ? [`clubs/${ev.data.clubId}`, `certificateTemplates/club_${ev.data.clubId}`] : []),
    ]);
    const clubName = docs.get(`clubs/${ev.data.clubId}`)?.data?.name || ev.data.clubName || '';
    // A club that designed its own certificate uses it; if its manager turned off auto-issue, they issue by hand.
    const clubTemplate = ev.data.clubId ? docs.get(`certificateTemplates/club_${ev.data.clubId}`)?.data : null;
    if (clubTemplate && clubTemplate.autoIssue === false) {
      // Mark it handled so the nightly scan doesn't keep picking it up; the manager issues from the portal.
      await fs.commit([W.merge(fs.name(`events/${ev.id}`), { certificatesIssuedAt: new Date(), certificatesManual: true })]);
      continue;
    }
    const templateId = clubTemplate ? `club_${ev.data.clubId}` : 'default';

    const writes: any[] = [];
    const newlyIssued: { uid: string; name: string; email: string; prefs: any }[] = [];
    for (const uid of studentIds) {
      if (docs.get(`certificates/${ev.id}_${uid}`)) continue;
      const u = docs.get(`users/${uid}`)?.data || {};
      const name = `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim() || u.email || 'Student';
      writes.push(
        W.set(fs.name(`certificates/${ev.id}_${uid}`), {
          studentId: uid,
          eventId: ev.id,
          studentName: name,
          eventName: ev.data.name || 'Event',
          clubName,
          eventDate: ev.data.startTime || new Date(),
          organizerSignature: clubName,
          templateId,
          verificationCode: randomId(10).toUpperCase(),
          pdfUrl: '',
          generatedAt: new Date(),
        })
      );
      writes.push(
        W.set(
          fs.name(`notifications/${randomId()}`),
          notification(uid, 'ANNOUNCEMENT', 'Your certificate is ready 🎓', `Download your certificate for "${ev.data.name}".`, { link: '/certificates', eventId: ev.id })
        )
      );
      newlyIssued.push({ uid, name, email: u.email, prefs: u.preferences });
    }
    writes.push(W.merge(fs.name(`events/${ev.id}`), { certificatesIssuedAt: new Date() }));
    await fs.commit(writes);
    issued += newlyIssued.length;

    emailed += await sendEmails(
      env,
      fs,
      `Your certificate for ${ev.data.name}`,
      newlyIssued
        .filter((s) => s.email && s.prefs?.emailNotifications !== false && s.prefs?.certificateIssued !== false)
        .map((s) => ({
          email: s.email,
          name: s.name,
          html: emailHtml(s.name, `Thanks for attending <b>${escapeHtml(ev.data.name)}</b>! Your participation certificate is ready.`, `${appUrl}/certificates`, 'Download certificate'),
        }))
    );
  }
  return { events: todo.length, issued, emailed };
}


/**
 * Same rules as src/utils/notificationPrefs.ts: which Settings switch controls a notification.
 * Used so phone pushes respect the student's notification preferences.
 */
export function notificationAllowed(prefs: any, n: any): boolean {
  const type = String(n?.type || '');
  const link = String(n?.data?.link || '');
  const title = String(n?.title || '').toLowerCase();
  let cat: string | null = null;
  if (type === 'EVENT_REMINDER_24H' || type === 'EVENT_REMINDER_1H') cat = 'eventReminders';
  else if (type === 'BADGE_EARNED') cat = 'badgeEarned';
  else if (link === '/admin/venues') cat = 'adminVenueRequests';
  else if (link.startsWith('/officer/approvals') || title.startsWith('approval needed') || title.startsWith('approved: ') || title.startsWith('not approved: ')) cat = 'managerApprovals';
  else if (n?.data?.bookingId) cat = 'managerVenue';
  else if (title === 'new member joined') cat = 'managerMembers';
  else if (link === '/certificates' || title.includes('certificate')) cat = 'certificateIssued';
  else if (type === 'EVENT_CREATED' || (type === 'ANNOUNCEMENT' && (n?.data?.clubId || title.includes('announcement')))) cat = 'clubAnnouncements';
  return !cat || prefs?.[cat] !== false;
}

export { quotePath };

// ───────────────────────────── Seat counts ─────────────────────────────

/**
 * Seats are separate documents (eventSeats), so the registeredCount / waitlistCount shown in
 * event lists are refreshed here every 10 minutes for the 20 soonest events
 * (2 aggregation queries each; the event page itself shows live counts).
 */
export async function refreshEventCounts(fs: FirestoreRest, now = Date.now()) {
  const upcoming = await fs.runQuery({
    from: [{ collectionId: 'events' }],
    where: { fieldFilter: { field: { fieldPath: 'startTime' }, op: 'GREATER_THAN_OR_EQUAL', value: ts(now - 3 * HOUR) } },
    orderBy: [{ field: { fieldPath: 'startTime' }, direction: 'ASCENDING' }],
    select: { fields: ['registeredCount', 'waitlistCount'].map((fieldPath) => ({ fieldPath })) },
    limit: 20,
  });
  const eq = (field: string, v: string) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: v } } });
  const counts = await Promise.all(
    upcoming.map(async (e) => {
      const [seats, waiting] = await Promise.all([
        fs.count({ from: [{ collectionId: 'eventSeats' }], where: eq('eventId', e.id) }),
        fs.count({ from: [{ collectionId: 'eventRegistrations' }], where: { compositeFilter: { op: 'AND', filters: [eq('eventId', e.id), eq('status', 'WAITLISTED')] } } }),
      ]);
      return { e, seats, waiting };
    })
  );
  const writes = counts
    .filter(({ e, seats, waiting }) => Number(e.data.registeredCount || 0) !== seats || Number(e.data.waitlistCount || 0) !== waiting)
    .map(({ e, seats, waiting }) => W.merge(fs.name(`events/${e.id}`), { registeredCount: seats, waitlistCount: waiting }));
  if (writes.length) await fs.commit(writes);
  return { events: upcoming.length, updated: writes.length };
}
