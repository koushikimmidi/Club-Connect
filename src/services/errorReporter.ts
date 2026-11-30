import { Timestamp, addDoc, collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { auth, db } from './firebase';

/**
 * Free error monitoring: crashes and unhandled errors are written to `clientErrors`
 * (max 5 per browser session, deduplicated) and shown in Admin → System health.
 */
const MAX_PER_SESSION = 5;
let sent = 0;
const seen = new Set<string>();

const IGNORE = [/ResizeObserver loop/i, /Failed to fetch dynamically imported module/i, /Network(Error| request failed)/i, /Load failed/i];

export function reportError(error: unknown, context = 'app'): void {
  try {
    const err = error instanceof Error ? error : new Error(String((error as any)?.message ?? error));
    const message = (err.message || 'Unknown error').slice(0, 500);
    if (IGNORE.some((re) => re.test(message))) return;
    const key = `${context}|${message}`;
    if (seen.has(key) || sent >= MAX_PER_SESSION) return;
    seen.add(key);
    sent++;
    void addDoc(collection(db, 'clientErrors'), {
      message,
      stack: (err.stack || '').slice(0, 1500),
      context: context.slice(0, 60),
      url: window.location.pathname.slice(0, 200),
      userAgent: navigator.userAgent.slice(0, 200),
      uid: auth.currentUser?.uid || null,
      createdAt: Timestamp.now(),
    }).catch(() => undefined);
  } catch {
    /* never let error reporting cause errors */
  }
}

export function installGlobalErrorHandlers(): void {
  window.addEventListener('error', (e) => reportError(e.error || e.message, 'window.error'));
  window.addEventListener('unhandledrejection', (e) => reportError(e.reason, 'unhandledrejection'));
}

export interface ClientError {
  id: string;
  message: string;
  context: string;
  url: string;
  userAgent: string;
  createdAt: Timestamp;
}

export async function getRecentErrors(max = 20): Promise<ClientError[]> {
  const snap = await getDocs(query(collection(db, 'clientErrors'), orderBy('createdAt', 'desc'), limit(max)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id } as ClientError));
}
