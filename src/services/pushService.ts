/// <reference types="vite/client" />
import { getMessaging, getToken, onMessage, isSupported, Messaging } from 'firebase/messaging';
import { arrayRemove, arrayUnion, doc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import app, { auth, db } from './firebase';

/**
 * Browser/phone push notifications via Firebase Cloud Messaging (free on the Spark plan).
 *
 * - The student taps "Turn on notifications"; the browser asks permission.
 * - The device token is saved in `pushTokens/{uid}` (max 5 devices per user).
 * - The Cloudflare Worker sends the pushes (event reminders, waitlist promotions,
 *   announcements) using the service account; the browser never holds a server key.
 *
 * Needs VITE_FIREBASE_VAPID_KEY (Firebase console → Project settings → Cloud Messaging →
 * Web Push certificates → Generate key pair).
 */

const VAPID_KEY = import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined;
const MAX_DEVICES = 5;
const LOCAL_TOKEN_KEY = 'cc_push_token';

let messagingPromise: Promise<Messaging | null> | null = null;

function messaging(): Promise<Messaging | null> {
  if (!messagingPromise) {
    messagingPromise = isSupported()
      .then((ok) => (ok ? getMessaging(app) : null))
      .catch(() => null);
  }
  return messagingPromise;
}

export type PushState = 'unsupported' | 'not-configured' | 'denied' | 'default' | 'granted';

export async function getPushState(): Promise<PushState> {
  if (!VAPID_KEY) return 'not-configured';
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) return 'unsupported';
  if (!(await messaging())) return 'unsupported';
  return Notification.permission as PushState;
}

async function registerServiceWorker(): Promise<ServiceWorkerRegistration> {
  // The service worker can't read Vite env vars, so pass the public web config in the URL.
  const cfg = app.options;
  const params = new URLSearchParams({
    apiKey: cfg.apiKey || '',
    authDomain: cfg.authDomain || '',
    projectId: cfg.projectId || '',
    messagingSenderId: cfg.messagingSenderId || '',
    appId: cfg.appId || '',
  });
  return navigator.serviceWorker.register(`/firebase-messaging-sw.js?${params.toString()}`);
}

/** Ask permission (must be called from a click) and save this device's token. */
export async function enablePush(): Promise<PushState> {
  const state = await getPushState();
  if (state === 'unsupported' || state === 'not-configured') return state;
  const user = auth.currentUser;
  if (!user) throw new Error('Please sign in first.');

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission as PushState;

  const m = await messaging();
  if (!m) return 'unsupported';
  const registration = await registerServiceWorker();
  const token = await getToken(m, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  if (!token) throw new Error('Could not get a push token.');

  await saveToken(user.uid, token);
  try {
    localStorage.setItem(LOCAL_TOKEN_KEY, token);
  } catch {
    /* ignore */
  }
  return 'granted';
}

async function saveToken(uid: string, token: string) {
  const ref = doc(db, 'pushTokens', uid);
  try {
    await updateDoc(ref, { tokens: arrayUnion(token), updatedAt: Timestamp.now() });
  } catch {
    await setDoc(ref, { tokens: [token], updatedAt: Timestamp.now() });
  }
  void MAX_DEVICES; // the Worker keeps only the newest MAX_DEVICES tokens when it sends
}

/** Remove this device's token (call on sign-out). */
export async function disablePushForThisDevice(uid: string): Promise<void> {
  let token = '';
  try {
    token = localStorage.getItem(LOCAL_TOKEN_KEY) || '';
    localStorage.removeItem(LOCAL_TOKEN_KEY);
  } catch {
    /* ignore */
  }
  if (!token) return;
  await updateDoc(doc(db, 'pushTokens', uid), { tokens: arrayRemove(token) }).catch(() => undefined);
}

/** Show a toast for pushes that arrive while the app is open. */
export async function listenForForegroundPush(onPush: (title: string, body: string) => void): Promise<() => void> {
  const m = await messaging();
  if (!m) return () => undefined;
  return onMessage(m, (payload) => {
    onPush(payload.notification?.title || 'ClubConnect', payload.notification?.body || '');
  });
}
