/**
 * Forms (Admin → Forms): the admin builds a form, students and club managers fill it in.
 *
 *   forms/{formId}                     the form itself (students can open it once it is published and has started)
 *   forms/{formId}/private/key         right answers of a quiz (admins; a student only after submitting)
 *   forms/{formId}/responses/{uid}     one person's answers ({uid}_2, {uid}_3 … when several are allowed)
 *   forms/{formId}/starts/{uid}        when they started, for forms with a time limit
 *   publicStats/forms                  a short list of every published form, so listing them costs ONE read
 *
 * Everyone listens to that list, which is how closing a form reaches people who have it open.
 */
import { useEffect, useState } from 'react';
import {
  DocumentSnapshot, Timestamp, collection, deleteDoc, deleteField, doc, getCountFromServer, getDoc, getDocFromCache, getDocs, limit,
  onSnapshot, orderBy, query, runTransaction, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { auth, db } from './firebase';
import { audit } from '../repositories/auditRepository';
import { User } from '../types';
import { createAnnouncement, workerPost } from './adminConsoleService';
import { isWorkerConfigured } from './workerClient';
import { Answers, Counts, FormItem, FormKey, FormTiming, cleanBranches, collectAnswers, isQuestion, newItem, tallyOf } from '../utils/formLogic';

/** What everyone may see of other people's answers: nothing, totals only, or totals and written answers. Never names. */
export type SharedResults = 'NONE' | 'SUMMARY' | 'FULL';

export interface CampusForm extends FormTiming {
  id: string;
  kind: 'FORM' | 'QUIZ';
  title: string;
  description: string;
  theme: string;
  coverUrl: string;
  items: FormItem[];
  startAt: Timestamp | null;
  endAt: Timestamp | null;
  /** Minutes allowed after pressing Start. 0 = no limit. */
  timeLimit: number;
  closedMessage: string;
  thankYou: string;
  onePerPerson: boolean;
  allowEdit: boolean;
  shuffle: boolean;
  hideNumbers: boolean;
  showProgress: boolean;
  results: SharedResults;
  /** Quizzes: show the score and the right answers after submitting. */
  showMarks: boolean;
  createdBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  publishedAt: Timestamp | null;
  closedAt: Timestamp | null;
}

/** One line of the published list. */
export interface FormMeta extends Pick<CampusForm,
  'id' | 'kind' | 'title' | 'description' | 'theme' | 'status' | 'startAt' | 'endAt' | 'timeLimit' | 'closedMessage' | 'onePerPerson' | 'results' | 'publishedAt' | 'closedAt'> {
  questions: number;
  /** updatedAt of the form (ms): tells whether a copy saved on this device is still current. */
  rev: number;
}

export interface FormResponse {
  id: string;
  uid: string;
  name: string;
  email: string;
  collegeId: string;
  branch: string;
  role: string;
  answers: Answers;
  tally: string[];
  /** Time spent filling it in. */
  seconds: number;
  submittedAt: Timestamp;
  updatedAt: Timestamp;
}

export const CLOSED_TEXT = 'This form is currently not accepting responses.';
export const THANKS_TEXT = 'Your response was submitted.';
export const MAX_RESPONSES_EACH = 20;

const DEFAULTS: Omit<CampusForm, 'id' | 'createdBy' | 'createdAt' | 'updatedAt'> = {
  kind: 'FORM', title: '', description: '', theme: 'crimson', coverUrl: '', items: [], status: 'DRAFT', startAt: null, endAt: null, timeLimit: 0,
  closedMessage: '', thankYou: '', onePerPerson: true, allowEdit: false, shuffle: false, hideNumbers: false, showProgress: true, results: 'SUMMARY',
  showMarks: true, publishedAt: null, closedAt: null,
};

const LIST = () => doc(db, 'publicStats', 'forms');
const formRef = (id: string) => doc(db, 'forms', id);
const keyRef = (id: string) => doc(db, 'forms', id, 'private', 'key');
const responsesOf = (id: string) => collection(db, 'forms', id, 'responses');
const ms = (t: any): number => t?.toMillis?.() || 0;
/** Firestore refuses `undefined`; items are plain data, so this only drops the empty fields. */
const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

const toForm = (snap: DocumentSnapshot): CampusForm => ({ ...DEFAULTS, ...(snap.data() as any), id: snap.id });
const toResponse = (snap: DocumentSnapshot): FormResponse => {
  const d = snap.data({ serverTimestamps: 'estimate' }) as any;
  return { ...d, id: snap.id, answers: d.answers || {}, tally: d.tally || [] };
};

const toMeta = (f: CampusForm): Omit<FormMeta, 'id'> => ({
  kind: f.kind, title: f.title.trim(), description: f.description.trim().slice(0, 200), theme: f.theme, status: f.status, startAt: f.startAt, endAt: f.endAt,
  timeLimit: f.timeLimit, closedMessage: f.closedMessage, onePerPerson: f.onePerPerson, results: f.results, publishedAt: f.publishedAt, closedAt: f.closedAt,
  questions: f.items.filter(isQuestion).length, rev: ms(f.updatedAt),
});

export const formLink = (id: string) => `${window.location.origin}/forms/${id}`;
export const fullName = (u: User) => `${u.profile?.firstName || ''} ${u.profile?.lastName || ''}`.trim();

// ─────────────── for students and club managers ───────────────

/** Every published form, live and newest first. null while loading. */
export function useFormList(): { forms: FormMeta[] | null; failed: boolean } {
  const [state, setState] = useState<{ forms: FormMeta[] | null; failed: boolean }>({ forms: null, failed: false });
  useEffect(() => onSnapshot(LIST(), (snap) => {
    const forms = Object.entries((snap.data()?.forms || {}) as Record<string, FormMeta>)
      .map(([id, m]) => ({ ...m, id }))
      .sort((a, b) => ms(b.publishedAt) - ms(a.publishedAt));
    setState({ forms, failed: false });
  }, (e) => {
    console.error('Forms list failed:', e);
    setState((s) => ({ forms: s.forms || [], failed: true }));
  }), []);
  return state;
}

/** The form, from this device's copy when that is still current (`rev` from the list). */
export async function getForm(id: string, rev?: number): Promise<CampusForm | null> {
  if (rev) {
    const saved = await getDocFromCache(formRef(id)).catch(() => null);
    if (saved?.exists() && ms(saved.data().updatedAt) === rev) return toForm(saved);
  }
  const snap = await getDoc(formRef(id));
  return snap.exists() ? toForm(snap) : null;
}

// What this person has submitted, remembered for a few minutes so moving between pages costs nothing.
const mine = new Map<string, { at: number; list: FormResponse[] }>();
const FRESH_MS = 5 * 60_000;

/** My own responses to a form, oldest first. */
export async function getMyResponses(form: { id: string; onePerPerson: boolean }, uid: string): Promise<FormResponse[]> {
  const hit = mine.get(`${form.id}/${uid}`);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.list;
  let list: FormResponse[];
  if (form.onePerPerson) {
    const snap = await getDoc(doc(responsesOf(form.id), uid));
    list = snap.exists() ? [toResponse(snap)] : [];
  } else {
    const snap = await getDocs(query(responsesOf(form.id), where('uid', '==', uid)));
    list = snap.docs.map(toResponse).sort((a, b) => ms(a.submittedAt) - ms(b.submittedAt));
  }
  mine.set(`${form.id}/${uid}`, { at: Date.now(), list });
  return list;
}

/** Have I answered it? Uses this device's own copy of my response first, so forms already filled in cost no read. */
export async function haveAnswered(formId: string, uid: string): Promise<boolean> {
  const hit = mine.get(`${formId}/${uid}`);
  if (hit && Date.now() - hit.at < FRESH_MS) return hit.list.length > 0;
  const saved = await getDocFromCache(doc(responsesOf(formId), uid)).catch(() => null);
  if (saved?.exists()) return true;
  return (await getMyResponses({ id: formId, onePerPerson: true }, uid)).length > 0;
}

export class FormError extends Error {}

const denied = (e: any) => e?.code === 'permission-denied';

/**
 * Sends the answers. Uses a transaction because that either reaches the server or fails: an ordinary write
 * made while offline would be queued and could be refused later, long after the student was told it was sent.
 */
export async function submitResponse(form: CampusForm, user: User, raw: Answers, opts: { seconds: number; editing?: FormResponse; earlier?: FormResponse[] }): Promise<FormResponse> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new FormError("You're offline. Your answers are kept on this device: connect to the internet and submit again.");
  }
  const { answers } = collectAnswers(form.items, raw);
  const tally = form.items.flatMap((i) => tallyOf(i, answers[i.id]));
  const { editing, earlier = [] } = opts;
  const now = Timestamp.now();

  const used = earlier.map((r) => Number(r.id.slice(user.userId.length + 1)) || 1);
  const next = used.length ? Math.max(...used) + 1 : 1;
  const id = editing?.id || (next === 1 ? user.userId : `${user.userId}_${next}`);
  const ref = doc(responsesOf(form.id), id);
  const person = (u: User) => ({
    uid: u.userId, name: fullName(u), email: auth.currentUser?.email || u.email, collegeId: u.profile?.collegeId ?? '',
    branch: String(u.profile?.branch || '').slice(0, 80), role: u.role,
  });
  const send = (who: ReturnType<typeof person>) => runTransaction(db, async (tx) => {
    if (editing) tx.update(ref, { answers: plain(answers), tally, updatedAt: serverTimestamp() });
    else tx.set(ref, { ...who, answers: plain(answers), tally, seconds: opts.seconds, submittedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  });

  let who = person(user);
  try {
    try {
      await send(who);
    } catch (e) {
      if (!denied(e) || editing) throw e;
      // The name, college ID or role may have changed since this person signed in: try once with the current profile.
      const fresh = await getDoc(doc(db, 'users', user.userId));
      const latest = person({ ...user, ...(fresh.data() as User), userId: user.userId });
      if (JSON.stringify(latest) === JSON.stringify(who)) throw e;
      who = latest;
      await send(who);
    }
  } catch (e: any) {
    if (denied(e)) {
      mine.delete(`${form.id}/${user.userId}`);
      const already = !editing && form.onePerPerson && (await getMyResponses(form, user.userId).catch(() => [])).length > 0;
      throw new FormError(already ? 'You have already answered this form.' : 'This form is no longer accepting responses, so your answers were not sent.');
    }
    if (e?.code === 'unavailable') throw new FormError("Couldn't reach the server. Your answers are kept on this device: check your connection and submit again.");
    throw e;
  }
  const saved: FormResponse = editing
    ? { ...editing, answers, tally, updatedAt: now }
    : { ...who, id, answers, tally, seconds: opts.seconds, submittedAt: now, updatedAt: now };
  mine.set(`${form.id}/${user.userId}`, { at: Date.now(), list: editing ? earlier.map((r) => (r.id === id ? saved : r)) : [...earlier, saved] });
  return saved;
}

/** Forms with a time limit: when this person pressed Start (server time), or null if they haven't. */
export async function getStart(formId: string, uid: string): Promise<number | null> {
  const snap = await getDoc(doc(db, 'forms', formId, 'starts', uid));
  return snap.exists() ? ms(snap.data().at) : null;
}

/** Starts the clock. `behind` is how far this device's clock is behind the server's. */
export async function startClock(formId: string, uid: string): Promise<{ at: number; behind: number }> {
  await setDoc(doc(db, 'forms', formId, 'starts', uid), { at: serverTimestamp() });
  const now = Date.now();
  const at = (await getStart(formId, uid)) || now;
  return { at, behind: at - now };
}

/** A quiz's right answers. Students get them only after submitting, and only if the admin shows marks. */
export async function getKey(formId: string): Promise<FormKey> {
  const snap = await getDoc(keyRef(formId));
  return snap.exists() ? (snap.data() as FormKey) : {};
}

export interface Summary {
  total: number;
  counts: Counts;
  /** Written answers per question, newest first (only when the admin shares them). */
  texts: Record<string, string[]>;
  /** When it was counted (ms). */
  at: number;
}

/** Everyone's answers added up, without names. Counted by the Worker, because students can't read each other's responses. */
export async function getSummary(formId: string): Promise<Summary> {
  if (!isWorkerConfigured()) throw new FormError("Everyone's responses can't be shown here, because the server part of ClubConnect isn't set up.");
  return workerPost('/forms/summary', { formId });
}

// ─────────────── for admins ───────────────

export const ADMIN_LIST_LIMIT = 200;

export async function listForms(): Promise<CampusForm[]> {
  const snap = await getDocs(query(collection(db, 'forms'), orderBy('updatedAt', 'desc'), limit(ADMIN_LIST_LIMIT)));
  return snap.docs.map(toForm);
}

export const countResponses = async (id: string) => (await getCountFromServer(responsesOf(id))).data().count;

/** A new draft, saved straight away so nothing gets lost. */
export async function createForm(kind: CampusForm['kind'], uid: string, from?: { form: CampusForm; key: FormKey }): Promise<string> {
  const ref = doc(collection(db, 'forms'));
  const now = Timestamp.now();
  const base: Omit<CampusForm, 'id'> = {
    ...DEFAULTS, kind, title: kind === 'QUIZ' ? 'Untitled quiz' : 'Untitled form', items: [newItem('CHOICE')],
    results: kind === 'QUIZ' ? 'NONE' : 'SUMMARY',
    createdBy: uid, createdAt: now, updatedAt: now,
  };
  if (from) {
    const { id: _id, ...copy } = from.form;
    Object.assign(base, copy, {
      title: `${copy.title.trim()} (copy)`.slice(0, 90), status: 'DRAFT', startAt: null, endAt: null, publishedAt: null, closedAt: null,
      createdBy: uid, createdAt: now, updatedAt: now,
    });
  }
  const batch = writeBatch(db);
  batch.set(ref, { ...base, items: plain(base.items) });
  if (from && kind === 'QUIZ') batch.set(keyRef(ref.id), from.key);
  await batch.commit();
  return ref.id;
}

/**
 * Saves the whole form, and its line in the published list. `expect` is the updatedAt this admin started from: if
 * another admin saved in the meantime, nothing is overwritten.
 */
export async function saveForm(form: CampusForm, key: FormKey, expect: number): Promise<CampusForm> {
  const next: CampusForm = {
    ...form,
    title: form.title.slice(0, 90),
    items: cleanBranches(form.items),
    // One clock per person, and a quiz can't be changed once its answers are shown.
    onePerPerson: form.onePerPerson || form.timeLimit > 0,
    allowEdit: form.allowEdit && form.kind !== 'QUIZ' && !form.timeLimit,
    updatedAt: Timestamp.now(),
  };
  const { id, ...data } = next;
  await runTransaction(db, async (tx) => {
    const now = await tx.get(formRef(id));
    if (!now.exists()) throw new FormError('This form was deleted by another admin.');
    if (ms(now.data().updatedAt) !== expect) throw new FormError('Another admin changed this form. Reload the page to get their version before you edit it.');
    tx.set(formRef(id), { ...data, items: plain(data.items) });
    if (next.kind === 'QUIZ') tx.set(keyRef(id), key);
    if (next.status !== 'DRAFT') tx.set(LIST(), { forms: { [id]: toMeta(next) } }, { merge: true });
  });
  if (next.status !== 'DRAFT') refreshSummary(id);
  return next;
}

/** Makes the students' summary count again, after a change to the form or its responses. */
export function refreshSummary(formId: string): void {
  if (isWorkerConfigured()) workerPost('/forms/summary', { formId, reset: true }).catch((e) => console.warn('Summary refresh failed:', e));
}

/** Phone notification to everyone who turned them on. The dashboards show forms anyway, with or without it. */
export async function notifyPhones(form: CampusForm, uid: string, what: 'open' | 'closed'): Promise<void> {
  const by = form.endAt && ms(form.endAt) > Date.now() ? ` Closes ${fmtWhen(form.endAt)}.` : '';
  await createAnnouncement({
    title: what === 'open' ? `New ${form.kind === 'QUIZ' ? 'quiz' : 'form'}: ${form.title}` : `Closed: ${form.title}`,
    body: what === 'open' ? `Open ClubConnect to fill it in.${by}` : form.closedMessage || CLOSED_TEXT,
    audience: { type: 'all' }, push: true, sendAt: Timestamp.now(), createdBy: uid, link: `/forms/${form.id}`,
  }, true);
}

export const logForm = (action: 'FORM_PUBLISHED' | 'FORM_CLOSED' | 'FORM_REOPENED' | 'FORM_DELETED', form: CampusForm, text: string) =>
  audit(action, 'SYSTEM', form.id, `${text} "${form.title}"`);

/** Deletes the form with every response. Students stop seeing it first. */
export async function deleteForm(form: CampusForm): Promise<void> {
  if (form.status !== 'DRAFT') {
    const batch = writeBatch(db);
    batch.update(formRef(form.id), { status: 'CLOSED', updatedAt: Timestamp.now() });
    batch.set(LIST(), { forms: { [form.id]: deleteField() } }, { merge: true });
    await batch.commit();
  }
  for (const part of ['responses', 'starts']) {
    for (;;) {
      const snap = await getDocs(query(collection(db, 'forms', form.id, part), limit(400)));
      if (snap.empty) break;
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }
  const last = writeBatch(db);
  last.delete(keyRef(form.id));
  last.delete(formRef(form.id));
  await last.commit();
  logForm('FORM_DELETED', form, 'Deleted the form');
}

export async function deleteResponse(formId: string, r: FormResponse): Promise<void> {
  await deleteDoc(doc(responsesOf(formId), r.id));
  // With a time limit, the person can only answer again if their clock is cleared too.
  await deleteDoc(doc(db, 'forms', formId, 'starts', r.uid)).catch(() => undefined);
  audit('FORM_RESPONSE_DELETED', 'SYSTEM', formId, `Deleted the response of ${r.name || r.email}`);
}

export { responsesOf, toResponse };

// ─────────────── shared wording ───────────────

export const fmtWhen = (t: { toMillis: () => number } | number | null | undefined): string => {
  const v = typeof t === 'number' ? t : t?.toMillis();
  return v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
};

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)];
  if (h) return `${h} h ${m} min`;
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/** The current time, refreshed every few seconds, so forms open and close on screen at the right moment. */
export function useNow(everyMs = 5000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
