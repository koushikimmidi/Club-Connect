/// <reference types="vite/client" />
import { initializeApp, FirebaseApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, Auth } from 'firebase/auth';
import {
  Firestore,
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  getDocs,
  limit,
  query,
} from 'firebase/firestore';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { UserRole } from '../types';

/**
 * Firebase setup for the free (Spark) plan.
 *
 * - ONE Firestore database. Role separation is enforced by firestore.rules, not by
 *   separate databases (the old admin/manager/student partitions were removed).
 * - No Realtime Database (Spark limits it to 100 simultaneous connections).
 * - No Cloud Storage (Spark has no Storage access). Uploads go to Cloudinary (uploadService).
 * - Persistent local cache so returning users only re-read changed documents, which keeps
 *   the app within the 50k reads/day free quota.
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const app: FirebaseApp = initializeApp(firebaseConfig);

const useEmulator = import.meta.env.VITE_USE_FIREBASE_EMULATOR === 'true';

// App Check (free reCAPTCHA v3). Only enabled when a site key is configured.
const appCheckSiteKey = import.meta.env.VITE_RECAPTCHA_V3_SITE_KEY;
if (appCheckSiteKey && !useEmulator) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch (err) {
    console.warn('App Check initialization failed:', err);
  }
}

export const auth: Auth = getAuth(app);

function createFirestore(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (err) {
    // Some browsers (private mode) block IndexedDB; fall back to memory cache.
    console.warn('Persistent Firestore cache unavailable, using memory cache:', err);
    return initializeFirestore(app, {});
  }
}

export const db: Firestore = createFirestore();

if (useEmulator) {
  // Ports can be overridden (e.g. when 8080 is taken by another program on Windows).
  const authPort = import.meta.env.VITE_AUTH_EMULATOR_PORT || '9099';
  const firestorePort = Number(import.meta.env.VITE_FIRESTORE_EMULATOR_PORT || 8080);
  connectAuthEmulator(auth, `http://127.0.0.1:${authPort}`, { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', firestorePort);
}

/**
 * Kept for backward compatibility with code that still calls it. Role no longer
 * selects a database; it is tracked only for logging/debugging.
 */
let currentRole: UserRole | null = null;
export function setDatabaseForRole(role: UserRole | null): void {
  currentRole = role;
}
export function getCurrentRole(): UserRole | null {
  return currentRole;
}

/** Backward-compatible no-op wrapper: writes go to the single database once. */
export async function replicateWrite<T>(operation: () => Promise<T>): Promise<T> {
  return operation();
}

export interface HealthCheckResult {
  firestore: boolean;
  auth: boolean;
  timestamp: Date;
}

/** Light connectivity check (1 read at most). */
export async function checkConnectionHealth(): Promise<HealthCheckResult> {
  const result: HealthCheckResult = { firestore: false, auth: !!auth, timestamp: new Date() };
  try {
    await getDocs(query(collection(db, '_health_check'), limit(1)));
    result.firestore = true;
  } catch (error) {
    console.error('Firestore health check failed:', error);
  }
  return result;
}

export default app;
