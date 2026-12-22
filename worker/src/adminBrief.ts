import { W } from './firestore.ts';
import type { FirestoreRest } from './firestore.ts';

/**
 * Morning briefing for administrators: once a day, on the first scheduled run after 07:00 IST, every
 * admin gets one in-app (and push) notification listing the events that start today.
 * Nothing is sent on days with no events.
 */
const IST = 5.5 * 3600_000;
const DAY = 24 * 3600_000;
export const BRIEF_HOUR_IST = 7;

const istDate = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
const istHour = (ms: number) => new Date(ms + IST).getUTCHours();
/** UTC millis of 00:00 IST on the IST day containing `ms`. */
const istMidnight = (ms: number) => Math.floor((ms + IST) / DAY) * DAY - IST;
const ts = (ms: number) => ({ timestampValue: new Date(ms).toISOString() });
const millis = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);
const clock = (ms: number) => new Date(ms).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });

export interface BriefEvent { name: string; clubName?: string; start: number; end: number; location?: string }

/** The notification text (kept short enough for a phone notification). */
export function briefText(events: BriefEvent[]): { title: string; message: string } {
  const sorted = [...events].sort((a, b) => a.start - b.start);
  const title = `Today on campus: ${sorted.length} event${sorted.length === 1 ? '' : 's'}`;
  const lines = sorted.slice(0, 6).map((e) => `${clock(e.start)}–${clock(e.end)} ${e.name}${e.clubName ? ` (${e.clubName})` : ''}`);
  const more = sorted.length > 6 ? ` …and ${sorted.length - 6} more.` : '';
  return { title, message: lines.join(' · ') + more };
}

export async function sendAdminMorningBrief(fs: FirestoreRest, now = Date.now()): Promise<{ sent: number; events: number; skipped?: string }> {
  if (istHour(now) < BRIEF_HOUR_IST) return { sent: 0, events: 0, skipped: 'too early' };
  const today = istDate(now);
  const marker = await fs.getDoc('analytics/adminBrief');
  if (marker?.data?.date === today) return { sent: 0, events: 0, skipped: 'already sent today' };

  const from = istMidnight(now);
  const rows = await fs.runQuery({
    from: [{ collectionId: 'events' }],
    where: {
      compositeFilter: {
        op: 'AND',
        filters: [
          { fieldFilter: { field: { fieldPath: 'startTime' }, op: 'GREATER_THAN_OR_EQUAL', value: ts(from) } },
          { fieldFilter: { field: { fieldPath: 'startTime' }, op: 'LESS_THAN', value: ts(from + DAY) } },
        ],
      },
    },
    orderBy: [{ field: { fieldPath: 'startTime' }, direction: 'ASCENDING' }],
    limit: 50,
  });
  const events: BriefEvent[] = rows
    .filter((r) => r.data.status !== 'CANCELLED')
    .map((r) => ({ name: String(r.data.name || 'Event'), clubName: r.data.clubName, start: millis(r.data.startTime), end: millis(r.data.endTime) || millis(r.data.startTime), location: r.data.location }));

  // Mark the day first so a slow or failed run can't send twice.
  await fs.setDoc('analytics/adminBrief', { date: today, events: events.length, at: new Date(now) });
  if (!events.length) return { sent: 0, events: 0 };

  const admins = (await fs.runQuery({
    from: [{ collectionId: 'users' }],
    where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'ADMINISTRATOR' } } },
    select: { fields: [{ fieldPath: 'role' }, { fieldPath: 'disabled' }] },
    limit: 50,
  })).filter((a) => !a.data.disabled);
  if (!admins.length) return { sent: 0, events: events.length };

  const { title, message } = briefText(events);
  // A fixed id per admin per day: even a repeated run overwrites instead of adding a second one.
  await fs.commit(admins.map((a) =>
    W.set(fs.name(`notifications/brief_${today}_${a.id}`), {
      userId: a.id,
      type: 'ANNOUNCEMENT',
      title,
      message,
      data: { link: '/admin/events' },
      isRead: false,
      createdAt: new Date(now),
      retryCount: 0,
    })
  ));
  return { sent: admins.length, events: events.length };
}
