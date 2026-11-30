import {
  Timestamp, collection, doc, getDoc, getDocs, increment, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { awardBadge, saveClubBadge, ClubBadge } from './clubBadgeService';

/**
 * Live event quizzes (Club Manager runs it from their screen, students answer on their phones).
 *
 * quizzes/{quizId}                 the quiz everyone can read (questions without the right answers)
 * quizKeys/{quizId}                the right answers: only the club's officers can read them
 * quizzes/{id}/participants/{uid}  who joined (club members or people registered for the event)
 * quizzes/{id}/answers/{uid}_{q}   one answer per student per question, only while that question is open
 * quizzes/{id}/scores/{uid}        running totals, written by the host when each question closes
 *
 * The host's browser moves the quiz along: question → reveal (right answer) → leaderboard (5 s) → next.
 */

export type QuizPhase = 'lobby' | 'question' | 'reveal' | 'leaderboard' | 'final';
export interface QuizOption { text: string; imageUrl?: string }
export interface QuizQuestion { text: string; imageUrl?: string; options: QuizOption[]; points: number }
export interface QuizPlace { uid: string; name: string; points: number }
export interface Quiz {
  quizId: string;
  clubId: string;
  clubName: string;
  eventId: string;
  eventName: string;
  title: string;
  questions: QuizQuestion[];
  secondsPerQuestion: number;
  status: 'DRAFT' | 'LIVE' | 'ENDED';
  phase: QuizPhase;
  currentIndex: number;
  phaseStartedAt?: Timestamp;
  revealed?: Record<string, number>;
  createdBy: string;
  createdAt?: Timestamp;
  winner?: QuizPlace | null;
  runnerUp?: QuizPlace | null;
}
export interface QuizScore { uid: string; name: string; points: number; correct: number; timeMs: number }

export const REVEAL_SECONDS = 4;
export const LEADERBOARD_SECONDS = 5;
export const TIMER_CHOICES = [10, 15, 20, 30, 45, 60];

const quizRef = (id: string) => doc(db, 'quizzes', id);

/** Rank: more points first, then faster total answer time. */
export const rankScores = (list: QuizScore[]) => [...list].sort((a, b) => b.points - a.points || a.timeMs - b.timeMs || a.name.localeCompare(b.name));

// ─────────────── building ───────────────

export async function saveQuiz(q: Omit<Quiz, 'quizId' | 'status' | 'phase' | 'currentIndex'> & { quizId?: string }, answers: number[]): Promise<string> {
  const ref = q.quizId ? quizRef(q.quizId) : doc(collection(db, 'quizzes'));
  const questions = q.questions.map((x) => ({
    text: x.text.trim().slice(0, 300),
    ...(x.imageUrl ? { imageUrl: x.imageUrl } : {}),
    options: x.options.slice(0, 4).map((o) => ({ text: o.text.trim().slice(0, 150), ...(o.imageUrl ? { imageUrl: o.imageUrl } : {}) })),
    points: Math.max(1, Math.min(1000, Math.round(Number(x.points) || 10))),
  }));
  await setDoc(ref, {
    clubId: q.clubId, clubName: q.clubName, eventId: q.eventId, eventName: q.eventName,
    title: q.title.trim().slice(0, 80), questions, secondsPerQuestion: Math.round(q.secondsPerQuestion),
    status: 'DRAFT', phase: 'lobby', currentIndex: 0, revealed: {},
    createdBy: q.createdBy, createdAt: q.createdAt || Timestamp.now(),
  });
  await setDoc(doc(db, 'quizKeys', ref.id), { clubId: q.clubId, answers: answers.map((a) => Math.max(0, Math.min(3, a))) });
  return ref.id;
}

export async function listQuizzesForEvent(eventId: string): Promise<Quiz[]> {
  const snap = await getDocs(query(collection(db, 'quizzes'), where('eventId', '==', eventId)));
  return snap.docs.map((d) => ({ ...(d.data() as any), quizId: d.id }) as Quiz)
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
}

export async function getQuizKey(quizId: string): Promise<number[]> {
  const s = await getDoc(doc(db, 'quizKeys', quizId));
  return ((s.data() as any)?.answers || []) as number[];
}

export const deleteQuiz = async (quizId: string) => {
  const batch = writeBatch(db);
  batch.delete(quizRef(quizId));
  batch.delete(doc(db, 'quizKeys', quizId));
  await batch.commit();
};

export function subscribeQuiz(quizId: string, cb: (q: Quiz | null) => void, onErr?: (e: Error) => void) {
  return onSnapshot(quizRef(quizId), (s) => cb(s.exists() ? ({ ...(s.data() as any), quizId: s.id } as Quiz) : null), (e) => onErr?.(e));
}

export function subscribeScores(quizId: string, cb: (s: QuizScore[]) => void) {
  return onSnapshot(collection(db, 'quizzes', quizId, 'scores'), (snap) => cb(rankScores(snap.docs.map((d) => ({ ...(d.data() as any), uid: d.id }) as QuizScore))));
}

export function subscribeParticipants(quizId: string, cb: (n: number) => void) {
  return onSnapshot(collection(db, 'quizzes', quizId, 'participants'), (snap) => cb(snap.size));
}

export function subscribeAnswerCount(quizId: string, qIndex: number, cb: (n: number) => void) {
  return onSnapshot(query(collection(db, 'quizzes', quizId, 'answers'), where('qIndex', '==', qIndex)), (snap) => cb(snap.size));
}

// ─────────────── hosting (club officers) ───────────────

/** Open the lobby: students can join; tell club members and registered students. */
export async function openLobby(quiz: Quiz, notifyUserIds: string[]) {
  await updateDoc(quizRef(quiz.quizId), { status: 'LIVE', phase: 'lobby', currentIndex: 0, revealed: {}, winner: null, runnerUp: null, phaseStartedAt: serverTimestamp() });
  for (let i = 0; i < notifyUserIds.length; i += 450) {
    const batch = writeBatch(db);
    notifyUserIds.slice(i, i + 450).forEach((uid) => batch.set(doc(collection(db, 'notifications')), {
      userId: uid, type: 'ANNOUNCEMENT', title: `Live quiz: ${quiz.title}`,
      message: `${quiz.clubName} is starting a live quiz at ${quiz.eventName}. Join now!`,
      data: { link: `/quiz/${quiz.quizId}`, clubId: quiz.clubId, eventId: quiz.eventId },
      isRead: false, createdAt: Timestamp.now(), retryCount: 0,
    }));
    await batch.commit();
  }
}

export const startQuestion = (quizId: string, index: number) =>
  updateDoc(quizRef(quizId), { phase: 'question', currentIndex: index, phaseStartedAt: serverTimestamp() });

/** Close a question: score it, reveal the right answer. */
export async function revealQuestion(quiz: Quiz, key: number[]) {
  const idx = quiz.currentIndex;
  const correct = key[idx];
  const points = quiz.questions[idx]?.points || 10;
  const startedMs = quiz.phaseStartedAt?.toMillis?.() || Date.now();
  const snap = await getDocs(query(collection(db, 'quizzes', quiz.quizId, 'answers'), where('qIndex', '==', idx)));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => {
    const a = d.data() as any;
    const ok = a.choice === correct;
    const ms = Math.max(0, (a.answeredAt?.toMillis?.() || startedMs) - startedMs);
    batch.set(doc(db, 'quizzes', quiz.quizId, 'scores', a.uid), {
      name: a.name || 'Student', points: increment(ok ? points : 0), correct: increment(ok ? 1 : 0), timeMs: increment(ok ? ms : 0),
    }, { merge: true });
  });
  batch.update(quizRef(quiz.quizId), { phase: 'reveal', [`revealed.${idx}`]: correct, phaseStartedAt: serverTimestamp() });
  await batch.commit();
}

export const showLeaderboard = (quizId: string) => updateDoc(quizRef(quizId), { phase: 'leaderboard', phaseStartedAt: serverTimestamp() });

/** Last question done: final standings, winner + runner-up badges in the club. */
export async function finishQuiz(quiz: Quiz, by: { userId: string; name: string }): Promise<{ winner?: QuizPlace; runnerUp?: QuizPlace }> {
  const snap = await getDocs(collection(db, 'quizzes', quiz.quizId, 'scores'));
  const ranked = rankScores(snap.docs.map((d) => ({ ...(d.data() as any), uid: d.id }) as QuizScore)).filter((s) => s.points > 0);
  const place = (s?: QuizScore): QuizPlace | undefined => (s ? { uid: s.uid, name: s.name, points: s.points } : undefined);
  const winner = place(ranked[0]);
  const runnerUp = place(ranked[1]);
  await updateDoc(quizRef(quiz.quizId), { status: 'ENDED', phase: 'final', winner: winner || null, runnerUp: runnerUp || null, phaseStartedAt: serverTimestamp() });

  const make = async (suffix: 'winner' | 'runner', who?: QuizPlace) => {
    if (!who) return;
    const badge: ClubBadge = {
      badgeId: `quiz_${quiz.quizId}_${suffix}`, clubId: quiz.clubId, clubName: quiz.clubName,
      name: `${suffix === 'winner' ? 'Quiz Winner' : 'Quiz Runner-up'}: ${quiz.title}`.slice(0, 60),
      description: `${suffix === 'winner' ? 'Won' : 'Came second in'} the live quiz "${quiz.title}" at ${quiz.eventName}.`.slice(0, 200),
      kind: 'SPECIAL',
      design: suffix === 'winner'
        ? { mode: 'designed', shape: 'star', color: '#f59e0b', color2: '#fde68a', icon: '🏆', label: 'WINNER' }
        : { mode: 'designed', shape: 'circle', color: '#64748b', color2: '#e2e8f0', icon: '🥈', label: 'RUNNER-UP' },
      createdBy: by.userId,
    };
    await saveClubBadge(badge);
    await awardBadge(badge, [{ userId: who.uid, name: who.name }], by);
  };
  try { await make('winner', winner); await make('runner', runnerUp); } catch (e) { console.warn('Could not award quiz badges:', e); }
  return { winner, runnerUp };
}

// ─────────────── playing (students) ───────────────

export const joinQuiz = (quizId: string, user: { userId: string; name: string }) =>
  setDoc(doc(db, 'quizzes', quizId, 'participants', user.userId), { name: user.name.slice(0, 80), joinedAt: serverTimestamp() });

export async function isJoined(quizId: string, uid: string) {
  return (await getDoc(doc(db, 'quizzes', quizId, 'participants', uid))).exists();
}

export const submitAnswer = (quizId: string, qIndex: number, choice: number, user: { userId: string; name: string }) =>
  setDoc(doc(db, 'quizzes', quizId, 'answers', `${user.userId}_${qIndex}`), {
    uid: user.userId, name: user.name.slice(0, 80), qIndex, choice, answeredAt: serverTimestamp(),
  });

export async function myAnswer(quizId: string, uid: string, qIndex: number): Promise<number | null> {
  const s = await getDoc(doc(db, 'quizzes', quizId, 'answers', `${uid}_${qIndex}`));
  return s.exists() ? ((s.data() as any).choice as number) : null;
}
