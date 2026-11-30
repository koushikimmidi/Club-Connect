// Run with: node --test test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runNightlyGamification, collectPushBatches, sendEventReminders } from '../src/jobs.ts';

/** Minimal in-memory stand-in for FirestoreRest. */
function fakeFs(collections: Record<string, { id: string; data: any }[]>, queries: ((q: any) => any[] | undefined)[] = []) {
  const committed: any[] = [];
  const setDocs: Record<string, any> = {};
  const fs: any = {
    name: (p: string) => `projects/x/databases/(default)/documents/${p}`,
    listAll: async (c: string) => collections[c] || [],
    runQuery: async (q: any) => {
      for (const h of queries) {
        const r = h(q);
        if (r) return r;
      }
      return collections[q.from[0].collectionId] || [];
    },
    getDoc: async (p: string) => (setDocs[p] ? { id: p, data: setDocs[p] } : null),
    setDoc: async (p: string, d: any) => {
      setDocs[p] = d;
    },
    batchGet: async (paths: string[]) => {
      const m = new Map();
      for (const p of paths) {
        const [c, id] = p.split('/');
        const doc = (collections[c] || []).find((d) => d.id === id);
        m.set(p, doc || null);
      }
      return m;
    },
    commit: async (writes: any[]) => {
      committed.push(...writes);
    },
  };
  return { fs, committed, setDocs };
}

const docPath = (w: any) => (w.update?.name || w.transform?.document || '').split('/documents/')[1];

test('nightly: seeds default badges, awards earned ones, completes challenges, writes leaderboard', async () => {
  const day = 86_400_000;
  const now = 1_800_000_000_000;
  const { fs, committed } = fakeFs({
    users: [
      { id: 'a', data: { profile: { firstName: 'Asha' }, joinedClubs: ['c1', 'c2', 'c3'] } },
      { id: 'b', data: { profile: { firstName: 'Bala' }, joinedClubs: [] } },
    ],
    userBadges: [],
    attendance: [
      { id: '1', data: { studentId: 'a', eventId: 'e1', timestamp: { __ts: now - 2 * day } } },
      { id: '2', data: { studentId: 'a', eventId: 'e2', timestamp: { __ts: now - day } } },
      { id: '3', data: { studentId: 'b', eventId: 'e1', timestamp: { __ts: now - day } } },
    ],
    badges: [],
    feedbackResponses: [],
    engagements: [
      { id: 'ch1', data: { type: 'CHALLENGE', clubId: 'c1', title: 'Attend 2 workshops', createdAt: { __ts: now - 5 * day }, challengeGoal: { metric: 'EVENTS_ATTENDED', target: 2, eventType: 'WORKSHOP' } } },
    ],
    challengeCompletions: [],
    events: [
      { id: 'e1', data: { type: 'WORKSHOP', clubId: 'c1' } },
      { id: 'e2', data: { type: 'WORKSHOP', clubId: 'c1' } },
    ],
    clubs: [{ id: 'c1', data: { memberIds: ['a', 'b'] } }],
  });

  const result = await runNightlyGamification(fs, now);
  const paths = committed.map(docPath);

  assert.ok(paths.includes('badges/default_first_event'), 'default badges seeded');
  // Badges are awarded by club managers now: the nightly job never awards them on its own.
  assert.ok(!paths.some((p: string) => p.startsWith('userBadges/')), 'no automatic badges');
  assert.ok(paths.includes('challengeCompletions/ch1_a'), 'a attended 2 workshops');
  assert.ok(!paths.includes('challengeCompletions/ch1_b'), 'b attended only 1');
  assert.equal(result.challengesCompleted, 1);

  const lb = committed.find((w) => docPath(w) === 'publicStats/leaderboard_0');
  const rows = lb.update.fields.rows.arrayValue.values.map((v: any) => v.mapValue.fields);
  assert.equal(rows[0].u.stringValue, 'a', 'a ranks first');
  assert.equal(rows[0].c.integerValue, '1', 'challenge counted');
});

test('push: new notifications become batched messages, respecting opt-out', async () => {
  const now = 1_800_000_000_000;
  const notes = Array.from({ length: 45 }, (_, i) => ({ id: `n${i}`, data: { userId: i % 2 ? 'u1' : 'u2', title: 'Hi', message: `m${i}`, createdAt: { __ts: now - 1000 + i } } }));
  const { fs, setDocs } = fakeFs({
    notifications: notes,
    pushTokens: [
      { id: 'u1', data: { tokens: ['t1a', 't1b'] } },
      { id: 'u2', data: { tokens: ['t2'] } },
    ],
    users: [
      { id: 'u1', data: { preferences: { pushNotifications: true } } },
      { id: 'u2', data: { preferences: { pushNotifications: false } } },
    ],
  });
  const batches = await collectPushBatches(fs, now);
  const all = batches.flat();
  assert.ok(all.every((m) => m.uid === 'u1'), 'u2 opted out');
  assert.equal(all.length, 22 * 2, '22 notifications for u1 x 2 devices');
  assert.ok(batches.every((b) => b.length <= 40));
  assert.equal(setDocs['system/pushCursor'].lastCreatedAt.__ts, now - 1000 + 44, 'cursor advanced');
});

test('reminders: notify confirmed attendees once and mark the event', async () => {
  const now = 1_800_000_000_000;
  const { fs, committed } = fakeFs(
    {},
    [
      (q) => (q.from[0].collectionId === 'events' && JSON.stringify(q).includes(new Date(now + 23 * 3600000 + 40 * 60000).toISOString())
        ? [{ id: 'e1', data: { name: 'Hackathon', startTime: { __ts: now + 24 * 3600000 }, location: 'Hall A' } }]
        : q.from[0].collectionId === 'events' ? [] : undefined),
      (q) => (q.from[0].collectionId === 'eventRegistrations' ? [{ id: 'r1', data: { studentId: 's1' } }, { id: 'r2', data: { studentId: 's2' } }] : undefined),
    ]
  );
  const r = await sendEventReminders({ FIREBASE_PROJECT_ID: 'x' }, fs, now);
  assert.equal(r.notified, 2);
  const mark = committed.find((w) => docPath(w) === 'events/e1');
  assert.ok(mark.update.fields.remindersSent.mapValue.fields.h24.booleanValue);
  const notifs = committed.filter((w) => docPath(w).startsWith('notifications/'));
  assert.equal(notifs.length, 2);
  assert.equal(notifs[0].update.fields.type.stringValue, 'EVENT_REMINDER_24H');
});

import { runDailyGamification } from '../src/incremental.ts';

test('daily incremental: only new records are read; thresholds crossed today award badges', async () => {
  const now = Date.UTC(2027, 0, 6, 20, 30); // a Wednesday night (not Sunday) in IST terms
  const cursor = now - 86_400_000;
  const meta = { lastProcessedAt: { __ts: cursor }, shardCount: 1, avatars: {} };
  const { fs, committed } = fakeFs(
    {
      'publicStats': [
        { id: 'leaderboard', data: meta },
        { id: 'leaderboard_0', data: { rows: [{ u: 'a', n: 'Asha', e: 4, b: 1, c: 0, j: 1, f: 0 }, { u: 'b', n: 'Bala', e: 0, b: 0, c: 0, j: 0, f: 0 }] } },
      ],
      badges: [{ id: 'default_5_events', data: { name: 'Regular', type: 'ATTENDANCE_MILESTONE', requiredCount: 5 } }],
    },
    [
      (q) => {
        const c = q.from[0].collectionId;
        if (c === 'attendance') return [{ id: 'x', data: { studentId: 'a', eventId: 'e9', timestamp: { __ts: now - 1000 } } }];
        if (c === 'users') return [{ id: 'n', data: { role: 'STUDENT', profile: { firstName: 'New' } } }];
        if (['userBadges', 'memberships', 'feedbackResponses', 'engagements'].includes(c)) return [];
        return undefined;
      },
    ]
  );
  fs.getDoc = async (p: string) => (p === 'publicStats/leaderboard' ? { id: 'leaderboard', data: meta } : null);

  const r: any = await runDailyGamification(fs, now);
  assert.equal(r.mode, 'incremental');
  assert.equal(r.badgesAwarded, 0, 'no automatic badges (club managers award them)');
  const paths = committed.map(docPath);
  assert.ok(!paths.includes('userBadges/a_default_5_events'));
  const rows = committed.find((w) => docPath(w) === 'publicStats/leaderboard_0').update.fields.rows.arrayValue.values.map((v: any) => v.mapValue.fields);
  assert.equal(rows.length, 3, 'new student added');
  const asha = rows.find((x: any) => x.u.stringValue === 'a');
  assert.equal(asha.e.integerValue, '5');
  assert.equal(asha.b.integerValue, '1', 'badge count unchanged: nothing auto-awarded');
});

test('quick points update: +10 per newly marked attendance (any club), only manager badges count, idle runs write nothing', async () => {
  const now = Date.UTC(2027, 0, 10, 10, 0); // a Sunday: quick mode must still not do a full rebuild
  const meta = { lastProcessedAt: { __ts: now - 600_000 }, shardCount: 1, avatars: {} };
  let attendance: any[] = [
    { id: 'e1_a', data: { studentId: 'a', eventId: 'e1', timestamp: { __ts: now - 1000 } } },
    { id: 'e2_a', data: { studentId: 'a', eventId: 'e2', timestamp: { __ts: now - 900 } } },
  ];
  const { fs, committed } = fakeFs(
    { publicStats: [{ id: 'leaderboard_0', data: { rows: [{ u: 'a', n: 'Asha', e: 1, b: 0, c: 0, j: 0, f: 0 }] } }] },
    [
      (q) => {
        const c = q.from[0].collectionId;
        if (c === 'attendance') return attendance;
        if (c === 'userBadges') return [{ id: 'old', data: { userId: 'a' } }, { id: 'bd_a', data: { userId: 'a', clubId: 'c1' } }];
        if (['users', 'memberships', 'feedbackResponses', 'engagements'].includes(c)) return [];
        return undefined;
      },
    ]
  );
  fs.getDoc = async (p: string) => (p === 'publicStats/leaderboard' ? { id: 'leaderboard', data: meta } : null);
  const r: any = await runDailyGamification(fs, now, false, true);
  assert.equal(r.mode, 'quick');
  const row = committed.find((w) => docPath(w) === 'publicStats/leaderboard_0').update.fields.rows.arrayValue.values[0].mapValue.fields;
  assert.equal(row.e.integerValue, '3', 'two new attended events');
  assert.equal(row.b.integerValue, '1', 'only the club-awarded badge counts');

  committed.length = 0;
  attendance = [];
  const fs2 = fakeFs({}, [(q) => (['attendance', 'users', 'userBadges', 'memberships', 'feedbackResponses'].includes(q.from[0].collectionId) ? [] : undefined)]).fs;
  fs2.getDoc = fs.getDoc;
  const idle: any = await runDailyGamification(fs2, now, false, true);
  assert.equal(idle.changed, false);
});

import { runDailyAnalytics, summaryForPrompt } from '../src/analytics.ts';

test('analytics: builds the summary from counts, recent records and current state', async () => {
  const now = Date.UTC(2027, 0, 6, 20, 30);
  const { fs, setDocs } = fakeFs(
    {
      clubs: [{ id: 'c1', data: { name: 'Chess', memberIds: ['a', 'b', 'c'] } }],
      venues: [{ id: 'v1', data: { name: 'Hall A', capacity: 100 } }],
    },
    [
      (q) => {
        const c = q.from[0].collectionId;
        if (c === 'attendance') return [{ id: 'x1', data: { eventId: 'e1', studentId: 'a', timestamp: { __ts: now - 3600000 } } }, { id: 'x2', data: { eventId: 'e1', studentId: 'b', timestamp: { __ts: now - 3600000 } } }];
        if (c === 'events') return [{ id: 'e1', data: { name: 'Opening', clubId: 'c1', type: 'WORKSHOP', startTime: { __ts: now - 7200000 }, endTime: { __ts: now - 3600000 }, capacity: 50, registeredCount: 4 } }];
        if (c === 'bookings') return [{ id: 'b1', data: { venueId: 'v1', status: 'CONFIRMED', startTime: { __ts: now - 2 * 86400000 }, endTime: { __ts: now - 2 * 86400000 + 3 * 3600000 } } }];
        if (c === 'users' && q.select) return [{ id: 'a', data: { profile: { branch: 'CSE' }, lastLogin: { __ts: now - 1000 } } }];
        return [];
      },
    ]
  );
  fs.count = async () => 7;
  const r: any = await runDailyAnalytics(fs, now, true);
  const s = setDocs['analytics/summary'];
  assert.equal(r.mode, 'full');
  assert.equal(s.users.students, 7);
  assert.equal(s.events[0].attended, 2, 'attendance counted for the event');
  assert.equal(s.events[0].registered, 4);
  assert.equal(s.venues[0].bookedHours, 3);
  assert.equal(s.clubs[0].members, 3);
  assert.equal(s.branches.CSE.students, 1);
  assert.equal(s.trend.at(-1).attendance, 2);
  assert.match(summaryForPrompt(s, now), /Opening \(2\)/);
});
