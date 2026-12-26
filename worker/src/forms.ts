/**
 * Forms: everyone's answers added up, without names, for students and club managers. They can't read each
 * other's responses, so this Worker counts them. The question types and answer codes are the app's own
 * (src/utils/formLogic.ts), so both sides always agree.
 */
import { formState, isClosed, tallyKeys } from '../../src/utils/formLogic.ts';
import type { ChoiceAnswer, Counts, FormItem } from '../../src/utils/formLogic.ts';
import type { FirestoreRest } from './firestore.ts';

export interface FormSummary {
  total: number;
  counts: Counts;
  texts: Record<string, string[]>;
  at: number;
}

/** Shown to the user as is. */
export class FormSummaryError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** Count queries per run (the free plan allows 50 outgoing requests per run). */
export const COUNTS_PER_RUN = 40;
const TEXTS_SHOWN = 100;
const RESPONSES = { from: [{ collectionId: 'responses' }] };

const time = (v: any) => (v && typeof v.__ts === 'number' ? { toMillis: () => v.__ts as number } : null);
const timing = (f: Record<string, any>) => ({ status: f.status, startAt: time(f.startAt), endAt: time(f.endAt) });

/** How many responses contain each answer code (about 1 read per code). */
export const countCodes = (fs: FirestoreRest, formId: string, codes: string[]): Promise<number[]> =>
  Promise.all(codes.map((code) => fs.count({
    ...RESPONSES,
    where: { fieldFilter: { field: { fieldPath: 'tally' }, op: 'ARRAY_CONTAINS', value: { stringValue: code } } },
  }, `forms/${formId}`)));

/**
 * Counts everything, and says how long the result may be reused (`waitMs`). The wait grows with the number of
 * database reads it took, so one form can never use more than about 3,000 of the 50,000 free daily reads.
 */
export async function buildFormSummary(
  fs: FirestoreRest,
  formId: string,
  count: (codes: string[]) => Promise<number[]> = (codes) => countCodes(fs, formId, codes),
  now = Date.now()
): Promise<{ summary: FormSummary; waitMs: number }> {
  const form = (await fs.getDoc(`forms/${formId}`))?.data;
  if (!form) throw new FormSummaryError(404, 'This form no longer exists.');
  const closed = isClosed(formState(timing(form), now));
  if (form.status === 'DRAFT' || !['SUMMARY', 'FULL'].includes(form.results)) throw new FormSummaryError(403, "Everyone's responses to this form are not shared.");
  // Seeing the most popular answer would give a running quiz away.
  if (form.kind === 'QUIZ' && !closed) throw new FormSummaryError(403, "Everyone's responses are shown after the quiz closes.");

  const parent = `forms/${formId}`;
  const items = (form.items || []) as FormItem[];
  const codes = items.flatMap(tallyKeys);
  const total = await fs.count(RESPONSES, parent);
  const counts: Counts = {};
  let reads = 2 + Math.ceil(total / 1000);
  if (total <= Math.max(COUNTS_PER_RUN, Math.min(codes.length, 200))) {
    // Few responses: reading their codes is cheaper than one count per code.
    const known = new Set(codes);
    for (const r of await fs.runQuery({ ...RESPONSES, select: { fields: [{ fieldPath: 'tally' }] } }, parent)) {
      for (const code of new Set((r.data.tally || []) as string[])) if (known.has(code)) counts[code] = (counts[code] || 0) + 1;
    }
    reads += total;
  } else {
    (await count(codes)).forEach((n, i) => { if (n) counts[codes[i]] = n; });
    reads += codes.length;
  }

  const texts: Record<string, string[]> = {};
  if (form.results === 'FULL' && total) {
    const latest = await fs.runQuery({
      ...RESPONSES, select: { fields: [{ fieldPath: 'answers' }] },
      orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'DESCENDING' }], limit: TEXTS_SHOWN,
    }, parent);
    for (const q of items) {
      const written = latest.map((r) => {
        const a = r.data.answers?.[q.id];
        return q.type === 'TEXT' || q.type === 'DATE' ? a : q.type === 'CHOICE' ? (a as ChoiceAnswer | undefined)?.x : undefined;
      }).filter((t): t is string => typeof t === 'string' && !!t.trim());
      if (written.length) texts[q.id] = written;
    }
    reads += latest.length;
  }
  const waitMs = closed ? 24 * 3600_000 : Math.min(6 * 3600_000, Math.max(300_000, reads * 30_000));
  return { summary: { total, counts, texts, at: now }, waitMs };
}

/** May students upload files for this form right now? */
export async function formTakesFiles(fs: FirestoreRest, formId: string, now = Date.now()): Promise<boolean> {
  const f = (await fs.getDoc(`forms/${formId}`, ['status', 'startAt', 'endAt', 'items']))?.data;
  return !!f && formState(timing(f), now) === 'OPEN' && (f.items || []).some((i: FormItem) => i.type === 'FILE');
}
