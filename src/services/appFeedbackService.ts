import { Timestamp, addDoc, collection, doc, getDocs, limit, orderBy, query, updateDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase';

/** In-app feedback during the pilot: bugs, ideas, questions. Admins review it in the console. */
export type FeedbackKind = 'BUG' | 'IDEA' | 'QUESTION';

export interface AppFeedback {
  id: string;
  userId: string;
  role: string;
  kind: FeedbackKind;
  message: string;
  page: string;
  device: string;
  status: 'NEW' | 'DONE';
  createdAt: Timestamp;
}

export async function sendAppFeedback(kind: FeedbackKind, message: string, role: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Please sign in.');
  await addDoc(collection(db, 'appFeedback'), {
    userId: uid,
    role,
    kind,
    message: message.trim().slice(0, 1500),
    page: window.location.pathname.slice(0, 120),
    device: /Mobile|Android|iPhone/i.test(navigator.userAgent) ? 'phone' : 'desktop',
    status: 'NEW',
    createdAt: Timestamp.now(),
  });
}

export async function listAppFeedback(status: 'NEW' | 'DONE' = 'NEW', max = 50): Promise<AppFeedback[]> {
  const snap = await getDocs(query(collection(db, 'appFeedback'), where('status', '==', status), orderBy('createdAt', 'desc'), limit(max)));
  return snap.docs.map((d) => ({ ...d.data(), id: d.id } as AppFeedback));
}

export const markFeedbackDone = (id: string) => updateDoc(doc(db, 'appFeedback', id), { status: 'DONE' });
