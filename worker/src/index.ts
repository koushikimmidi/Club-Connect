/**
 * ClubConnect Worker — the free server side (Cloudflare Workers free plan).
 *
 *   GET  /health                 liveness check
 *   GET  /catalog                cached public catalog (signed-in users)
 *   POST /catalog/refresh        rebuild catalog now (officers/admins, max once a minute)
 *   POST /ai                     Gemini proxy with per-role daily quotas
 *   POST /upload/sign            Cloudinary signed-upload parameters
 *   POST /files/open             short-lived signed link to open an uploaded file (PDFs etc.)
 *   GET  /files/stream           joins a big file that was uploaded in parts (signed link from /files/open)
 *   POST /forms/summary          everyone's answers to a form, added up without names (admins: reset)
 *   POST /leaderboard/rebuild    rebuild leaderboard now (admins)
 *   POST /attendance/checkin     student self check-in with a rotating signed QR code
 *   POST /admin/run              admins: run a scheduled job now
 *   POST /admin/usage            admins: free-tier usage
 *   POST /internal/*             scheduled jobs (X-Internal-Key)
 *
 * Cron: "* /10 * * * *" catalog + reminders + push · "30 20 * * *" badges, challenges,
 *       leaderboard, analytics, certificates (02:00 IST) · "0 3 * * 1" weekly AI digest
 */
import { sendAdminMorningBrief } from './adminBrief.ts';
import { AuthError, requireUser, VerifiedUser } from './auth.ts';
import { FirestoreRest, W, quotePath } from './firestore.ts';
import { collectPushBatches, emailHtml, escapeHtml, issueCertificates, refreshEventCounts, sendEmails, sendEventReminders, sendPushBatch } from './jobs.ts';
import type { PushMessage } from './jobs.ts';
import { runDailyGamification } from './incremental.ts';
import { buildWeeklyDigest, runDailyAnalytics } from './analytics.ts';
import { getUsage, processBroadcasts } from './broadcast.ts';
import { COUNTS_PER_RUN, FormSummaryError, buildFormSummary, countCodes, formTakesFiles } from './forms.ts';
import type { FormSummary } from './forms.ts';
import { getAccessToken, parseServiceAccount } from './google.ts';
import {
  buildCatalog,
  callGemini,
  isAllowedUploadFolder,
  normalizeRole,
  parseCheckInToken,
  quotaDay,
  verifyCheckInToken,
  Role,
  roleLimit,
  signCloudinaryUpload,
  parseCloudinaryUrl,
  canOpenFolder,
  FORM_FOLDER,
  signedDownloadUrl,
  isManifest,
  MANIFEST_SUFFIX,
  signStreamToken,
  validateManifest,
  verifyStreamToken,
} from './features.ts';

export interface Env {
  CACHE: KVNamespace;
  FIREBASE_PROJECT_ID: string;
  ALLOWED_ORIGINS?: string;
  GEMINI_MODEL?: string;
  AI_LIMIT_STUDENT?: string;
  AI_LIMIT_OFFICER?: string;
  AI_LIMIT_ADMIN?: string;
  AI_GLOBAL_DAILY_LIMIT?: string;
  CLOUDINARY_CLOUD_NAME?: string;
  APP_URL?: string;
  EMAIL_FROM?: string;
  EMAIL_FROM_NAME?: string;
  EMAIL_DAILY_LIMIT?: string;
  /** Service binding to this same Worker, so each scheduled job runs with its own limits. */
  SELF?: Fetcher;
  // secrets (wrangler secret put ...)
  FIREBASE_SERVICE_ACCOUNT: string;
  GEMINI_API_KEY?: string;
  CLOUDINARY_API_KEY?: string;
  CLOUDINARY_API_SECRET?: string;
  BREVO_API_KEY?: string;
  /** Random string protecting /internal/* routes. */
  INTERNAL_KEY?: string;
}

const CATALOG_KEY = 'catalog:v1';
const CATALOG_CACHE_URL = 'https://clubconnect-cache.internal/catalog';
const CATALOG_EDGE_TTL = 300; // seconds in Cloudflare's free edge cache
const MAX_PROMPT_CHARS = 8000;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// ─────────────────────────── helpers ───────────────────────────

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGINS || 'http://localhost:5173,http://localhost:5174')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const allowOrigin = allowed.includes('*') ? '*' : allowed.includes(origin) ? origin : allowed[0] || '';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...extra },
  });
}

function firestore(env: Env): FirestoreRest {
  const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  return new FirestoreRest(env.FIREBASE_PROJECT_ID, () =>
    getAccessToken(sa, ['https://www.googleapis.com/auth/datastore'])
  );
}

// Admin settings (config/app), cached per isolate for 5 minutes.
let configCache: { at: number; data: any } | null = null;
async function getAppConfig(env: Env): Promise<any> {
  if (configCache && Date.now() - configCache.at < 5 * 60 * 1000) return configCache.data;
  const doc = await firestore(env).getDoc('config/app').catch(() => null);
  configCache = { at: Date.now(), data: doc?.data || {} };
  return configCache.data;
}

// Role lookups are cached per isolate for 10 minutes (no KV writes: free KV allows 1k writes/day).
const roleCache = new Map<string, { role: Role; at: number }>();
async function getRole(env: Env, uid: string): Promise<Role> {
  const hit = roleCache.get(uid);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.role;
  const doc = await firestore(env).getDoc(`users/${uid}`, ['role']);
  const role = normalizeRole(doc?.data?.role);
  roleCache.set(uid, { role, at: Date.now() });
  return role;
}

async function readBody(request: Request): Promise<any> {
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, 'Invalid JSON body');
  }
}

// ─────────────────────────── catalog ───────────────────────────

async function refreshCatalog(env: Env): Promise<string> {
  const body = await buildCatalog(firestore(env));
  await env.CACHE.put(CATALOG_KEY, body);
  await caches.default.delete(CATALOG_CACHE_URL);
  return body;
}

async function handleCatalog(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  await requireUser(request, env.FIREBASE_PROJECT_ID);
  // 1) free edge cache  2) KV  3) build from Firestore
  const cached = await caches.default.match(CATALOG_CACHE_URL);
  if (cached) return new Response(cached.body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });

  let body = await env.CACHE.get(CATALOG_KEY);
  if (!body) body = await refreshCatalog(env);

  ctx.waitUntil(
    caches.default.put(
      CATALOG_CACHE_URL,
      new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `max-age=${CATALOG_EDGE_TTL}` } })
    )
  );
  return new Response(body, { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

async function handleCatalogRefresh(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const role = await getRole(env, user.uid);
  if (role === 'STUDENT') throw new HttpError(403, 'Only officers and admins can refresh the catalog');
  const last = Number((await env.CACHE.get('catalog:lastManualRefresh')) || 0);
  if (Date.now() - last < 60_000) throw new HttpError(429, 'Catalog was refreshed less than a minute ago');
  await env.CACHE.put('catalog:lastManualRefresh', String(Date.now()), { expirationTtl: 3600 });
  await refreshCatalog(env);
  return json({ ok: true });
}

// ─────────────────────── emails for invitations & venue decisions ───────────────────────

const ROLE_LABEL: Record<string, string> = { VICE_PRESIDENT: 'Vice President', SECRETARY: 'Secretary', TREASURER: 'Treasurer', MEMBER: 'Member', PRESIDENT: 'President' };

/** Club leader: email a pending role invitation with Accept / Decline links (the links open the app's invite page). */
async function handleInviteEmail(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const inviteId = String(body?.inviteId || '');
  if (!/^[A-Za-z0-9_-]{3,200}$/.test(inviteId)) throw new HttpError(400, 'Invalid invite');
  const fs = firestore(env);
  const inv = await fs.getDoc(`clubInvites/${inviteId}`);
  if (!inv) throw new HttpError(404, 'Invitation not found');
  const role = await getRole(env, user.uid);
  if (inv.data.invitedBy !== user.uid && role !== 'ADMINISTRATOR') throw new HttpError(403, 'Only the person who sent this invitation can email it');
  if (inv.data.status !== 'PENDING') throw new HttpError(409, 'This invitation is no longer pending');
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM) return json({ sent: false, reason: 'Email is not set up yet (Brevo). The student can still respond from their notifications.' });

  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const link = `${appUrl}/invites/${encodeURIComponent(inviteId)}`;
  const roleLabel = ROLE_LABEL[inv.data.role] || inv.data.role;
  const html = emailHtml(
    inv.data.studentName || 'there',
    `<b>${escapeHtml(inv.data.invitedByName || 'A club leader')}</b> invited you to be <b>${escapeHtml(roleLabel)}</b> of <b>${escapeHtml(inv.data.clubName || 'a club')}</b> on ClubConnect.<br><br>
     <a href="${link}?action=accept" style="background:#1fa89f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;margin-right:8px">Accept</a>
     <a href="${link}?action=decline" style="background:#e5484d;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Decline</a><br><br>
     You'll be asked to sign in with this email address (${escapeHtml(inv.data.studentEmail || '')}) to confirm. Nobody else can use these links.`,
    link,
    'Open invitation'
  );
  const sent = await sendEmails(env, fs, `Invitation: ${roleLabel} of ${inv.data.clubName}`, [{ email: inv.data.studentEmail, name: inv.data.studentName || '', html }]);
  if (sent > 0) await fs.commit([W.merge(fs.name(`clubInvites/${inviteId}`), { emailSentAt: new Date() })]);
  return json({ sent: sent > 0, reason: sent > 0 ? undefined : 'Email could not be sent (daily limit reached or email turned off in Settings).' });
}

/** Admin: email the club about an approved / rejected venue request. */
async function handleBookingNotify(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
  const body = await readBody(request);
  const bookingId = String(body?.bookingId || '');
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(bookingId)) throw new HttpError(400, 'Invalid booking');
  const fs = firestore(env);
  const b = await fs.getDoc(`bookings/${bookingId}`);
  if (!b) throw new HttpError(404, 'Booking not found');
  if (!['CONFIRMED', 'REJECTED'].includes(b.data.status)) throw new HttpError(409, 'Booking has not been decided');
  if (!b.data.requestedBy) return json({ sent: false, reason: 'No requester' });
  const [u, v] = await Promise.all([fs.getDoc(`users/${b.data.requestedBy}`, ['email', 'profile.firstName', 'preferences']), fs.getDoc(`venues/${b.data.venueId}`, ['name'])]);
  if (!u?.data?.email || u.data.preferences?.emailNotifications === false) return json({ sent: false, reason: 'Requester has no email or turned emails off' });
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM) return json({ sent: false, reason: 'Email is not set up yet (Brevo).' });
  const approved = b.data.status === 'CONFIRMED';
  const when = b.data.startTime ? new Date(b.data.startTime).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '';
  const what = `${escapeHtml(b.data.title || 'your booking')} at ${escapeHtml(v?.data?.name || 'the venue')}${when ? `, ${escapeHtml(when)}` : ''}`;
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const html = emailHtml(
    u.data.profile?.firstName || 'there',
    approved
      ? `Your request has been accepted successfully.<br><br>Venue confirmed: ${what}.`
      : `Your venue request for ${what} was declined${b.data.reviewNote ? `: ${escapeHtml(b.data.reviewNote)}` : '.'} You can request another venue or time.`,
    `${appUrl}/officer/create-content?tab=club`,
    'View request'
  );
  const sent = await sendEmails(env, fs, approved ? 'Your request has been accepted successfully' : 'Venue request declined', [{ email: u.data.email, name: u.data.profile?.firstName || '', html }]);
  return json({ sent: sent > 0 });
}

/** Officer: email the club President about a new approval request (event / engagement / venue). */
async function handleApprovalEmail(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const approvalId = String(body?.approvalId || '');
  if (!/^[A-Za-z0-9_-]{3,100}$/.test(approvalId)) throw new HttpError(400, 'Invalid request');
  const fs = firestore(env);
  const a = await fs.getDoc(`clubApprovals/${approvalId}`);
  if (!a) throw new HttpError(404, 'Request not found');
  if (a.data.requestedBy !== user.uid) throw new HttpError(403, 'Only the requester can send this email');
  if (a.data.status !== 'PENDING') return json({ sent: false, reason: 'Already decided' });
  const club = await fs.getDoc(`clubs/${a.data.clubId}`, ['managerId', 'memberRoles', 'name']);
  const roles = (club?.data?.memberRoles || {}) as Record<string, string>;
  const presidentId = club?.data?.managerId || Object.keys(roles).find((k) => roles[k] === 'PRESIDENT');
  if (!presidentId) return json({ sent: false, reason: 'No President' });
  const p = await fs.getDoc(`users/${presidentId}`, ['email', 'profile.firstName', 'preferences']);
  if (!p?.data?.email || p.data.preferences?.emailNotifications === false) return json({ sent: false, reason: 'President has no email or turned emails off' });
  if (!env.BREVO_API_KEY || !env.EMAIL_FROM) return json({ sent: false, reason: 'Email is not set up yet (Brevo).' });
  const appUrl = (env.APP_URL || '').replace(/\/$/, '');
  const kind = ({ EVENT: 'event', ENGAGEMENT: 'engagement', VENUE: 'venue booking' } as Record<string, string>)[a.data.type] || 'request';
  const details = ((a.data.details || []) as string[]).map((d) => `<li>${escapeHtml(d)}</li>`).join('');
  const html = emailHtml(
    p.data.profile?.firstName || 'there',
    `<b>${escapeHtml(a.data.requestedByName || 'An officer')}</b> (${escapeHtml(ROLE_LABEL[a.data.requestedByRole] || a.data.requestedByRole || '')}) wants to create the ${kind} <b>${escapeHtml(a.data.title || '')}</b> for ${escapeHtml(a.data.clubName || 'your club')}. It won't be published until you approve it.<ul>${details}</ul>`,
    `${appUrl}/officer/approvals`,
    'Review in Approvals'
  );
  const sent = await sendEmails(env, fs, `Approval needed: ${a.data.title}`, [{ email: p.data.email, name: p.data.profile?.firstName || '', html }]);
  return json({ sent: sent > 0 });
}

// ───────────────────────────── AI ─────────────────────────────

async function handleAI(request: Request, env: Env): Promise<Response> {
  if (!env.GEMINI_API_KEY) throw new HttpError(503, 'AI is not configured');
  const user: VerifiedUser = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const prompt = String(body?.prompt || '').slice(0, MAX_PROMPT_CHARS);
  if (!prompt.trim()) throw new HttpError(400, 'Prompt is required');

  const role = await getRole(env, user.uid);
  const cfg = await getAppConfig(env);
  const limit = cfg.aiLimits?.[role] !== undefined ? Number(cfg.aiLimits[role]) : roleLimit(role, env);
  if (cfg.features?.ai === false && role !== 'ADMINISTRATOR') throw new HttpError(403, 'AI features are turned off by the administrator.');
  const day = quotaDay();
  // Daily counters live in Firestore (`aiUsage/{day}`): Workers KV allows only 1,000 writes/day.
  const fs = firestore(env);
  const usageDoc = await fs.getDoc(`aiUsage/${day}`);
  const counts = (usageDoc?.data?.counts || {}) as Record<string, number>;
  const used = Number(counts[user.uid] || 0);
  const globalUsed = Number(usageDoc?.data?.total || 0);
  const globalLimit = cfg.aiLimits?.global !== undefined ? Number(cfg.aiLimits.global) : Number(env.AI_GLOBAL_DAILY_LIMIT || 450);

  if (used >= limit) {
    return json({ error: `Daily AI limit reached (${limit}/day). It resets at about 1:30 pm IST.`, usage: { used, limit, remaining: 0 } }, 429);
  }
  if (globalUsed >= globalLimit && role !== 'ADMINISTRATOR') {
    return json({ error: 'The campus-wide AI limit for today has been reached. Please try again tomorrow.', usage: { used, limit, remaining: limit - used } }, 429);
  }

  // The free tier allows 15 requests/minute. On a burst, wait briefly and retry once (waiting costs no CPU time),
  // then tell the user plainly instead of passing on Google's error.
  const model = env.GEMINI_MODEL || 'gemini-3.1-flash-lite';
  let text: string;
  try {
    text = await callGemini(env.GEMINI_API_KEY, model, prompt, !!body?.json);
  } catch (e: any) {
    if (e?.status !== 429) throw e;
    await new Promise((r) => setTimeout(r, 4000));
    try {
      text = await callGemini(env.GEMINI_API_KEY, model, prompt, !!body?.json);
    } catch (e2: any) {
      if (e2?.status === 429) {
        return json({ error: 'The AI assistant is busy right now because many people are using it. Please try again in a minute.', busy: true, usage: { used, limit, remaining: limit - used } }, 429);
      }
      throw e2;
    }
  }

  // Count only successful requests (atomic increments, one write).
  const docName = fs.name(`aiUsage/${day}`);
  const feature = String(body?.feature || 'general').replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'general';
  await fs.commit([
    {
      transform: {
        document: docName,
        fieldTransforms: [
          { fieldPath: `counts.${quotePath(user.uid)}`, increment: { integerValue: '1' } },
          { fieldPath: 'total', increment: { integerValue: '1' } },
          { fieldPath: `byRole.${role}`, increment: { integerValue: '1' } },
          { fieldPath: `byFeature.${quotePath(feature)}`, increment: { integerValue: '1' } },
        ],
      },
    },
  ]);

  return json({ text, usage: { used: used + 1, limit, remaining: Math.max(0, limit - used - 1) } });
}

// ─────────────────────────── uploads ───────────────────────────

async function handleUploadSign(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) throw new HttpError(503, 'Uploads are not configured');
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const folder = String(body?.folder || '');
  const role = await getRole(env, user.uid);
  if (!isAllowedUploadFolder(folder, user.uid, role)) throw new HttpError(403, 'You cannot upload to this folder');
  const form = FORM_FOLDER.exec(folder);
  if (form && role !== 'ADMINISTRATOR' && !(await formTakesFiles(firestore(env), form[1]))) throw new HttpError(403, 'This form is not accepting files right now.');

  const timestamp = String(Math.floor(Date.now() / 1000));
  // The manifest of a big split upload gets a recognisable name so /files/open knows to join its parts.
  if (body?.manifest === true) {
    const public_id = `${crypto.randomUUID().replace(/-/g, '')}${MANIFEST_SUFFIX}`;
    const signature = await signCloudinaryUpload({ folder, public_id, timestamp }, env.CLOUDINARY_API_SECRET);
    return json({ api_key: env.CLOUDINARY_API_KEY, timestamp, signature, public_id });
  }
  const signature = await signCloudinaryUpload({ folder, timestamp }, env.CLOUDINARY_API_SECRET);
  return json({ api_key: env.CLOUDINARY_API_KEY, timestamp, signature });
}

async function handleFileOpen(request: Request, env: Env): Promise<Response> {
  if (!env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) throw new HttpError(503, 'Uploads are not configured');
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const asset = parseCloudinaryUrl(String(body?.url || ''));
  if (!asset || (env.CLOUDINARY_CLOUD_NAME && asset.cloud !== env.CLOUDINARY_CLOUD_NAME)) throw new HttpError(400, 'Not a ClubConnect file');
  const role = await getRole(env, user.uid);
  if (!canOpenFolder(asset.folder, user.uid, role)) throw new HttpError(403, 'You cannot open this file');
  const now = Math.floor(Date.now() / 1000);
  if (isManifest(asset)) {
    // A big file uploaded in parts: hand back a short-lived link to /files/stream, which joins them.
    const u = String(body.url);
    const exp = now + 3600;
    const s = await signStreamToken(u, exp, env.CLOUDINARY_API_SECRET);
    const origin = new URL(request.url).origin;
    return json({ url: `${origin}/files/stream?${new URLSearchParams({ u, e: String(exp), s }).toString()}` });
  }
  const url = await signedDownloadUrl(asset, env.CLOUDINARY_API_KEY, env.CLOUDINARY_API_SECRET, now);
  return json({ url });
}

/** GET /files/stream?u&e&s - streams a split upload's parts back-to-back as one file. */
async function handleFileStream(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  if (!env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) throw new HttpError(503, 'Uploads are not configured');
  const q = new URL(request.url).searchParams;
  const u = q.get('u') || '';
  const now = Math.floor(Date.now() / 1000);
  if (!(await verifyStreamToken(u, Number(q.get('e')), q.get('s') || '', env.CLOUDINARY_API_SECRET, now))) {
    throw new HttpError(403, 'This link has expired. Go back and open the file again.');
  }
  const asset = parseCloudinaryUrl(u);
  if (!asset || !isManifest(asset)) throw new HttpError(400, 'Not a ClubConnect file');
  const key = env.CLOUDINARY_API_KEY, secret = env.CLOUDINARY_API_SECRET;
  const mres = await fetch(await signedDownloadUrl(asset, key, secret, now));
  if (!mres.ok) throw new HttpError(404, 'File not found');
  const manifest = validateManifest(await mres.json().catch(() => null), asset);
  if (!manifest) throw new HttpError(400, 'This file is damaged');

  const { readable, writable } = new TransformStream();
  ctx.waitUntil((async () => {
    try {
      for (const p of manifest.parts) {
        const pa = parseCloudinaryUrl(p)!;
        const r = await fetch(await signedDownloadUrl(pa, key, secret, now));
        if (!r.ok || !r.body) throw new Error(`part ${r.status}`);
        await r.body.pipeTo(writable, { preventClose: true });
      }
      await writable.close();
    } catch (e) {
      console.error('stream failed', e);
      await writable.abort(e).catch(() => undefined);
    }
  })());
  const headers: Record<string, string> = {
    'Content-Type': manifest.type,
    'Content-Disposition': `inline; filename="${manifest.name}"`,
    'Cache-Control': 'private, max-age=600',
    'X-Content-Type-Options': 'nosniff',
  };
  if (manifest.size) headers['Content-Length'] = String(manifest.size);
  return new Response(readable, { headers });
}

// ───────────────────────── forms ─────────────────────────

interface SavedSummary { until: number; summary: FormSummary }
const summaryMemory = new Map<string, { at: number; saved: SavedSummary }>();

/** Counting many answer codes is split over several runs of this Worker (free plan: 50 outgoing requests per run). */
async function countFormCodes(env: Env, formId: string, codes: string[]): Promise<number[]> {
  if (codes.length <= COUNTS_PER_RUN || !env.SELF || !env.INTERNAL_KEY) return countCodes(firestore(env), formId, codes);
  const groups: string[][] = [];
  for (let i = 0; i < codes.length; i += COUNTS_PER_RUN) groups.push(codes.slice(i, i + COUNTS_PER_RUN));
  const parts = await Promise.all(groups.map(async (group) => {
    const res = await env.SELF!.fetch('https://internal/internal/form-counts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Key': env.INTERNAL_KEY! },
      body: JSON.stringify({ formId, codes: group }),
    });
    if (!res.ok) throw new Error(`form counts failed (${res.status})`);
    return ((await res.json()) as { result: number[] }).result;
  }));
  return parts.flat();
}

async function handleFormSummary(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  const formId = String(body?.formId || '');
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(formId)) throw new HttpError(400, 'Invalid form');
  const key = `form:${formId}`;
  if (body?.reset === true) {
    if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
    summaryMemory.delete(formId);
    await env.CACHE.delete(key);
    return json({ ok: true });
  }
  const now = Date.now();
  const recent = summaryMemory.get(formId);
  if (recent && now - recent.at < 60_000) return json(recent.saved.summary);
  let saved = await env.CACHE.get<SavedSummary>(key, 'json');
  if (!saved || now >= saved.until) {
    const { summary, waitMs } = await buildFormSummary(firestore(env), formId, (codes) => countFormCodes(env, formId, codes), now);
    saved = { until: now + waitMs, summary };
    await env.CACHE.put(key, JSON.stringify(saved), { expirationTtl: 2 * 86_400 });
  }
  summaryMemory.set(formId, { at: now, saved });
  return json(saved.summary);
}

// ───────────────────────── leaderboard ─────────────────────────

async function handleLeaderboardRebuild(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
  const result = await runDailyGamification(firestore(env), Date.now(), true);
  return json({ ok: true, ...result });
}


// ─────────────────────────── check-in ───────────────────────────

const toMillis = (v: any): number => (v && typeof v.__ts === 'number' ? v.__ts : 0);

async function handleCheckIn(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  const body = await readBody(request);
  if ((await getAppConfig(env)).features?.selfCheckIn === false) {
    throw new HttpError(403, 'Self check-in is turned off. Ask an officer to scan your QR instead.');
  }
  const parsed = parseCheckInToken(String(body?.token || ''));
  if (!parsed) throw new HttpError(400, "That isn't a ClubConnect check-in code.");

  const fs = firestore(env);
  const [secretDoc, eventDoc] = await Promise.all([
    fs.getDoc(`eventSecrets/${parsed.eventId}`, ['secret']),
    fs.getDoc(`events/${parsed.eventId}`, ['name', 'startTime', 'endTime', 'status']),
  ]);
  if (!secretDoc?.data?.secret || !eventDoc) throw new HttpError(404, 'Event not found.');

  const verdict = await verifyCheckInToken(parsed, String(secretDoc.data.secret));
  if (verdict === 'invalid') throw new HttpError(400, 'Invalid check-in code.');
  if (verdict === 'expired') throw new HttpError(400, 'This code has expired. Scan the code on screen again.');

  const start = toMillis(eventDoc.data.startTime);
  const end = toMillis(eventDoc.data.endTime) || start + 3 * 3600_000;
  const now = Date.now();
  if (start && (now < start - 2 * 3600_000 || now > end + 3600_000)) {
    throw new HttpError(400, 'Check-in for this event is closed.');
  }

  const created = await fs.createIfMissing(`attendance/${parsed.eventId}_${user.uid}`, {
    eventId: parsed.eventId,
    studentId: user.uid,
    timestamp: new Date(),
    method: 'QR_CODE',
    recordedBy: 'self-checkin',
  });
  return json({ ok: true, alreadyCheckedIn: !created, eventName: eventDoc.data.name });
}

// ─────────────────────────── scheduled jobs ───────────────────────────

function requireInternal(request: Request, env: Env) {
  if (!env.INTERNAL_KEY || request.headers.get('X-Internal-Key') !== env.INTERNAL_KEY) {
    throw new HttpError(403, 'Forbidden');
  }
}

/** Run a job as its own Worker invocation (own CPU / subrequest budget) when SELF is bound. */
async function runJob(env: Env, path: string, body: unknown = {}): Promise<void> {
  if (env.SELF && env.INTERNAL_KEY) {
    const res = await env.SELF.fetch(`https://internal${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Internal-Key': env.INTERNAL_KEY },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.error(`job ${path} failed`, res.status, await res.text());
    return;
  }
  // No service binding (local dev): run inline.
  await runInternal(env, path, body);
}

const fcmToken = (env: Env) => {
  const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  return () => getAccessToken(sa, ['https://www.googleapis.com/auth/firebase.messaging']);
};

async function runInternal(env: Env, path: string, body: any): Promise<unknown> {
  const fs = firestore(env);
  switch (path) {
    case '/internal/catalog':
      await refreshCatalog(env);
      return { ok: true };
    case '/internal/tick': {
      const reminders = await sendEventReminders(env, fs);
      // Before collecting pushes, so the admins' morning briefing goes out in this same run.
      const brief = await sendAdminMorningBrief(fs).catch((e) => ({ sent: 0, events: 0, skipped: String(e?.message || e) }));
      const batches = await collectPushBatches(fs);
      // Campus announcements use whatever push budget is left this run.
      const room = Math.max(0, 38 - batches.length) * 40;
      const broadcast = room > 0 ? await processBroadcasts(fs, room) : [];
      for (let i = 0; i < broadcast.length; i += 40) batches.push(broadcast.slice(i, i + 40));
      // Each batch of 40 pushes is its own run (free plan: 50 outgoing requests per run).
      await Promise.all(batches.slice(0, 40).map((batch) => runJob(env, '/internal/push', { batch })));
      return { reminders, brief, pushBatches: batches.length, broadcastPushes: broadcast.length };
    }
    case '/internal/push':
      return sendPushBatch(env, fs, fcmToken(env), (body?.batch || []) as PushMessage[]);
    case '/internal/nightly':
      return runDailyGamification(fs, Date.now(), !!body?.full);
    case '/internal/points': {
      // Skip the window around the 02:00 IST nightly run so the two never update the leaderboard together.
      const d = new Date();
      if (d.getUTCHours() === 20 && d.getUTCMinutes() >= 20 && d.getUTCMinutes() < 50) return { skipped: 'nightly window' };
      return runDailyGamification(fs, Date.now(), false, true);
    }
    case '/internal/form-counts':
      return countCodes(fs, String(body?.formId), (body?.codes || []) as string[]);
    case '/internal/certificates':
      return issueCertificates(env, fs);
    case '/internal/counts':
      return refreshEventCounts(fs);
    case '/internal/analytics':
      return runDailyAnalytics(fs, Date.now(), !!body?.full);
    case '/internal/digest':
      if (!env.GEMINI_API_KEY) return { ok: false, reason: 'AI not configured' };
      return buildWeeklyDigest(fs, (prompt) => callGemini(env.GEMINI_API_KEY!, env.GEMINI_MODEL || 'gemini-3.1-flash-lite', prompt, false));
    default:
      throw new HttpError(404, 'Unknown job');
  }
}

async function handleInternal(request: Request, env: Env, pathname: string): Promise<Response> {
  requireInternal(request, env);
  const body = await request.json().catch(() => ({}));
  const result = await runInternal(env, pathname, body);
  return json({ ok: true, result });
}

/** Admin: free-tier usage (Firestore reads/writes today, AI, email, job freshness). */
async function handleAdminUsage(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
  const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  const usage = await getUsage(firestore(env), env.FIREBASE_PROJECT_ID, () => getAccessToken(sa, ['https://www.googleapis.com/auth/monitoring.read']));
  return json({ ok: true, usage, limits: { aiGlobal: Number(env.AI_GLOBAL_DAILY_LIMIT || 450), email: Number(env.EMAIL_DAILY_LIMIT || 280) } });
}

/** Admin: disable or re-enable a user's sign-in (Firebase Auth via Identity Toolkit API). */
async function handleDisableUser(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
  const body = await readBody(request);
  const userId = String(body?.userId || '');
  const disabled = !!body?.disabled;
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(userId)) throw new HttpError(400, 'Invalid user');
  if (userId === user.uid) throw new HttpError(400, "You can't disable your own account.");
  const sa = parseServiceAccount(env.FIREBASE_SERVICE_ACCOUNT);
  const token = await getAccessToken(sa, ['https://www.googleapis.com/auth/identitytoolkit']);
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/accounts:update`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    // validSince revokes existing sessions when disabling
    body: JSON.stringify({ localId: userId, disableUser: disabled, ...(disabled ? { validSince: String(Math.floor(Date.now() / 1000)) } : {}) }),
  });
  if (!res.ok) throw new HttpError(502, `Could not update the account: ${(await res.text()).slice(0, 200)}`);
  await firestore(env).commit([W.merge(firestore(env).name(`users/${userId}`), { disabled })]);
  return json({ ok: true });
}

/** Admin: run a job now (e.g. issue certificates or recompute badges without waiting for the night). */
async function handleAdminRun(request: Request, env: Env): Promise<Response> {
  const user = await requireUser(request, env.FIREBASE_PROJECT_ID);
  if ((await getRole(env, user.uid)) !== 'ADMINISTRATOR') throw new HttpError(403, 'Admins only');
  const body = await readBody(request);
  const job = String(body?.job || '');
  const allowed: Record<string, string> = {
    nightly: '/internal/nightly',
    certificates: '/internal/certificates',
    tick: '/internal/tick',
    catalog: '/internal/catalog',
    analytics: '/internal/analytics',
    digest: '/internal/digest',
  };
  if (!allowed[job]) throw new HttpError(400, 'Unknown job');
  const result = await runInternal(env, allowed[job], { full: !!body?.full });
  return json({ ok: true, result });
}

// ─────────────────────────── router ───────────────────────────

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const { pathname } = new URL(request.url);
    try {
      let res: Response;
      if (request.method === 'GET' && pathname === '/health') res = json({ ok: true, time: new Date().toISOString() });
      else if (request.method === 'GET' && pathname === '/catalog') res = await handleCatalog(request, env, ctx);
      else if (request.method === 'POST' && pathname === '/catalog/refresh') res = await handleCatalogRefresh(request, env);
      else if (request.method === 'POST' && pathname === '/ai') res = await handleAI(request, env);
      else if (request.method === 'POST' && pathname === '/upload/sign') res = await handleUploadSign(request, env);
      else if (request.method === 'POST' && pathname === '/files/open') res = await handleFileOpen(request, env);
      else if (request.method === 'GET' && pathname === '/files/stream') res = await handleFileStream(request, env, ctx);
      else if (request.method === 'POST' && pathname === '/forms/summary') res = await handleFormSummary(request, env);
      else if (request.method === 'POST' && pathname === '/leaderboard/rebuild') res = await handleLeaderboardRebuild(request, env);
      else if (request.method === 'POST' && pathname === '/attendance/checkin') res = await handleCheckIn(request, env);
      else if (request.method === 'POST' && pathname === '/admin/run') res = await handleAdminRun(request, env);
      else if (request.method === 'POST' && pathname === '/admin/usage') res = await handleAdminUsage(request, env);
      else if (request.method === 'POST' && pathname === '/admin/users/disable') res = await handleDisableUser(request, env);
      else if (request.method === 'POST' && pathname === '/invites/email') res = await handleInviteEmail(request, env);
      else if (request.method === 'POST' && pathname === '/bookings/notify') res = await handleBookingNotify(request, env);
      else if (request.method === 'POST' && pathname === '/approvals/email') res = await handleApprovalEmail(request, env);
      else if (request.method === 'POST' && pathname.startsWith('/internal/')) res = await handleInternal(request, env, pathname);
      else res = json({ error: 'Not found' }, 404);

      const headers = new Headers(res.headers);
      Object.entries(cors).forEach(([k, v]) => headers.set(k, v));
      return new Response(res.body, { status: res.status, headers });
    } catch (err: any) {
      const status = err instanceof AuthError ? 401 : err instanceof HttpError ? err.status : err?.status || 500;
      if (status >= 500) console.error(pathname, err);
      const message = status >= 500 && !(err instanceof HttpError) ? 'Server error' : err.message;
      return json({ error: message }, status, cors);
    }
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    if (event.cron === '30 20 * * *') {
      // 02:00 IST: badges + challenges + leaderboard → analytics (uses the leaderboard); certificates
      ctx.waitUntil(
        Promise.all([
          runJob(env, '/internal/nightly').then(() => runJob(env, '/internal/analytics')),
          runJob(env, '/internal/certificates'),
        ])
      );
    } else if (event.cron === '0 3 * * 1') {
      // Monday 08:30 IST: AI weekly digest for admins
      ctx.waitUntil(runJob(env, '/internal/digest'));
    } else {
      // every 10 minutes: seat counts → public catalog; reminders + push delivery; points from new attendance
      ctx.waitUntil(
        Promise.all([
          runJob(env, '/internal/counts').then(() => runJob(env, '/internal/catalog')),
          runJob(env, '/internal/tick'),
          runJob(env, '/internal/points'),
        ])
      );
    }
  },
};
