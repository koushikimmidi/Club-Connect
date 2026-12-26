/// <reference types="vite/client" />
import {
  Timestamp, addDoc, collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, startAfter, updateDoc, where,
  QueryDocumentSnapshot, DocumentData,
} from 'firebase/firestore';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth, db } from './firebase';
import { User, UserRole } from '../types';
import { audit } from '../repositories/auditRepository';

const WORKER_URL = (import.meta.env.VITE_WORKER_URL as string | undefined)?.replace(/\/$/, '');

export async function workerPost(path: string, body: unknown = {}): Promise<any> {
  if (!WORKER_URL) throw new Error('The Cloudflare Worker is not configured (VITE_WORKER_URL).');
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in.');
  const res = await fetch(`${WORKER_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

// ───────────── analytics ─────────────

export interface AnalyticsSummary {
  updatedAt?: any;
  mode?: string;
  users: { students: number; officers: number; admins: number; dau: number; wau: number; mau: number };
  totals: { attendance: number; rsvps: number; feedback: number; clubs: number; events: number };
  branches: Record<string, { students: number; active30: number }>;
  years: Record<string, number>;
  clubs: { clubId: string; name: string; category: string; isSubClub: boolean; members: number; membersWeekAgo: number | null }[];
  events: {
    eventId: string; name: string; clubId: string; clubName: string; type: string; start: number; end: number; status: string;
    capacity: number; registered: number; waitlist: number; attended: number; ratingAvg: number | null; ratingCount: number;
  }[];
  venues: { venueId: string; name: string; capacity: number; bookedHours: number; utilisation: number }[];
  venueHeatmap: { h: number[] }[];
  engagement: { none: number; one: number; three: number; five: number };
  ai: { date: string; total: number; byRole: Record<string, number>; byFeature: Record<string, number> }[];
  trend: { date: string; newUsers: number; attendance: number; rsvps: number; feedback: number; dau: number }[];
}

export async function getAnalyticsSummary(): Promise<AnalyticsSummary | null> {
  const snap = await getDoc(doc(db, 'analytics', 'summary'));
  return snap.exists() ? (snap.data() as AnalyticsSummary) : null;
}

export async function getWeeklyDigest(): Promise<{ text: string; createdAt: Date | null } | null> {
  const snap = await getDoc(doc(db, 'analytics', 'digest'));
  if (!snap.exists()) return null;
  const d = snap.data();
  return { text: d.text || '', createdAt: d.createdAt?.toDate?.() || null };
}

export const runAdminJob = (job: 'nightly' | 'analytics' | 'digest' | 'certificates' | 'tick' | 'catalog', full = false) =>
  workerPost('/admin/run', { job, full }).then((d) => d.result);

export const getFreeTierUsage = () => workerPost('/admin/usage');

// ───────────── users ─────────────

export interface UserPage {
  users: User[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
}

/** Paginated user list (25 per page). Never downloads the whole collection. */
export async function listUsers(opts: { role?: UserRole | ''; branch?: string; cursor?: QueryDocumentSnapshot<DocumentData> | null; pageSize?: number } = {}): Promise<UserPage> {
  const size = opts.pageSize || 25;
  const filters = [];
  if (opts.role) filters.push(where('role', '==', opts.role));
  if (opts.branch) filters.push(where('profile.branch', '==', opts.branch));
  const parts: any[] = [...filters, orderBy('createdAt', 'desc'), limit(size)];
  if (opts.cursor) parts.splice(parts.length - 1, 0, startAfter(opts.cursor));
  const snap = await getDocs(query(collection(db, 'users'), ...parts));
  return {
    users: snap.docs.map((d) => ({ ...d.data(), userId: d.id } as User)),
    cursor: snap.docs.length === size ? snap.docs[snap.docs.length - 1] : null,
  };
}

export async function setUserDisabled(userId: string, disabled: boolean): Promise<void> {
  // Firebase Auth account (blocks sign-in) via the Worker, plus a flag the app checks.
  if (WORKER_URL) await workerPost('/admin/users/disable', { userId, disabled });
  await updateDoc(doc(db, 'users', userId), { disabled });
  audit(disabled ? 'USER_DISABLED' : 'USER_ENABLED', 'USER', userId, disabled ? 'Account disabled' : 'Account re-enabled');
}

export async function sendResetEmail(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

// ───────────── announcements ─────────────

export interface Announcement {
  id: string;
  title: string;
  body: string;
  audience: { type: 'all' | 'role' | 'branch'; value?: string };
  push: boolean;
  /** Page the phone notification opens (default: the dashboard). */
  link?: string;
  status: 'SCHEDULED' | 'SENDING' | 'SENT';
  sendAt: Timestamp;
  sentAt?: Timestamp;
  pushSent?: number;
  createdBy: string;
  createdAt: Timestamp;
}

/**
 * "Send now" publishes immediately (dashboards show it at once, no Worker needed); if phone push is on it
 * starts as SENDING and the Worker delivers the pushes. A future sendAt stays SCHEDULED for the Worker.
 */
export async function createAnnouncement(a: Omit<Announcement, 'id' | 'status' | 'createdAt'>, immediate = false): Promise<void> {
  const now = Timestamp.now();
  const extra = immediate
    ? { status: a.push ? 'SENDING' : 'SENT', sentAt: now, pushCursor: '' }
    : { status: 'SCHEDULED' };
  await addDoc(collection(db, 'announcements'), { ...a, ...extra, createdAt: now });
  audit('ANNOUNCEMENT', 'SYSTEM', 'announcements', `${immediate ? 'Sent' : 'Scheduled'} "${a.title}" to ${a.audience?.type === 'all' ? 'everyone' : `${a.audience.type}: ${a.audience.value}`}`);
}

export async function listAnnouncements(max = 30): Promise<Announcement[]> {
  const snap = await getDocs(query(collection(db, 'announcements'), orderBy('createdAt', 'desc'), limit(max)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id } as Announcement));
}

export const deleteAnnouncement = async (id: string) => {
  await deleteDoc(doc(db, 'announcements', id));
  audit('ANNOUNCEMENT_DELETED', 'SYSTEM', id, 'Deleted an announcement');
};

/** For students' dashboards: latest sent announcements that apply to them. */
export async function getMyAnnouncements(user: User, max = 3): Promise<Announcement[]> {
  const snap = await getDocs(query(collection(db, 'announcements'), where('status', 'in', ['SENT', 'SENDING']), orderBy('sentAt', 'desc'), limit(10)));
  return snap.docs
    .map((d) => ({ ...d.data(), id: d.id } as Announcement))
    .filter((a) => {
      if (a.link?.startsWith('/forms/')) return false; // the dashboard's forms notice already shows these
      const t = a.audience?.type || 'all';
      if (t === 'role') return a.audience.value === user.role;
      if (t === 'branch') return a.audience.value === user.profile?.branch;
      return true;
    })
    .slice(0, max);
}

// ───────────── settings ─────────────

export interface AppConfig {
  allowedEmailDomains: string[];
  aiLimits: { STUDENT?: number; CLUB_OFFICER?: number; ADMINISTRATOR?: number; global?: number };
  features: { ai: boolean; selfCheckIn: boolean; emailReminders: boolean };
  term: { name: string; start: string; end: string };
}

export const DEFAULT_CONFIG: AppConfig = {
  allowedEmailDomains: [],
  aiLimits: { STUDENT: 5, CLUB_OFFICER: 40, ADMINISTRATOR: 100, global: 450 },
  features: { ai: true, selfCheckIn: true, emailReminders: true },
  term: { name: '', start: '', end: '' },
};

export async function getAppConfig(): Promise<AppConfig> {
  const snap = await getDoc(doc(db, 'config', 'app'));
  const d = snap.exists() ? snap.data() : {};
  return {
    allowedEmailDomains: d.allowedEmailDomains || [],
    aiLimits: { ...DEFAULT_CONFIG.aiLimits, ...(d.aiLimits || {}) },
    features: { ...DEFAULT_CONFIG.features, ...(d.features || {}) },
    term: { ...DEFAULT_CONFIG.term, ...(d.term || {}) },
  };
}

export async function saveAppConfig(c: AppConfig): Promise<void> {
  await setDoc(doc(db, 'config', 'app'), { ...c, updatedAt: Timestamp.now() });
  audit('SETTINGS_UPDATED', 'SYSTEM', 'config/app', 'Updated app settings');
}
