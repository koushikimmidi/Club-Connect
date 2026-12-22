// Run with: node --test test/*.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sendAdminMorningBrief, briefText } from '../src/adminBrief.ts';

/** 12 Dec 2026, given as IST wall-clock time. */
const ist = (h: number, m = 0) => Date.UTC(2026, 11, 12, h, m) - 5.5 * 3600_000;

function fakeFs(events: any[], admins: any[]) {
  const docs: Record<string, any> = {};
  const commits: any[][] = [];
  const queries: any[] = [];
  const fs: any = {
    name: (p: string) => p,
    getDoc: async (p: string) => (docs[p] ? { id: p, data: docs[p] } : null),
    setDoc: async (p: string, d: any) => { docs[p] = d; },
    commit: async (w: any[]) => { commits.push(w); },
    runQuery: async (q: any) => {
      queries.push(q);
      return q.from[0].collectionId === 'events' ? events : admins;
    },
  };
  return { fs, docs, commits, queries };
}

const ev = (name: string, h: number, m: number, endH: number, extra: any = {}) => ({
  id: name, data: { name, clubName: 'Saptaswara', startTime: { __ts: ist(h, m) }, endTime: { __ts: ist(endH) }, status: 'ACTIVE', ...extra },
});

test('does nothing before 7 am IST', async () => {
  const { fs, commits } = fakeFs([ev('A', 9, 0, 12)], [{ id: 'a1', data: {} }]);
  const r = await sendAdminMorningBrief(fs, ist(6, 50));
  assert.equal(r.skipped, 'too early');
  assert.equal(commits.length, 0);
});

test('sends one notification per active admin, once a day', async () => {
  const { fs, commits, docs, queries } = fakeFs(
    [ev('Saptaswara Activity', 9, 0, 12), ev('Pen Panthers', 13, 0, 16), ev('Gone', 10, 0, 11, { status: 'CANCELLED' })],
    [{ id: 'a1', data: {} }, { id: 'a2', data: { disabled: true } }],
  );
  const r = await sendAdminMorningBrief(fs, ist(7, 5));
  assert.deepEqual(r, { sent: 1, events: 2 });
  const w = commits[0][0];
  assert.match(JSON.stringify(w), /brief_2026-12-12_a1/);
  assert.match(JSON.stringify(w), /Today on campus: 2 events/);
  assert.equal(docs['analytics/adminBrief'].date, '2026-12-12');

  // The window is today in IST: 00:00 IST → 24:00 IST.
  const f = queries[0].where.compositeFilter.filters;
  assert.equal(f[0].fieldFilter.value.timestampValue, new Date(ist(0)).toISOString());

  const again = await sendAdminMorningBrief(fs, ist(7, 15));
  assert.equal(again.skipped, 'already sent today');
  assert.equal(commits.length, 1);
});

test('sends nothing on a day without events', async () => {
  const { fs, commits } = fakeFs([], [{ id: 'a1', data: {} }]);
  const r = await sendAdminMorningBrief(fs, ist(8));
  assert.deepEqual(r, { sent: 0, events: 0 });
  assert.equal(commits.length, 0);
});

test('lists events in time order with times and clubs', () => {
  const { title, message } = briefText([
    { name: 'Pen Panthers', clubName: 'Saptaswara', start: ist(13), end: ist(16, 40) },
    { name: 'Saptaswara Activity', clubName: 'Saptaswara', start: ist(9), end: ist(12, 30) },
  ]);
  assert.equal(title, 'Today on campus: 2 events');
  assert.ok(message.indexOf('Saptaswara Activity') < message.indexOf('Pen Panthers'));
  assert.match(message, /9:00\s?am–12:30\s?pm Saptaswara Activity \(Saptaswara\)/i);
});
