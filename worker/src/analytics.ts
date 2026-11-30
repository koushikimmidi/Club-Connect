/**
 * Campus analytics, precomputed nightly into `analytics/summary` (one document the admin
 * dashboard reads: ~1 read instead of tens of thousands).
 *
 * Incremental: running totals are carried forward and only records created since the last run
 * are read. Sunday nights (or the first run) do a full refresh, including per-branch activity.
 */
import { W } from './firestore.ts';
import type { FirestoreRest, FsDoc } from './firestore.ts';
import { changedSince } from './incremental.ts';

const DAY = 86_400_000;
const EVENT_WINDOW_DAYS = 60;
const TREND_DAYS = 90;
const ts = (ms: number) => ({ timestampValue: new Date(ms).toISOString() });
const msOf = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);
const istDate = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
const istDay = (ms: number) => new Date(ms + 5.5 * 3600_000).getUTCDay();

const eq = (field: string, value: any) => ({ fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value } });
const gte = (field: string, ms: number) => ({ fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN_OR_EQUAL', value: ts(ms) } });
const q = (collectionId: string, ...filters: any[]) => ({
  from: [{ collectionId }],
  ...(filters.length === 1 ? { where: filters[0] } : filters.length > 1 ? { where: { compositeFilter: { op: 'AND', filters } } } : {}),
});

export interface DailyPoint {
  date: string;
  newUsers: number;
  attendance: number;
  rsvps: number;
  feedback: number;
  dau: number;
}

export async function runDailyAnalytics(fs: FirestoreRest, now = Date.now(), forceFull = false) {
  const prevDoc = await fs.getDoc('analytics/summary');
  const prev: any = prevDoc?.data || {};
  const cursor = msOf(prev.lastProcessedAt);
  const full = forceFull || !cursor || istDay(now) === 0;
  const from = full ? now - EVENT_WINDOW_DAYS * DAY : cursor;

  // ── headline counts (aggregation queries are cheap) ──
  const [students, officers, admins, clubsCount, dau, wau, mau, eventsTotal] = await Promise.all([
    fs.count(q('users', eq('role', { stringValue: 'STUDENT' }))),
    fs.count(q('users', eq('role', { stringValue: 'CLUB_OFFICER' }))),
    fs.count(q('users', eq('role', { stringValue: 'ADMINISTRATOR' }))),
    fs.count(q('clubs')),
    fs.count(q('users', gte('lastLogin', now - DAY))),
    fs.count(q('users', gte('lastLogin', now - 7 * DAY))),
    fs.count(q('users', gte('lastLogin', now - 30 * DAY))),
    fs.count(q('events')),
  ]);

  // ── changed records ──
  const [newUsers, attendance, rsvps, feedback] = await Promise.all([
    changedSince(fs, 'users', 'createdAt', from, now, ['role', 'profile.branch', 'profile.year', 'createdAt']),
    changedSince(fs, 'attendance', 'timestamp', from, now, ['eventId', 'studentId', 'timestamp']),
    changedSince(fs, 'eventRegistrations', 'registeredAt', from, now, ['eventId', 'status', 'registeredAt']),
    changedSince(fs, 'feedbackResponses', 'submittedAt', from, now, ['formId', 'overallRating', 'submittedAt']),
  ]);

  // ── current state ──
  const [clubs, events, bookings, venues] = await Promise.all([
    fs.listAll('clubs', ['name', 'category', 'memberIds', 'parentClubId']),
    fs.runQuery({
      ...q('events', gte('startTime', now - EVENT_WINDOW_DAYS * DAY)),
      select: { fields: ['name', 'clubId', 'clubName', 'type', 'startTime', 'endTime', 'capacity', 'registeredCount', 'waitlistCount', 'status'].map((fieldPath) => ({ fieldPath })) },
      orderBy: [{ field: { fieldPath: 'startTime' }, direction: 'ASCENDING' }],
      limit: 500,
    }),
    fs.runQuery({
      ...q('bookings', gte('startTime', now - 30 * DAY)),
      select: { fields: ['venueId', 'startTime', 'endTime', 'status'].map((fieldPath) => ({ fieldPath })) },
    }),
    fs.listAll('venues', ['name', 'capacity', 'isAvailable']),
  ]);

  // Feedback → event (via form)
  const formIds = Array.from(new Set(feedback.map((f) => f.data.formId).filter(Boolean)));
  const forms = formIds.length ? await fs.batchGet(formIds.map((id) => `feedbackForms/${id}`), ['eventId']) : new Map<string, FsDoc | null>();

  // ── carry forward running totals ──
  const eventAttendance: Record<string, number> = full ? {} : { ...(prev.eventAttendance || {}) };
  const eventRating: Record<string, { s: number; n: number }> = full ? {} : { ...(prev.eventRating || {}) };
  attendance.forEach((a) => a.data.eventId && (eventAttendance[a.data.eventId] = (eventAttendance[a.data.eventId] || 0) + 1));
  feedback.forEach((f) => {
    const evId = forms.get(`feedbackForms/${f.data.formId}`)?.data?.eventId;
    const r = Number(f.data.overallRating || 0);
    if (!evId || !r) return;
    const cur = eventRating[evId] || { s: 0, n: 0 };
    eventRating[evId] = { s: cur.s + r, n: cur.n + 1 };
  });

  // keep only events still in the window
  const windowIds = new Set(events.map((e) => e.id));
  Object.keys(eventAttendance).forEach((id) => !windowIds.has(id) && delete eventAttendance[id]);
  Object.keys(eventRating).forEach((id) => !windowIds.has(id) && delete eventRating[id]);

  const totals = {
    attendance: (full ? 0 : prev.totals?.attendance || 0) + attendance.length,
    rsvps: (full ? 0 : prev.totals?.rsvps || 0) + rsvps.length,
    feedback: (full ? 0 : prev.totals?.feedback || 0) + feedback.length,
  };
  if (full) {
    // all-time totals via count queries on full nights
    const [attAll, rsvpAll, fbAll] = await Promise.all([
      fs.count(q('attendance')),
      fs.count(q('eventRegistrations')),
      fs.count(q('feedbackResponses')),
    ]);
    totals.attendance = attAll;
    totals.rsvps = rsvpAll;
    totals.feedback = fbAll;
  }

  // ── branch / year breakdown (full refresh weekly, incremental otherwise) ──
  let branches: Record<string, { students: number; active30: number }> = full ? {} : { ...(prev.branches || {}) };
  let years: Record<string, number> = full ? {} : { ...(prev.years || {}) };
  if (full) {
    const allStudents = await fs.runQuery({
      ...q('users', eq('role', { stringValue: 'STUDENT' })),
      select: { fields: ['profile.branch', 'profile.year', 'lastLogin'].map((fieldPath) => ({ fieldPath })) },
    });
    for (const u of allStudents) {
      const b = u.data.profile?.branch || 'Unspecified';
      branches[b] = branches[b] || { students: 0, active30: 0 };
      branches[b].students++;
      if (msOf(u.data.lastLogin) >= now - 30 * DAY) branches[b].active30++;
      const y = String(u.data.profile?.year || 'Unspecified');
      years[y] = (years[y] || 0) + 1;
    }
  } else {
    for (const u of newUsers) {
      if (u.data.role !== 'STUDENT') continue;
      const b = u.data.profile?.branch || 'Unspecified';
      branches[b] = branches[b] || { students: 0, active30: 0 };
      branches[b].students++;
      branches[b].active30++;
      const y = String(u.data.profile?.year || 'Unspecified');
      years[y] = (years[y] || 0) + 1;
    }
  }

  // ── clubs ──
  const weekAgoMembers: Record<string, number> = prev.clubMembersWeekAgo || {};
  const clubList = clubs.map((c) => ({
    clubId: c.id,
    name: c.data.name || 'Club',
    category: c.data.category || '',
    isSubClub: !!c.data.parentClubId,
    members: (c.data.memberIds || []).length,
    membersWeekAgo: weekAgoMembers[c.id] ?? null,
  }));
  const clubMembersWeekAgo = full ? Object.fromEntries(clubList.map((c) => [c.clubId, c.members])) : weekAgoMembers;

  // ── events ──
  const clubName = new Map(clubList.map((c) => [c.clubId, c.name]));
  const eventList = events.map((e) => {
    const rating = eventRating[e.id];
    return {
      eventId: e.id,
      name: e.data.name || 'Event',
      clubId: e.data.clubId || '',
      clubName: clubName.get(e.data.clubId) || e.data.clubName || '',
      type: e.data.type || 'OTHER',
      start: msOf(e.data.startTime),
      end: msOf(e.data.endTime),
      status: e.data.status || 'ACTIVE',
      capacity: Number(e.data.capacity || 0),
      registered: Number(e.data.registeredCount || 0),
      waitlist: Number(e.data.waitlistCount || 0),
      attended: eventAttendance[e.id] || 0,
      ratingAvg: rating && rating.n ? Math.round((rating.s / rating.n) * 10) / 10 : null,
      ratingCount: rating?.n || 0,
    };
  });

  // ── venues: utilisation over the last 30 days (12 bookable hours/day) + heatmap ──
  const heat: number[][] = Array.from({ length: 7 }, () => Array(24).fill(0));
  const bookedHours: Record<string, number> = {};
  for (const b of bookings) {
    if (b.data.status !== 'CONFIRMED') continue;
    const s = msOf(b.data.startTime);
    const e = msOf(b.data.endTime);
    if (!s || !e || e <= s || s > now) continue;
    bookedHours[b.data.venueId] = (bookedHours[b.data.venueId] || 0) + (e - s) / 3600_000;
    for (let t = s; t < e; t += 3600_000) {
      const d = new Date(t + 5.5 * 3600_000);
      heat[d.getUTCDay()][d.getUTCHours()]++;
    }
  }
  const venueList = venues.map((v) => ({
    venueId: v.id,
    name: v.data.name || 'Venue',
    capacity: Number(v.data.capacity || 0),
    bookedHours: Math.round((bookedHours[v.id] || 0) * 10) / 10,
    utilisation: Math.min(100, Math.round(((bookedHours[v.id] || 0) / (30 * 12)) * 100)),
  }));

  // ── engagement distribution from leaderboard rows ──
  const lbMeta = await fs.getDoc('publicStats/leaderboard');
  const shardCount = Number(lbMeta?.data?.shardCount || 0);
  const shardDocs = shardCount ? await fs.batchGet(Array.from({ length: shardCount }, (_, i) => `publicStats/leaderboard_${i}`)) : new Map();
  const dist = { none: 0, one: 0, three: 0, five: 0 }; // 0, 1-2, 3-4, 5+
  for (const d of shardDocs.values()) {
    for (const r of (d?.data?.rows || []) as any[]) {
      const e = Number(r.e || 0);
      if (e === 0) dist.none++;
      else if (e < 3) dist.one++;
      else if (e < 5) dist.three++;
      else dist.five++;
    }
  }

  // ── AI usage, last 7 days ──
  const days = Array.from({ length: 7 }, (_, i) => new Date(now - i * DAY - 8 * 3600_000).toISOString().slice(0, 10));
  const aiDocs = await fs.batchGet(days.map((d) => `aiUsage/${d}`), ['total', 'byRole', 'byFeature']);
  const ai = days
    .map((d) => ({ date: d, total: Number(aiDocs.get(`aiUsage/${d}`)?.data?.total || 0), byRole: aiDocs.get(`aiUsage/${d}`)?.data?.byRole || {}, byFeature: aiDocs.get(`aiUsage/${d}`)?.data?.byFeature || {} }))
    .reverse();

  // ── daily trend ──
  const today = istDate(now);
  // records from the last 24 hours (full runs read 60 days, so filter by time)
  const lastDay = (list: FsDoc[], field: string) => list.filter((d) => msOf(d.data[field]) > now - DAY).length;
  const point: DailyPoint = {
    date: today,
    newUsers: lastDay(newUsers, 'createdAt'),
    attendance: lastDay(attendance, 'timestamp'),
    rsvps: lastDay(rsvps, 'registeredAt'),
    feedback: lastDay(feedback, 'submittedAt'),
    dau,
  };
  const trend: DailyPoint[] = [...((prev.trend || []) as DailyPoint[]).filter((p) => p.date !== today), point].slice(-TREND_DAYS);

  const summary = {
    updatedAt: new Date(now),
    lastProcessedAt: new Date(now),
    mode: full ? 'full' : 'incremental',
    users: { students, officers, admins, dau, wau, mau },
    totals: { ...totals, clubs: clubsCount, events: eventsTotal },
    branches,
    years,
    clubs: clubList,
    clubMembersWeekAgo,
    events: eventList,
    eventAttendance,
    eventRating,
    venues: venueList,
    venueHeatmap: heat.map((row) => ({ h: row })),
    engagement: dist,
    ai,
    trend,
  };
  await fs.setDoc('analytics/summary', summary);
  return { mode: summary.mode, readsUsed: fs.readsUsed, events: eventList.length, clubs: clubList.length };
}

/** Compact text version of the summary for AI prompts (digest, "ask your data"). */
export function summaryForPrompt(s: any, now = Date.now()): string {
  const events = (s.events || []) as any[];
  const past = events.filter((e) => e.end && e.end < now);
  const top = [...past].sort((a, b) => b.attended - a.attended).slice(0, 5);
  const lowShow = past.filter((e) => e.registered >= 10).map((e) => ({ ...e, show: e.attended / Math.max(1, e.registered) })).sort((a, b) => a.show - b.show).slice(0, 3);
  const rated = past.filter((e) => e.ratingAvg !== null);
  const clubs = [...(s.clubs || [])].sort((a: any, b: any) => b.members - a.members);
  return [
    `Users: ${s.users?.students} students, ${s.users?.officers} officers. Active: ${s.users?.dau} today, ${s.users?.wau} this week, ${s.users?.mau} this month.`,
    `Totals: ${s.totals?.events} events, ${s.totals?.attendance} check-ins, ${s.totals?.rsvps} RSVPs, ${s.totals?.feedback} feedback responses, ${s.totals?.clubs} clubs.`,
    `Last 60 days: ${past.length} events held. Top by attendance: ${top.map((e) => `${e.name} (${e.attended})`).join(', ') || 'none'}.`,
    `Lowest show-up rate: ${lowShow.map((e) => `${e.name} ${Math.round(e.show * 100)}%`).join(', ') || 'n/a'}.`,
    `Average rating: ${rated.length ? (rated.reduce((a, e) => a + e.ratingAvg, 0) / rated.length).toFixed(1) : 'n/a'} over ${rated.length} rated events.`,
    `Biggest clubs: ${clubs.slice(0, 5).map((c: any) => `${c.name} (${c.members})`).join(', ')}. Smallest: ${clubs.slice(-3).map((c: any) => `${c.name} (${c.members})`).join(', ')}.`,
    `Engagement: ${s.engagement?.none} students attended 0 events, ${s.engagement?.one} attended 1-2, ${s.engagement?.three} attended 3-4, ${s.engagement?.five} attended 5+.`,
    `Branches: ${Object.entries(s.branches || {}).map(([b, v]: any) => `${b} ${v.students} (${v.active30} active)`).join('; ')}.`,
    `Venues (30-day utilisation): ${(s.venues || []).map((v: any) => `${v.name} ${v.utilisation}%`).join(', ')}.`,
  ].join('\n');
}

export async function buildWeeklyDigest(fs: FirestoreRest, callAI: (prompt: string) => Promise<string>, now = Date.now()) {
  const s = (await fs.getDoc('analytics/summary'))?.data;
  if (!s) return { ok: false, reason: 'No analytics yet' };
  const text = await callAI(
    `You are an analyst for a university clubs platform. Using ONLY these numbers, write a weekly digest for the administrator in markdown:\n` +
      `${summaryForPrompt(s, now)}\n\n` +
      `Sections: "Highlights" (3 bullets), "Watch out" (3 bullets), "Suggested actions" (3 concrete bullets). Under 220 words. Do not invent numbers.`
  );
  await fs.setDoc('analytics/digest', { text, createdAt: new Date(now) });
  const admins = await fs.runQuery({ ...q('users', eq('role', { stringValue: 'ADMINISTRATOR' })), select: { fields: [{ fieldPath: 'role' }] } });
  if (admins.length) {
    await fs.commit(
      admins.slice(0, 20).map((a) =>
        W.set(fs.name(`notifications/digest_${istDate(now)}_${a.id}`), {
          userId: a.id,
          type: 'ANNOUNCEMENT',
          title: 'Your weekly ClubConnect digest',
          message: 'This week’s campus insights are ready.',
          data: { link: '/admin/dashboard?tab=overview' },
          isRead: false,
          createdAt: new Date(now),
          retryCount: 0,
        })
      )
    );
  }
  return { ok: true };
}
