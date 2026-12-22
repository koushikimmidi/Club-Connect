/// <reference types="vite/client" />
import { Timestamp, collection, doc, getDoc, getDocs, query, runTransaction, setDoc, updateDoc, where, writeBatch } from 'firebase/firestore';
import { auth, db } from './firebase';

/**
 * QR attendance: every student has ONE permanent personal QR, shown on their dashboard.
 * A club officer scans it on the event's attendance page and the attendance is recorded.
 *
 *    QR text:  CLUBCONNECT:ID:<token>
 *    <token> is a random 128-bit code created once per account. It maps to the account through
 *    `qrTokens/{token}` (readable only by the owner and club officers), and the student keeps it in
 *    `users/{uid}/private/qr` (readable only by them). Account IDs are not used because other
 *    members can see them, which would let anyone make a classmate's QR. The officer also sees the
 *    student's name when scanning.
 *
 * (Legacy, no longer used in the app UI:)
 * 2. Student self check-in (needs the Worker)
 *    The officer projects a QR that changes every 30 seconds:
 *        CC2.<eventId>.<window>.<signature>
 *    signature = first 20 hex chars of HMAC-SHA256(eventSecret, "<eventId>.<window>").
 *    The per-event secret lives in `eventSecrets/{eventId}` (readable only by that club's
 *    officers). Students' phones send the scanned code to the Worker, which re-computes the
 *    signature, checks it's from the last ~60 seconds and writes the attendance record.
 *    Screenshots stop working within a minute.
 *
 * Students can never write attendance themselves (security rules).
 */

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');
export const WINDOW_MS = 30_000;
const STUDENT_PREFIX = 'CLUBCONNECT:ID:';

export const currentWindow = (now = Date.now()) => Math.floor(now / WINDOW_MS);
export const attendanceDocId = (eventId: string, studentId: string) => `${eventId}_${studentId}`;

export class CheckInError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CheckInError';
  }
}

// ───────────── student personal QR ─────────────
/** The text encoded in a student's QR. */
export const studentQRValue = (token: string) => `${STUDENT_PREFIX}${token}`;

/** Returns the token from a scanned ClubConnect student QR, or null if it isn't one. */
export function parseStudentQR(text: string): string | null {
  const t = (text || '').trim();
  if (!t.startsWith(STUDENT_PREFIX)) return null;
  const token = t.slice(STUDENT_PREFIX.length);
  return /^[A-Za-z0-9_-]{16,64}$/.test(token) ? token : null;
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 26);
}

/**
 * The student's permanent QR token, created on first use (at sign-up, or the first dashboard visit
 * for older accounts). Always the same afterwards.
 */
export async function ensureStudentQrToken(uid: string): Promise<string> {
  const privRef = doc(db, 'users', uid, 'private', 'qr');
  const existing = await getDoc(privRef);
  const have = existing.exists() ? String(existing.data()?.token || '') : '';
  if (have) return have;
  const token = randomToken();
  const batch = writeBatch(db);
  batch.set(doc(db, 'qrTokens', token), { uid, createdAt: Timestamp.now() });
  batch.set(privRef, { token, createdAt: Timestamp.now() });
  try {
    await batch.commit();
    return token;
  } catch (e) {
    // Another tab/sign-up created it at the same moment (rules allow only one): use that one.
    const again = await getDoc(privRef);
    const t = again.exists() ? String(again.data()?.token || '') : '';
    if (t) return t;
    throw e;
  }
}

/** Officer: which account a scanned QR token belongs to (null if unknown). */
export async function resolveStudentQr(token: string): Promise<string | null> {
  const snap = await getDoc(doc(db, 'qrTokens', token));
  return snap.exists() ? String(snap.data()?.uid || '') || null : null;
}

// ───────────── rotating event QR ─────────────
function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signWindow(secret: string, eventId: string, window: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${eventId}.${window}`));
  return toHex(sig).slice(0, 20);
}

export async function buildEventToken(secret: string, eventId: string, window = currentWindow()): Promise<string> {
  return `CC2.${eventId}.${window}.${await signWindow(secret, eventId, window)}`;
}

export function isEventToken(text: string): boolean {
  return /^CC2\.[A-Za-z0-9_-]+\.\d+\.[0-9a-f]{20}$/.test((text || '').trim());
}

/** Officer: get (or create) the per-event secret used to sign rotating codes. */
export async function ensureEventSecret(eventId: string): Promise<string> {
  const ref = doc(db, 'eventSecrets', eventId);
  const snap = await getDoc(ref);
  const existing = snap.exists() ? (snap.data().secret as string) : '';
  if (existing) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const secret = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  await setDoc(ref, { secret, eventId, createdAt: Timestamp.now(), createdBy: auth.currentUser?.uid || null });
  return secret;
}

export function isSelfCheckInAvailable(): boolean {
  return !!WORKER_URL;
}

/** Student: send a scanned event code to the Worker for verification. */
export async function selfCheckIn(token: string): Promise<{ alreadyCheckedIn: boolean; eventName?: string }> {
  if (!WORKER_URL) throw new CheckInError('Self check-in is not available yet. Ask an officer to scan your QR instead.');
  if (!isEventToken(token)) throw new CheckInError("That isn't a ClubConnect check-in code.");
  const user = auth.currentUser;
  if (!user) throw new CheckInError('Please sign in first.');
  const res = await fetch(`${WORKER_URL}/attendance/checkin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify({ token: token.trim() }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new CheckInError(data?.error || 'Check-in failed. Please try again.');
  return { alreadyCheckedIn: !!data.alreadyCheckedIn, eventName: data.eventName };
}

/** Officer: record a student's attendance (one record per student per event). */
export async function officerCheckIn(
  eventId: string,
  studentId: string,
  officerId: string,
  method: 'QR_CODE' | 'MANUAL' = 'QR_CODE'
): Promise<{ alreadyCheckedIn: boolean }> {
  const ref = doc(db, 'attendance', attendanceDocId(eventId, studentId));
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists()) return { alreadyCheckedIn: true };
    tx.set(ref, { eventId, studentId, timestamp: Timestamp.now(), method, recordedBy: officerId });
    return { alreadyCheckedIn: false };
  });
}


/**
 * Officer: finalise attendance for an event. Present students are told their attendance was recorded and
 * that feedback is open; registered students who weren't scanned are told they were marked absent.
 * Notification IDs are fixed per student/event, so saving again never sends duplicates.
 */
export async function saveAttendance(event: { eventId: string; name: string }, officerId: string): Promise<{ present: number; absent: number }> {
  const [attSnap, regSnap] = await Promise.all([
    getDocs(query(collection(db, 'attendance'), where('eventId', '==', event.eventId))),
    getDocs(query(collection(db, 'eventRegistrations'), where('eventId', '==', event.eventId))),
  ]);
  const present = new Set(attSnap.docs.map((d) => String(d.data().studentId)));
  const registered = new Set(
    regSnap.docs.filter((d) => ['CONFIRMED', 'confirmed'].includes(String(d.data().status))).map((d) => String(d.data().studentId))
  );
  const absent = Array.from(registered).filter((id) => !present.has(id));

  const notify = async (uid: string, ok: boolean) => {
    try {
      await setDoc(doc(db, 'notifications', `att_${event.eventId}_${uid}`), {
        userId: uid,
        type: 'ANNOUNCEMENT',
        title: ok ? `Attendance recorded: ${event.name}` : `Marked absent: ${event.name}`,
        message: ok
          ? `Thanks for attending ${event.name}! Your attendance is saved. Share your feedback in the Feedback section.`
          : `You registered for ${event.name} but weren't checked in, so you were marked absent. Talk to the organisers if this is wrong.`,
        data: { link: ok ? '/feedback' : `/events/${event.eventId}`, eventId: event.eventId },
        isRead: false,
        createdAt: Timestamp.now(),
        retryCount: 0,
      });
    } catch {
      /* already notified on an earlier save */
    }
  };
  await Promise.all([...Array.from(present).map((id) => notify(id, true)), ...absent.map((id) => notify(id, false))]);
  await updateDoc(doc(db, 'events', event.eventId), { attendanceSavedAt: Timestamp.now(), attendanceSavedBy: officerId });
  return { present: present.size, absent: absent.length };
}
