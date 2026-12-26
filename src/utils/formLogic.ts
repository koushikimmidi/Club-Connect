/**
 * Everything about a form that needs neither the screen nor the database: what a question can hold, which
 * questions a person sees (branching), checking answers, counting them, and turning them into rows.
 */

export type QuestionType = 'CHOICE' | 'TEXT' | 'RATING' | 'DATE' | 'RANKING' | 'LIKERT' | 'FILE' | 'NPS';
export type FileKind = 'PDF' | 'WORD' | 'EXCEL' | 'PPT' | 'IMAGE' | 'VIDEO' | 'AUDIO';
export type RatingSymbol = 'STAR' | 'NUMBER' | 'HEART' | 'THUMB' | 'SMILE';
export type NumberOp = 'ANY' | 'GT' | 'GTE' | 'LT' | 'LTE' | 'EQ' | 'NEQ' | 'BETWEEN' | 'NOT_BETWEEN' | 'WHOLE';

export interface FormOption {
  id: string;
  text: string;
  /** Branching: where this answer leads. Missing = the next question. */
  goTo?: string;
}

/** What a written answer must look like. */
export interface TextRule {
  kind: 'NUMBER' | 'TEXT' | 'LENGTH' | 'EMAIL' | 'URL';
  op?: NumberOp | 'CONTAINS' | 'NOT_CONTAINS' | 'MIN' | 'MAX';
  a?: number;
  b?: number;
  text?: string;
}

/** One entry of a form: a question, or a SECTION that starts a new page. */
export interface FormItem {
  id: string;
  type: QuestionType | 'SECTION';
  title: string;
  subtitle?: string;
  imageUrl?: string;
  required?: boolean;
  /** Branching: END, or the id of a later item. Missing = the next one. On a section: where to go after it. */
  goTo?: string;
  options?: FormOption[]; // CHOICE, RANKING
  multiple?: boolean; // CHOICE
  dropdown?: boolean;
  other?: boolean;
  otherGoTo?: string;
  shuffleOptions?: boolean;
  pick?: { op: 'EXACTLY' | 'AT_MOST'; n: number };
  long?: boolean; // TEXT
  rule?: TextRule;
  levels?: number; // RATING
  symbol?: RatingSymbol;
  low?: string; // RATING and NPS: labels for the two ends
  high?: string;
  statements?: FormOption[]; // LIKERT
  columns?: FormOption[];
  maxFiles?: number; // FILE
  maxMb?: number;
  fileTypes?: FileKind[];
  points?: number; // quizzes
  locked?: boolean; // stays in place when the form's questions are shuffled
}

export interface ChoiceAnswer {
  /** Chosen option ids (OTHER when they wrote their own). */
  o: string[];
  /** The text they wrote under "Other". */
  x?: string;
}
export interface FileAnswer {
  url: string;
  name: string;
  size: number;
}
/** CHOICE: ChoiceAnswer · TEXT, DATE: string · RATING, NPS: number · RANKING: option ids in order · LIKERT: statement id → column id · FILE: files */
export type Answer = string | number | string[] | ChoiceAnswer | Record<string, string> | FileAnswer[];
export type Answers = Record<string, Answer>;

/** Quiz answer key: right option ids (CHOICE) or accepted texts (TEXT). Kept away from students until they submit. */
export type FormKey = Record<string, string[]>;

export const END = 'END';
export const OTHER = 'other';
export const MAX_QUESTIONS = 100;
export const MAX_OPTIONS = 60;
export const MAX_RANKED = 10;
export const MAX_TEXT = 4000;

export const TYPE_LABEL: Record<FormItem['type'], string> = {
  CHOICE: 'Choice', TEXT: 'Text', RATING: 'Rating', DATE: 'Date', RANKING: 'Ranking', LIKERT: 'Likert',
  FILE: 'File upload', NPS: 'Net Promoter Score', SECTION: 'Section',
};

export const FILE_KINDS: Record<FileKind, { label: string; ext: string[] }> = {
  PDF: { label: 'PDF', ext: ['pdf'] },
  WORD: { label: 'Word', ext: ['doc', 'docx', 'dot', 'dotx', 'docm'] },
  EXCEL: { label: 'Excel', ext: ['xls', 'xlsx', 'xlsm', 'csv'] },
  PPT: { label: 'PowerPoint', ext: ['ppt', 'pptx', 'pps', 'ppsx', 'pptm'] },
  IMAGE: { label: 'Image', ext: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp'] },
  VIDEO: { label: 'Video', ext: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v', '3gp'] },
  AUDIO: { label: 'Audio', ext: ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'wma'] },
};

export const isQuestion = (i: FormItem) => i.type !== 'SECTION';

/** Short id that is safe as a Firestore field name (starts with a letter). */
export function newId(): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz';
  const all = abc + '0123456789';
  let id = abc[Math.floor(Math.random() * abc.length)];
  while (id.length < 8) id += all[Math.floor(Math.random() * all.length)];
  return id;
}

const option = (text: string): FormOption => ({ id: newId(), text });

export function newItem(type: FormItem['type']): FormItem {
  const base: FormItem = { id: newId(), type, title: '' };
  switch (type) {
    case 'CHOICE': return { ...base, options: [option('Option 1'), option('Option 2')] };
    case 'RATING': return { ...base, levels: 5, symbol: 'STAR' };
    case 'RANKING': return { ...base, options: [option('Option 1'), option('Option 2'), option('Option 3')] };
    case 'LIKERT': return {
      ...base,
      statements: [option('Statement 1'), option('Statement 2')],
      columns: ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'].map(option),
    };
    case 'FILE': return { ...base, maxFiles: 1, maxMb: 10, fileTypes: [] };
    case 'NPS': return { ...base, title: 'How likely are you to recommend us to a friend?', low: 'Not at all likely', high: 'Extremely likely' };
    default: return base;
  }
}

/** A copy with new ids, so its answers stay separate. Its own branching is dropped (it pointed forward from the original). */
export function copyItem(item: FormItem): { item: FormItem; ids: Record<string, string> } {
  const ids: Record<string, string> = {};
  const fresh = (list?: FormOption[]) => list?.map((o) => {
    const id = newId();
    ids[o.id] = id;
    return { id, text: o.text };
  });
  const { goTo: _g, otherGoTo: _o, ...rest } = item;
  return { ids, item: { ...rest, id: newId(), options: fresh(item.options), statements: fresh(item.statements), columns: fresh(item.columns) } };
}

// ─────────────── when a form is open ───────────────

type TimeLike = { toMillis: () => number };
export interface FormTiming {
  status: 'DRAFT' | 'OPEN' | 'CLOSED';
  startAt?: TimeLike | null;
  endAt?: TimeLike | null;
  closedAt?: TimeLike | null;
}
export type FormState = 'DRAFT' | 'SCHEDULED' | 'OPEN' | 'ENDED' | 'CLOSED';

/** SCHEDULED: published but its start time hasn't come. ENDED: its end time has passed. CLOSED: an admin closed it. */
export function formState(f: FormTiming, now = Date.now()): FormState {
  if (f.status !== 'OPEN') return f.status;
  if (f.endAt && now >= f.endAt.toMillis()) return 'ENDED';
  if (f.startAt && now < f.startAt.toMillis()) return 'SCHEDULED';
  return 'OPEN';
}
export const isClosed = (s: FormState) => s === 'CLOSED' || s === 'ENDED';

/** When it stopped taking answers (ms), or null while it still does. */
export function closedOn(f: FormTiming, now = Date.now()): number | null {
  const s = formState(f, now);
  if (s === 'ENDED') return f.endAt!.toMillis();
  return s === 'CLOSED' ? f.closedAt?.toMillis() ?? null : null;
}

// ─────────────── the way through a form ───────────────

const hasBranches = (i: FormItem) => !!i.otherGoTo || !!i.options?.some((o) => o.goTo);
export const usesBranching = (items: FormItem[]) => items.some((i) => !!i.goTo || hasBranches(i));
export const usesSections = (items: FormItem[]) => items.some((i) => i.type === 'SECTION');

/** Where an item may lead: only to something after it. */
export const targetsAfter = (items: FormItem[], id: string) => items.slice(items.findIndex((i) => i.id === id) + 1);

/** Drops branches that no longer lead forward (after moving or deleting questions). `keep: false` drops them all. */
export function cleanBranches(items: FormItem[], keep = true): FormItem[] {
  return items.map((item, n) => {
    const later = new Set([END, ...items.slice(n + 1).map((i) => i.id)]);
    const ok = (goTo?: string) => (keep && goTo && later.has(goTo) ? goTo : undefined);
    if (!item.goTo && !item.otherGoTo && !item.options?.some((o) => o.goTo)) return item;
    return { ...item, goTo: ok(item.goTo), otherGoTo: ok(item.otherGoTo), options: item.options?.map((o) => ({ ...o, goTo: ok(o.goTo) })) };
  });
}

export interface FormPageOf {
  section?: FormItem;
  questions: FormItem[];
}

/**
 * The pages this person sees, given what they have answered so far. A page is a section; branching only ever
 * jumps forward. `waiting`: a required question decides what comes next, so the rest stays hidden until it is answered.
 */
export function pagesFor(items: FormItem[], answers: Answers): { pages: FormPageOf[]; waiting: boolean } {
  const at = new Map(items.map((i, n) => [i.id, n]));
  const sectionOf: (FormItem | undefined)[] = [];
  items.forEach((i, n) => { sectionOf[n] = i.type === 'SECTION' ? i : sectionOf[n - 1]; });
  const target = (goTo: string | undefined, from: number) => {
    if (goTo === END) return items.length;
    const to = goTo ? at.get(goTo) : undefined;
    return to !== undefined && to > from ? to : undefined;
  };

  const pages: FormPageOf[] = [];
  let waiting = false;
  for (let n = 0; n < items.length;) {
    const item = items[n];
    const section = sectionOf[n];
    let page = pages[pages.length - 1];
    if (!page || page.section !== section) pages.push((page = { section, questions: [] }));
    let goTo: string | undefined;
    if (item.type !== 'SECTION') {
      page.questions.push(item);
      goTo = item.goTo;
      if (item.type === 'CHOICE' && !item.multiple && hasBranches(item)) {
        const picked = (answers[item.id] as ChoiceAnswer | undefined)?.o?.[0];
        if (!picked && item.required) { waiting = true; break; }
        goTo = picked === OTHER ? item.otherGoTo : item.options?.find((o) => o.id === picked)?.goTo;
      }
    }
    let next = target(goTo, n);
    // Leaving a section the normal way: its own "after this section" setting decides.
    if (next === undefined && (n + 1 >= items.length || items[n + 1].type === 'SECTION')) next = target(section?.goTo, n);
    n = next ?? n + 1;
  }
  return { pages, waiting };
}

/** Same order every time for the same person, different between people. `keep` stays where it is. */
export function shuffled<T>(list: T[], seed: string, keep: (t: T) => boolean = () => false): T[] {
  const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    // Mix the bits once more: without this, similar names would get similar orders.
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  };
  const moved = list.filter((x) => !keep(x)).map((x, i) => ({ x, r: hash(`${i}|${seed}`) })).sort((a, b) => a.r - b.r);
  let n = 0;
  return list.map((x) => (keep(x) ? x : moved[n++].x));
}

// ─────────────── answers ───────────────

const isId = (v: unknown): v is string => typeof v === 'string';

/** Links in answers are only trusted when they point to this app's own file storage. */
export function isFormFile(url: unknown): url is string {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' && u.hostname === 'res.cloudinary.com' && u.pathname.includes('/forms/');
  } catch {
    return false;
  }
}

/**
 * The answer as it should be saved or shown: trimmed, without choices that no longer exist, and undefined when
 * nothing is left. Also used on saved answers, so a tampered or outdated one can never break a page.
 */
export function tidyAnswer(item: FormItem, answer: unknown): Answer | undefined {
  if (answer === undefined || answer === null) return undefined;
  switch (item.type) {
    case 'CHOICE': {
      const a = answer as Partial<ChoiceAnswer>;
      const ok = new Set((item.options || []).map((o) => o.id));
      if (item.other) ok.add(OTHER);
      let o = [...new Set(Array.isArray(a.o) ? a.o.filter((id) => ok.has(id)) : [])];
      if (!item.multiple) o = o.slice(0, 1);
      if (!o.length) return undefined;
      const x = o.includes(OTHER) && typeof a.x === 'string' ? a.x.trim().slice(0, 500) : '';
      return x ? { o, x } : { o };
    }
    case 'TEXT': return typeof answer === 'string' && answer.trim() ? answer.trim().slice(0, MAX_TEXT) : undefined;
    case 'DATE': return typeof answer === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(answer) && !isNaN(Date.parse(answer)) ? answer : undefined;
    case 'RATING': return Number.isInteger(answer) && (answer as number) >= 1 && (answer as number) <= (item.levels || 5) ? (answer as number) : undefined;
    case 'NPS': return Number.isInteger(answer) && (answer as number) >= 0 && (answer as number) <= 10 ? (answer as number) : undefined;
    case 'RANKING': {
      const all = (item.options || []).map((o) => o.id);
      const order = Array.isArray(answer) ? [...new Set((answer as unknown[]).filter(isId).filter((id) => all.includes(id)))] : [];
      return order.length ? [...order, ...all.filter((id) => !order.includes(id))] : undefined;
    }
    case 'LIKERT': {
      const cols = new Set((item.columns || []).map((c) => c.id));
      const rows = (item.statements || []).map((s) => [s.id, (answer as Record<string, string>)[s.id]] as const).filter(([, c]) => cols.has(c));
      return rows.length ? Object.fromEntries(rows) : undefined;
    }
    case 'FILE': {
      const files = Array.isArray(answer) ? (answer as FileAnswer[]).filter((f) => f && isFormFile(f.url)) : [];
      return files.length
        ? files.slice(0, item.maxFiles || 1).map((f) => ({ url: f.url, name: String(f.name || 'File').slice(0, 150), size: Number(f.size) || 0 }))
        : undefined;
    }
    default: return undefined;
  }
}

/** All the answers of one response that still belong to a question of this form. */
export function tidyAnswers(items: FormItem[], raw: unknown): Answers {
  const out: Answers = {};
  for (const i of items) {
    const a = tidyAnswer(i, (raw as Answers | undefined)?.[i.id]);
    if (a !== undefined) out[i.id] = a;
  }
  return out;
}

const num = (s: string) => {
  const t = s.replace(/[,\s]/g, '');
  return /^[-+]?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : NaN;
};

/** Says what a written answer must look like: shown in the empty box and when it is wrong. */
export function ruleText(r: TextRule): string {
  const { a, b } = r;
  if (r.kind === 'EMAIL') return 'Enter an email address';
  if (r.kind === 'URL') return 'Enter a link, like https://example.com';
  if (r.kind === 'LENGTH') return r.op === 'MIN' ? `Enter at least ${a} characters` : `Enter at most ${a} characters`;
  if (r.kind === 'TEXT') return r.op === 'NOT_CONTAINS' ? `Enter an answer without "${r.text}"` : `Enter an answer that includes "${r.text}"`;
  switch (r.op) {
    case 'GT': return `Enter a number greater than ${a}`;
    case 'GTE': return `Enter a number that is ${a} or more`;
    case 'LT': return `Enter a number less than ${a}`;
    case 'LTE': return `Enter a number that is ${a} or less`;
    case 'EQ': return `Enter the number ${a}`;
    case 'NEQ': return `Enter a number other than ${a}`;
    case 'BETWEEN': return `Enter a number from ${a} to ${b}`;
    case 'NOT_BETWEEN': return `Enter a number below ${a} or above ${b}`;
    case 'WHOLE': return 'Enter a whole number';
    default: return 'Enter a number';
  }
}

function fitsRule(r: TextRule, value: string): boolean {
  if (r.kind === 'EMAIL') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  if (r.kind === 'URL') {
    try {
      const u = new URL(/^[a-z]+:\/\//i.test(value) ? value : `https://${value}`);
      return /^https?:$/.test(u.protocol) && u.hostname.includes('.') && !/\s/.test(value);
    } catch {
      return false;
    }
  }
  if (r.kind === 'LENGTH') return r.op === 'MIN' ? value.length >= (r.a ?? 0) : value.length <= (r.a ?? MAX_TEXT);
  if (r.kind === 'TEXT') return value.toLowerCase().includes((r.text || '').toLowerCase()) === (r.op !== 'NOT_CONTAINS');
  const n = num(value);
  if (!Number.isFinite(n)) return false;
  const a = r.a ?? 0;
  const b = r.b ?? 0;
  switch (r.op) {
    case 'GT': return n > a;
    case 'GTE': return n >= a;
    case 'LT': return n < a;
    case 'LTE': return n <= a;
    case 'EQ': return n === a;
    case 'NEQ': return n !== a;
    case 'BETWEEN': return n >= a && n <= b;
    case 'NOT_BETWEEN': return n < a || n > b;
    case 'WHOLE': return Number.isInteger(n);
    default: return true;
  }
}

/** What is wrong with this answer, or null when it can be submitted. */
export function answerProblem(item: FormItem, raw: Answer | undefined): string | null {
  const answer = tidyAnswer(item, raw);
  if (answer === undefined) {
    return item.required ? (item.type === 'FILE' ? 'Upload a file to continue.' : 'This question needs an answer.') : null;
  }
  if (item.type === 'CHOICE') {
    const { o, x } = answer as ChoiceAnswer;
    if (o.includes(OTHER) && !x) return 'Write your answer for "Other".';
    if (item.multiple && item.pick) {
      const { op, n } = item.pick;
      if (op === 'EXACTLY' && o.length !== n) return `Choose exactly ${n}. You chose ${o.length}.`;
      if (op === 'AT_MOST' && o.length > n) return `Choose at most ${n}. You chose ${o.length}.`;
    }
  }
  if (item.type === 'TEXT' && item.rule && !fitsRule(item.rule, answer as string)) return `${ruleText(item.rule)}.`;
  if (item.type === 'LIKERT' && item.required && Object.keys(answer as object).length < (item.statements || []).length) return 'Choose an answer in every row.';
  return null;
}

/** The answers to save: only from questions this person actually saw, plus what still needs fixing. */
export function collectAnswers(items: FormItem[], answers: Answers): { answers: Answers; problems: Record<string, string>; waiting: boolean } {
  const { pages, waiting } = pagesFor(items, answers);
  const seen = pages.flatMap((p) => p.questions);
  const problems: Record<string, string> = {};
  for (const q of seen) {
    const p = answerProblem(q, answers[q.id]);
    if (p) problems[q.id] = p;
  }
  return { answers: tidyAnswers(seen, answers), problems, waiting };
}

export const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

/** An answer in words. */
export function answerText(item: FormItem, answer: Answer | undefined): string {
  if (answer === undefined) return '';
  const name = (list: FormOption[] | undefined, id: string) => list?.find((o) => o.id === id)?.text || '';
  switch (item.type) {
    case 'CHOICE': {
      const { o, x } = answer as ChoiceAnswer;
      return o.map((id) => (id === OTHER ? x || 'Other' : name(item.options, id))).join('; ');
    }
    case 'RANKING': return (answer as string[]).map((id) => name(item.options, id)).join('; ');
    case 'LIKERT': return Object.entries(answer as Record<string, string>).map(([s, c]) => `${name(item.statements, s)}: ${name(item.columns, c)}`).join('\n');
    case 'FILE': return (answer as FileAnswer[]).map((f) => f.name).join('\n');
    case 'DATE': return fmtDay(answer as string);
    default: return String(answer);
  }
}

// ─────────────── counting ───────────────
// Each answer becomes short codes such as "q1.o2". Every response stores its own codes, so totals can be counted by
// the database without reading the responses (and without anyone's name). "q.#" means "answered this question".

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Every code a question can produce. */
export function tallyKeys(item: FormItem): string[] {
  const id = item.id;
  const options = (item.options || []).map((o) => o.id);
  switch (item.type) {
    case 'SECTION': return [];
    case 'CHOICE': return [...(item.multiple ? ['#'] : []), ...options, ...(item.other ? [OTHER] : [])].map((k) => `${id}.${k}`);
    case 'RATING': return range(1, item.levels || 5).map((v) => `${id}.${v}`);
    case 'NPS': return range(0, 10).map((v) => `${id}.${v}`);
    case 'RANKING': return options.flatMap((o) => range(1, options.length).map((place) => `${id}.${o}.${place}`));
    case 'LIKERT': return [`${id}.#`, ...(item.statements || []).flatMap((s) => (item.columns || []).map((c) => `${id}.${s.id}.${c.id}`))];
    default: return [`${id}.#`];
  }
}

/** The codes of one answer. */
export function tallyOf(item: FormItem, answer: Answer | undefined): string[] {
  if (answer === undefined || item.type === 'SECTION') return [];
  const id = item.id;
  switch (item.type) {
    case 'CHOICE': return [...(item.multiple ? ['#'] : []), ...(answer as ChoiceAnswer).o].map((k) => `${id}.${k}`);
    case 'RATING': case 'NPS': return [`${id}.${answer}`];
    case 'RANKING': return (answer as string[]).map((o, i) => `${id}.${o}.${i + 1}`);
    case 'LIKERT': return [`${id}.#`, ...Object.entries(answer as Record<string, string>).map(([s, c]) => `${id}.${s}.${c}`)];
    default: return [`${id}.#`];
  }
}

export type Counts = Record<string, number>;

export function countAnswers(items: FormItem[], all: Answers[]): Counts {
  const counts: Counts = {};
  for (const answers of all) {
    for (const i of items) for (const k of tallyOf(i, answers[i.id])) counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
}

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

/** How many people answered this question. */
export function answeredCount(item: FormItem, counts: Counts): number {
  const keys = tallyKeys(item);
  if (counts[`${item.id}.#`] !== undefined || keys[0] === `${item.id}.#`) return counts[`${item.id}.#`] || 0;
  if (item.type === 'RANKING') return sum((item.options || []).map((o) => counts[`${item.id}.${o.id}.1`] || 0)); // one first place each
  return sum(keys.map((k) => counts[k] || 0));
}

/** Average rating, or null when nobody answered. */
export function averageRating(item: FormItem, counts: Counts): number | null {
  const n = answeredCount(item, counts);
  return n ? sum(range(1, item.levels || 5).map((v) => v * (counts[`${item.id}.${v}`] || 0))) / n : null;
}

/** Net Promoter Score: the share of 9-10 minus the share of 0-6, from -100 to 100. */
export function npsResult(item: FormItem, counts: Counts): { score: number | null; promoters: number; passives: number; detractors: number } {
  const of = (from: number, to: number) => sum(range(from, to).map((v) => counts[`${item.id}.${v}`] || 0));
  const [detractors, passives, promoters] = [of(0, 6), of(7, 8), of(9, 10)];
  const n = detractors + passives + promoters;
  return { score: n ? Math.round(((promoters - detractors) / n) * 100) : null, promoters, passives, detractors };
}

/** Ranking options from most to least preferred, with their average place. */
export function rankingResult(item: FormItem, counts: Counts): { id: string; text: string; place: number | null; first: number }[] {
  const options = item.options || [];
  return options.map((o) => {
    const at = range(1, options.length).map((p) => counts[`${item.id}.${o.id}.${p}`] || 0);
    const n = sum(at);
    return { id: o.id, text: o.text, place: n ? sum(at.map((c, i) => c * (i + 1))) / n : null, first: at[0] || 0 };
  }).sort((a, b) => (a.place ?? 99) - (b.place ?? 99));
}

// ─────────────── quizzes ───────────────

export const canBeMarked = (i: FormItem) => i.type === 'CHOICE' || i.type === 'TEXT';
export const pointsOf = (i: FormItem) => (canBeMarked(i) ? i.points ?? 1 : 0);

const plain = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

export function isRight(item: FormItem, right: string[] | undefined, answer: Answer | undefined): boolean {
  if (!right?.length || answer === undefined) return false;
  if (item.type === 'CHOICE') {
    const { o } = answer as ChoiceAnswer;
    return o.length === right.length && o.every((id) => right.includes(id));
  }
  const given = plain(String(answer));
  return right.some((r) => {
    const want = plain(r);
    return given === want || (Number.isFinite(num(want)) && num(want) === num(given));
  });
}

export function scoreOf(items: FormItem[], key: FormKey, answers: Answers): { score: number; max: number } {
  const marked = items.filter((i) => pointsOf(i) > 0);
  return {
    score: sum(marked.map((i) => (isRight(i, key[i.id], answers[i.id]) ? pointsOf(i) : 0))),
    max: sum(marked.map(pointsOf)),
  };
}

// ─────────────── before publishing ───────────────

export interface FormProblem {
  itemId?: string;
  text: string;
}

export function publishProblems(
  f: { title: string; items: FormItem[]; kind?: string; startAt?: TimeLike | null; endAt?: TimeLike | null },
  key: FormKey = {},
  now = Date.now()
): FormProblem[] {
  const out: FormProblem[] = [];
  const questions = f.items.filter(isQuestion);
  if (!f.title.trim()) out.push({ text: 'Give the form a title.' });
  if (!questions.length) out.push({ text: 'Add at least one question.' });
  questions.forEach((q, n) => {
    const add = (text: string) => out.push({ itemId: q.id, text: `Question ${n + 1}: ${text}` });
    const repeated = (list: FormOption[]) => new Set(list.map((o) => plain(o.text))).size !== list.length;
    if (!q.title.trim()) add('write the question.');
    for (const [list, what, least] of [[q.options, 'option', q.type === 'RANKING' ? 2 : 1], [q.statements, 'statement', 1], [q.columns, 'answer', 2]] as const) {
      if (!list) continue;
      if (list.length < least) add(`add at least ${least} ${what}${least > 1 ? 's' : ''}.`);
      else if (list.some((o) => !o.text.trim())) add(`one ${what} is empty.`);
      else if (repeated(list)) add(`two ${what}s are the same.`);
    }
    if (q.pick && q.pick.n > (q.options || []).length + (q.other ? 1 : 0)) add('it asks for more answers than there are options.');
    if (q.rule?.kind === 'NUMBER' && (q.rule.op === 'BETWEEN' || q.rule.op === 'NOT_BETWEEN') && (q.rule.a ?? 0) > (q.rule.b ?? 0)) add('the first number must be smaller than the second.');
    if (q.rule?.kind === 'TEXT' && !q.rule.text?.trim()) add('write the word the answer must include or avoid.');
    if (f.kind === 'QUIZ' && pointsOf(q) > 0 && !(key[q.id] || []).some((r) => r.trim())) add('mark the right answer, or set its points to 0.');
  });
  // The totals students see are counted one answer at a time on the free server, so there is a limit.
  if (f.items.flatMap(tallyKeys).length > 1500) out.push({ text: 'The form is too big. Use fewer options or statements, or split it into two forms.' });
  if (f.endAt && f.endAt.toMillis() <= now) out.push({ text: 'The end date has already passed.' });
  if (f.startAt && f.endAt && f.endAt.toMillis() <= f.startAt.toMillis()) out.push({ text: 'The end date must be after the start date.' });
  return out;
}

// ─────────────── exporting ───────────────

/** Spreadsheet columns for the answers: one per question, one per row of a Likert question. */
export function sheetColumns(items: FormItem[]): { title: string; value: (a: Answers) => string | number }[] {
  return items.filter(isQuestion).flatMap((q) => {
    const get = (a: Answers) => a[q.id];
    if (q.type === 'LIKERT') {
      return (q.statements || []).map((s) => ({
        title: `${q.title} - ${s.text}`,
        value: (a: Answers) => q.columns?.find((c) => c.id === (get(a) as Record<string, string> | undefined)?.[s.id])?.text || '',
      }));
    }
    return [{
      title: q.title,
      value: (a: Answers) => {
        const v = get(a);
        if (typeof v === 'number') return v;
        // A number answer becomes a real number, unless that would lose something (like the 0 in 0123).
        if (q.rule?.kind === 'NUMBER' && typeof v === 'string' && String(Number(v)) === v) return Number(v);
        return q.type === 'FILE' ? ((v as FileAnswer[]) || []).map((f) => f.url).join('\n') : answerText(q, v);
      },
    }];
  });
}
