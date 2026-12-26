import { FirestoreRest } from './firestore.ts';

// ───────────────────────────── Catalog ─────────────────────────────

const PAST_EVENTS_WINDOW_MS = 60 * 24 * 60 * 60 * 1000;
const MAX_EVENTS = 400;

/** Build the public catalog JSON (clubs, recent + upcoming events, venues). */
export async function buildCatalog(fs: FirestoreRest): Promise<string> {
  const since = new Date(Date.now() - PAST_EVENTS_WINDOW_MS).toISOString();
  const [clubs, events, venues] = await Promise.all([
    fs.listAll('clubs'),
    fs.runQuery({
      from: [{ collectionId: 'events' }],
      where: {
        fieldFilter: { field: { fieldPath: 'startTime' }, op: 'GREATER_THAN_OR_EQUAL', value: { timestampValue: since } },
      },
      orderBy: [{ field: { fieldPath: 'startTime' }, direction: 'ASCENDING' }],
      limit: MAX_EVENTS,
    }),
    fs.listAll('venues'),
  ]);
  return JSON.stringify({
    clubs: clubs.map((d) => ({ ...d.data, clubId: d.id })),
    events: events.map((d) => ({ ...d.data, eventId: d.id })),
    venues: venues.map((d) => ({ ...d.data, venueId: d.id })),
    generatedAt: Date.now(),
  });
}

// ─────────────────────────── Leaderboard ───────────────────────────
// Same layout/format as src/services/leaderboardService.ts in the web app.

export const POINTS_PER_EVENT = 10;
export const POINTS_PER_BADGE = 50;
const ROWS_PER_SHARD = 2000;

export interface CompactRow {
  u: string;
  n: string;
  e: number;
  b: number;
}

export const computePoints = (e: number, b: number) => e * POINTS_PER_EVENT + b * POINTS_PER_BADGE;

/** Pure ranking step (exported for unit tests). */
export function rankRows(
  students: { id: string; data: any }[],
  badgeUserIds: string[],
  attendanceStudentIds: string[]
): { rows: CompactRow[]; avatars: Record<string, string> } {
  const badges: Record<string, number> = {};
  badgeUserIds.forEach((u) => u && (badges[u] = (badges[u] || 0) + 1));
  const attended: Record<string, number> = {};
  attendanceStudentIds.forEach((u) => u && (attended[u] = (attended[u] || 0) + 1));

  const avatarsAll: Record<string, string> = {};
  const rows: CompactRow[] = students.map(({ id, data }) => {
    const visible = data?.privacySettings?.showProfileInLeaderboard !== false;
    const name = visible
      ? `${data?.profile?.firstName || 'Student'} ${data?.profile?.lastName || ''}`.trim()
      : 'Anonymous student';
    const avatar = visible ? data?.photoURL || data?.profile?.photoUrl : '';
    if (avatar) avatarsAll[id] = avatar;
    return { u: id, n: name.slice(0, 40), e: attended[id] || 0, b: badges[id] || 0 };
  });
  rows.sort((a, b) => computePoints(b.e, b.b) - computePoints(a.e, a.b) || a.n.localeCompare(b.n));

  const avatars: Record<string, string> = {};
  rows.slice(0, 100).forEach((r) => avatarsAll[r.u] && (avatars[r.u] = avatarsAll[r.u]));
  return { rows, avatars };
}

export const POINTS_PER_CHALLENGE = 30;
export const computePointsWithChallenges = (e: number, b: number, c: number) => computePoints(e, b) + c * POINTS_PER_CHALLENGE;

export interface CompactRowC extends CompactRow {
  c: number; // challenges completed
}

/** Ranking including completed challenges (used by the nightly job). */
export function rankRowsWithChallenges(
  students: { id: string; data: any }[],
  badgeUserIds: string[],
  attendanceStudentIds: string[],
  challengeUserIds: string[]
): { rows: CompactRowC[]; avatars: Record<string, string> } {
  const { rows, avatars } = rankRows(students, badgeUserIds, attendanceStudentIds);
  const done: Record<string, number> = {};
  challengeUserIds.forEach((u) => u && (done[u] = (done[u] || 0) + 1));
  const withC: CompactRowC[] = rows.map((r) => ({ ...r, c: done[r.u] || 0 }));
  withC.sort((a, b) => computePointsWithChallenges(b.e, b.b, b.c) - computePointsWithChallenges(a.e, a.b, a.c) || a.n.localeCompare(b.n));
  return { rows: withC, avatars };
}

export async function rebuildLeaderboard(fs: FirestoreRest): Promise<{ totalStudents: number; shards: number }> {
  const [students, userBadges, attendance] = await Promise.all([
    fs.runQuery({
      from: [{ collectionId: 'users' }],
      select: {
        fields: ['profile.firstName', 'profile.lastName', 'photoURL', 'profile.photoUrl', 'privacySettings.showProfileInLeaderboard'].map(
          (fieldPath) => ({ fieldPath })
        ),
      },
      where: { fieldFilter: { field: { fieldPath: 'role' }, op: 'EQUAL', value: { stringValue: 'STUDENT' } } },
    }),
    fs.listAll('userBadges', ['userId']),
    fs.listAll('attendance', ['studentId']),
  ]);

  const { rows, avatars } = rankRows(
    students,
    userBadges.map((d) => d.data.userId),
    attendance.map((d) => d.data.studentId)
  );

  const shards = Math.max(1, Math.ceil(rows.length / ROWS_PER_SHARD));
  for (let i = 0; i < shards; i++) {
    await fs.setDoc(`publicStats/leaderboard_${i}`, { rows: rows.slice(i * ROWS_PER_SHARD, (i + 1) * ROWS_PER_SHARD) });
  }
  await fs.setDoc('publicStats/leaderboard', {
    updatedAt: new Date(),
    shardCount: shards,
    totalStudents: rows.length,
    avatars,
  });
  return { totalStudents: rows.length, shards };
}

// ─────────────────────────────── AI ───────────────────────────────

export type Role = 'STUDENT' | 'CLUB_OFFICER' | 'ADMINISTRATOR';

export function normalizeRole(raw: unknown): Role {
  if (raw === 'ADMINISTRATOR' || raw === 'Admin' || raw === 'admin') return 'ADMINISTRATOR';
  if (raw === 'CLUB_OFFICER') return 'CLUB_OFFICER';
  return 'STUDENT';
}

/**
 * Quota "day" follows Gemini's free-tier reset (midnight US Pacific ≈ 1:30 pm IST).
 * Uses a fixed UTC-8 offset; close enough for a daily counter.
 */
export function quotaDay(now = Date.now()): string {
  return new Date(now - 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function roleLimit(role: Role, env: { AI_LIMIT_STUDENT?: string; AI_LIMIT_OFFICER?: string; AI_LIMIT_ADMIN?: string }): number {
  if (role === 'ADMINISTRATOR') return Number(env.AI_LIMIT_ADMIN || 100);
  if (role === 'CLUB_OFFICER') return Number(env.AI_LIMIT_OFFICER || 40);
  return Number(env.AI_LIMIT_STUDENT || 5);
}

export async function callGemini(apiKey: string, model: string, prompt: string, json: boolean): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 1500, ...(json ? { responseMimeType: 'application/json' } : {}) },
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini error ${res.status}`;
    const err = new Error(msg) as Error & { status?: number };
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  return parts.map((p: any) => p.text || '').join('');
}

// ───────────────────────────── Uploads ─────────────────────────────

/** forms/{formId}/{uid}: files someone uploaded as an answer. forms/{formId}/media: pictures in the form itself. */
export const FORM_FOLDER = /^forms\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/;

/** Folders a user may upload into. Officers/admins may upload club files. */
export function isAllowedUploadFolder(folder: string, uid: string, role: Role): boolean {
  if (!/^[A-Za-z0-9_\-/]{1,120}$/.test(folder) || folder.includes('..')) return false;
  if (folder === `users/${uid}`) return true;
  const isStaff = role === 'CLUB_OFFICER' || role === 'ADMINISTRATOR';
  // Forms: admins add pictures to the questions; people answering upload into their own folder.
  const form = FORM_FOLDER.exec(folder);
  if (form) return role === 'ADMINISTRATOR' ? form[2] === 'media' : form[2] === uid;
  // An admin's own files about a club (Admin → Documents): admins only.
  if (/^clubs\/[A-Za-z0-9_-]+\/admin$/.test(folder)) return role === 'ADMINISTRATOR';
  // club logo, club gallery, private officer documents, and per-event photo galleries
  if (isStaff && /^clubs\/[A-Za-z0-9_-]+(\/gallery|\/private|\/chat|\/badges|\/quiz|\/events\/[A-Za-z0-9_-]+)?$/.test(folder)) return true;
  if (isStaff && /^club-documents\/[A-Za-z0-9_-]+$/.test(folder)) return true;
  return false;
}

async function sha1Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Cloudinary signed-upload parameters.
 * Signature = SHA-1 of the alphabetically sorted params joined as k=v&k=v, followed by the API secret.
 */
export async function signCloudinaryUpload(
  params: Record<string, string>,
  apiSecret: string
): Promise<string> {
  const toSign = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return sha1Hex(toSign + apiSecret);
}

// ─────────────────────────── Check-in ───────────────────────────
// Same algorithm as src/services/checkInService.ts in the web app.

export const CHECKIN_WINDOW_MS = 30_000;

export interface ParsedCheckInToken {
  eventId: string;
  window: number;
  signature: string;
}

export function parseCheckInToken(token: string): ParsedCheckInToken | null {
  const m = /^CC2\.([A-Za-z0-9_-]+)\.(\d+)\.([0-9a-f]{20})$/.exec((token || '').trim());
  if (!m) return null;
  return { eventId: m[1], window: Number(m[2]), signature: m[3] };
}

export async function signCheckInWindow(secret: string, eventId: string, window: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${eventId}.${window}`));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 20);
}

/**
 * Valid if the signature matches and the code is from the current or previous 30-second
 * window (so a code shown on screen stays valid for 30–60 seconds).
 */
export async function verifyCheckInToken(
  parsed: ParsedCheckInToken,
  secret: string,
  now = Date.now()
): Promise<'ok' | 'expired' | 'invalid'> {
  const current = Math.floor(now / CHECKIN_WINDOW_MS);
  const expected = await signCheckInWindow(secret, parsed.eventId, parsed.window);
  // constant-time-ish comparison
  let diff = expected.length ^ parsed.signature.length;
  for (let i = 0; i < Math.min(expected.length, parsed.signature.length); i++) {
    diff |= expected.charCodeAt(i) ^ parsed.signature.charCodeAt(i);
  }
  if (diff !== 0) return 'invalid';
  if (parsed.window > current + 1 || parsed.window < current - 1) return 'expired';
  return 'ok';
}

// ─────────────────────────── File downloads ───────────────────────────

export interface CloudinaryAsset { cloud: string; resourceType: 'image' | 'raw' | 'video'; publicId: string; format: string; folder: string }

/** Parse a Cloudinary delivery URL: https://res.cloudinary.com/{cloud}/{type}/upload/[v123/]{publicId}[.ext] */
export function parseCloudinaryUrl(url: string): CloudinaryAsset | null {
  if (!url || url.length > 2048) return null;
  const m = /^https:\/\/res\.cloudinary\.com\/([a-z0-9_-]+)\/(image|raw|video)\/upload\/(?:[^/,]*,[^/]*\/)?(?:v\d+\/)?([^?#]+)$/i.exec(url);
  if (!m) return null;
  const [, cloud, resourceType, rest] = m;
  const path = decodeURIComponent(rest);
  if (path.includes('..')) return null;
  const dot = path.lastIndexOf('.');
  const ext = dot > path.lastIndexOf('/') ? path.slice(dot + 1).toLowerCase() : '';
  // Raw files keep their extension in the public id; images/videos don't.
  const publicId = resourceType === 'raw' || !ext ? path : path.slice(0, dot);
  return { cloud, resourceType: resourceType as CloudinaryAsset['resourceType'], publicId, format: resourceType === 'raw' ? '' : ext, folder: path.slice(0, path.lastIndexOf('/')) };
}

/** Who may open a file: anyone signed in, except officer-only private club documents and files in people's form answers. */
export function canOpenFolder(folder: string, uid: string, role: Role): boolean {
  const form = FORM_FOLDER.exec(folder);
  if (form) return role === 'ADMINISTRATOR' || form[2] === uid || form[2] === 'media';
  if (/^clubs\/[A-Za-z0-9_-]+\/private$/.test(folder)) return role === 'CLUB_OFFICER' || role === 'ADMINISTRATOR';
  if (/^clubs\/[A-Za-z0-9_-]+\/admin$/.test(folder)) return role === 'ADMINISTRATOR';
  return true;
}

/**
 * Signed, short-lived download link (Cloudinary "download" API). Works even when the account blocks public
 * delivery of PDF/ZIP files, which free Cloudinary accounts do by default.
 */
export async function signedDownloadUrl(asset: CloudinaryAsset, apiKey: string, apiSecret: string, nowSec: number): Promise<string> {
  const params: Record<string, string> = {
    public_id: asset.publicId,
    timestamp: String(nowSec),
    expires_at: String(nowSec + 3600),
    type: 'upload',
    ...(asset.format ? { format: asset.format } : {}),
  };
  const signature = await signCloudinaryUpload(params, apiSecret);
  const qs = new URLSearchParams({ ...params, api_key: apiKey, signature });
  return `https://api.cloudinary.com/v1_1/${asset.cloud}/${asset.resourceType}/download?${qs.toString()}`;
}

// ─────────────────────────── Large files (split uploads) ───────────────────────────
// Cloudinary's free plan refuses single files over 10 MB. Bigger documents are uploaded as several raw
// "parts" plus a small JSON manifest (`<name>.ccparts.json`); the manifest URL is what gets stored. When
// someone opens it, the Worker streams the parts back-to-back as one file.

export const MANIFEST_SUFFIX = '.ccparts.json';
export const MAX_SPLIT_PARTS = 15;

export interface PartsManifest {
  name: string;
  type: string;
  size: number;
  parts: string[];
}

export const isManifest = (asset: CloudinaryAsset) => asset.resourceType === 'raw' && asset.publicId.endsWith(MANIFEST_SUFFIX);

/** Checks a manifest: every part must be a raw file of the same cloud, in the same folder as the manifest. */
export function validateManifest(m: any, manifest: CloudinaryAsset): PartsManifest | null {
  if (!m || typeof m !== 'object' || !Array.isArray(m.parts) || m.parts.length < 1 || m.parts.length > MAX_SPLIT_PARTS) return null;
  for (const p of m.parts) {
    const a = parseCloudinaryUrl(String(p));
    if (!a || a.cloud !== manifest.cloud || a.resourceType !== 'raw' || a.folder !== manifest.folder) return null;
  }
  const name = String(m.name || 'file').replace(/["\\r\n]/g, '').slice(0, 150) || 'file';
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(String(m.type || '')) ? String(m.type) : 'application/octet-stream';
  const size = Number.isFinite(Number(m.size)) && Number(m.size) > 0 ? Math.floor(Number(m.size)) : 0;
  return { name, type, size, parts: m.parts.map(String) };
}

async function hmacHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Short-lived link token for streaming a split file (the browser opens it in a new tab, so no auth header). */
export const signStreamToken = (url: string, exp: number, secret: string) => hmacHex(`stream|${url}|${exp}`, secret);

export async function verifyStreamToken(url: string, exp: number, sig: string, secret: string, nowSec: number): Promise<boolean> {
  if (!url || !Number.isFinite(exp) || exp < nowSec || exp > nowSec + 7200 || !/^[0-9a-f]{64}$/.test(sig || '')) return false;
  const want = await signStreamToken(url, exp, secret);
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}
