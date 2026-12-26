/**
 * Campus-wide announcements (admin → everyone, a role, or a branch).
 *
 * The announcement itself is ONE document (`announcements/{id}`) that every dashboard reads,
 * instead of 5,000 notification documents (which would use a quarter of the free daily writes).
 * Optional push goes out over several 10-minute runs, 300 devices per page.
 */
import { W } from './firestore.ts';
import type { FirestoreRest } from './firestore.ts';
import type { PushMessage } from './jobs.ts';

const msOf = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);
const PAGE = 300;

/**
 * Publish due announcements and return push messages for this run (≤ maxMessages).
 */
export async function processBroadcasts(fs: FirestoreRest, maxMessages: number, now = Date.now()): Promise<PushMessage[]> {
  const pending = await fs.runQuery({
    from: [{ collectionId: 'announcements' }],
    where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: 'SCHEDULED' }, { stringValue: 'SENDING' }] } } } },
    limit: 5,
  });
  const messages: PushMessage[] = [];

  for (const a of pending) {
    if (messages.length >= maxMessages) break;
    const d = a.data;
    const link = /^\/[A-Za-z0-9/_-]+$/.test(String(d.link || '')) ? String(d.link) : '/dashboard';
    if (d.status === 'SCHEDULED' && msOf(d.sendAt) > now) continue;

    // Publish (visible on dashboards immediately)
    if (d.status === 'SCHEDULED') {
      await fs.commit([W.merge(fs.name(`announcements/${a.id}`), { status: d.push ? 'SENDING' : 'SENT', sentAt: new Date(now), pushCursor: '' })]);
      if (!d.push) continue;
    }

    // Push, one page of device tokens per run
    let cursor = d.status === 'SCHEDULED' ? '' : String(d.pushCursor || '');
    let sentCount = Number(d.pushSent || 0);
    while (messages.length < maxMessages) {
      const page = await fs.listPage('pushTokens', PAGE, cursor, ['tokens']);
      const audience = d.audience || { type: 'all' };
      const users = audience.type === 'all' ? null : await fs.batchGet(page.docs.map((p) => `users/${p.id}`), ['role', 'profile.branch', 'preferences.pushNotifications']);
      for (const t of page.docs) {
        if (users) {
          const u = users.get(`users/${t.id}`)?.data;
          if (!u || u.preferences?.pushNotifications === false) continue;
          if (audience.type === 'role' && u.role !== audience.value) continue;
          if (audience.type === 'branch' && u.profile?.branch !== audience.value) continue;
        }
        for (const token of ((t.data.tokens || []) as string[]).slice(-5)) {
          messages.push({ uid: t.id, token, title: d.title || 'Campus announcement', body: String(d.body || '').slice(0, 200), link });
        }
      }
      sentCount += page.docs.length;
      cursor = page.nextPageToken;
      if (!cursor) break;
    }
    await fs.commit([W.merge(fs.name(`announcements/${a.id}`), { pushCursor: cursor, pushSent: sentCount, status: cursor ? 'SENDING' : 'SENT' })]);
  }
  return messages;
}

/** Free-tier usage for the admin "System health" panel (best effort). */
export async function getUsage(fs: FirestoreRest, projectId: string, getMonitoringToken: () => Promise<string>, now = Date.now()) {
  // Firestore quota day starts at midnight US Pacific (≈ UTC-8; close enough for a gauge).
  const dayStart = Math.floor((now - 8 * 3600_000) / 86_400_000) * 86_400_000 + 8 * 3600_000;
  const metrics: Record<string, number | null> = { reads: null, writes: null, deletes: null };
  let monitoringError = '';
  try {
    const token = await getMonitoringToken();
    const types: Record<string, string> = {
      reads: 'firestore.googleapis.com/document/read_count',
      writes: 'firestore.googleapis.com/document/write_count',
      deletes: 'firestore.googleapis.com/document/delete_count',
    };
    await Promise.all(
      Object.entries(types).map(async ([key, metric]) => {
        const params = new URLSearchParams({
          filter: `metric.type="${metric}"`,
          'interval.startTime': new Date(dayStart).toISOString(),
          'interval.endTime': new Date(now).toISOString(),
          'aggregation.alignmentPeriod': `${Math.max(60, Math.floor((now - dayStart) / 1000))}s`,
          'aggregation.perSeriesAligner': 'ALIGN_SUM',
          'aggregation.crossSeriesReducer': 'REDUCE_SUM',
        });
        const res = await fetch(`https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
        const data: any = await res.json();
        const pts = data.timeSeries?.[0]?.points || [];
        metrics[key] = pts.reduce((sum: number, p: any) => sum + Number(p.value?.int64Value || p.value?.doubleValue || 0), 0);
      })
    );
  } catch (e: any) {
    monitoringError = String(e?.message || e).slice(0, 200);
  }

  const aiDay = new Date(now - 8 * 3600_000).toISOString().slice(0, 10);
  const docs = await fs.batchGet([`aiUsage/${aiDay}`, 'system/emailQuota', 'analytics/summary', 'publicStats/leaderboard', 'system/pushCursor'], [
    'total',
    'day',
    'count',
    'updatedAt',
    'lastCreatedAt',
  ]);
  const emailDoc = docs.get('system/emailQuota')?.data;
  return {
    firestore: { ...metrics, limits: { reads: 50000, writes: 20000, deletes: 20000 }, since: new Date(dayStart).toISOString(), error: monitoringError || undefined },
    ai: { today: Number(docs.get(`aiUsage/${aiDay}`)?.data?.total || 0) },
    email: { today: emailDoc?.day === new Date(now).toISOString().slice(0, 10) ? Number(emailDoc.count || 0) : 0 },
    jobs: {
      analyticsUpdatedAt: msOf(docs.get('analytics/summary')?.data?.updatedAt) || null,
      leaderboardUpdatedAt: msOf(docs.get('publicStats/leaderboard')?.data?.updatedAt) || null,
      lastPushAt: msOf(docs.get('system/pushCursor')?.data?.lastCreatedAt) || null,
    },
  };
}
