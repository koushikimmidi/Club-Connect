import {
  Answers, END, FormItem, OTHER, answerProblem, answerText, answeredCount, averageRating, collectAnswers, copyItem, countAnswers,
  formState, isRight, newItem, npsResult, pagesFor, publishProblems, rankingResult, ruleText, scoreOf, sheetColumns, shuffled,
  tallyKeys, tallyOf, tidyAnswer, tidyAnswers, closedOn, cleanBranches, usesBranching,
} from './formLogic';

const opts = (...ids: string[]) => ids.map((id) => ({ id, text: id.toUpperCase() }));
const text = (id: string, more: Partial<FormItem> = {}): FormItem => ({ id, type: 'TEXT', title: id, ...more });
const choice = (id: string, more: Partial<FormItem> = {}): FormItem => ({ id, type: 'CHOICE', title: id, options: opts('a', 'b', 'c'), ...more });
const section = (id: string, more: Partial<FormItem> = {}): FormItem => ({ id, type: 'SECTION', title: id, ...more });
const seen = (items: FormItem[], answers: Answers = {}) => pagesFor(items, answers).pages.map((p) => [p.section?.id || '-', ...p.questions.map((q) => q.id)].join(' '));
const at = (ms: number) => ({ toMillis: () => ms });

describe('when a form is open', () => {
  test('dates and the admin decide', () => {
    expect(formState({ status: 'DRAFT' }, 50)).toBe('DRAFT');
    expect(formState({ status: 'OPEN' }, 50)).toBe('OPEN');
    expect(formState({ status: 'OPEN', startAt: at(60) }, 50)).toBe('SCHEDULED');
    expect(formState({ status: 'OPEN', startAt: at(10), endAt: at(60) }, 50)).toBe('OPEN');
    expect(formState({ status: 'OPEN', endAt: at(50) }, 50)).toBe('ENDED');
    expect(formState({ status: 'CLOSED', endAt: at(90) }, 50)).toBe('CLOSED');
    expect(closedOn({ status: 'CLOSED', closedAt: at(40), endAt: at(90) }, 50)).toBe(40);
    expect(closedOn({ status: 'OPEN', endAt: at(45) }, 50)).toBe(45);
    expect(closedOn({ status: 'OPEN' }, 50)).toBeNull();
  });
});

describe('the way through a form', () => {
  test('without sections everything is one page; a section starts a new page', () => {
    expect(seen([text('q1'), text('q2')])).toEqual(['- q1 q2']);
    expect(seen([text('q1'), section('s1'), text('q2'), section('s2'), text('q3')])).toEqual(['- q1', 's1 q2', 's2 q3']);
    expect(seen([])).toEqual([]);
  });

  test('an answer can skip questions or end the form', () => {
    const items = [choice('q1', { options: [{ id: 'a', text: 'Yes' }, { id: 'b', text: 'No', goTo: 'q3' }, { id: 'c', text: 'Stop', goTo: END }] }), text('q2'), text('q3')];
    expect(seen(items)).toEqual(['- q1 q2 q3']);
    expect(seen(items, { q1: { o: ['a'] } })).toEqual(['- q1 q2 q3']);
    expect(seen(items, { q1: { o: ['b'] } })).toEqual(['- q1 q3']);
    expect(seen(items, { q1: { o: ['c'] } })).toEqual(['- q1']);
  });

  test('a required branching question hides the rest until it is answered', () => {
    const items = [choice('q1', { required: true, options: [{ id: 'a', text: 'Yes' }, { id: 'b', text: 'No', goTo: END }] }), text('q2')];
    expect(pagesFor(items, {}).waiting).toBe(true);
    expect(seen(items)).toEqual(['- q1']);
    expect(seen(items, { q1: { o: ['a'] } })).toEqual(['- q1 q2']);
  });

  test('"Other" and other question types can branch too', () => {
    const items = [choice('q1', { other: true, otherGoTo: 'q3' }), text('q2'), text('q3', { goTo: END }), text('q4')];
    expect(seen(items, { q1: { o: [OTHER], x: 'x' } })).toEqual(['- q1 q3']);
  });

  test('sections: a jump into a later section, and "after this section"', () => {
    const items = [section('s1', { goTo: 's3' }), choice('q1', { options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B', goTo: 'q3' }] }), section('s2'), text('q2'), text('q3'), section('s3'), text('q4')];
    expect(seen(items, { q1: { o: ['a'] } })).toEqual(['s1 q1', 's3 q4']);
    expect(seen(items, { q1: { o: ['b'] } })).toEqual(['s1 q1', 's2 q3', 's3 q4']);
    expect(seen([section('s1', { goTo: END }), section('s2'), text('q1')])).toEqual(['s1']);
  });

  test('never goes backwards or loops, whatever the targets are', () => {
    const items = [text('q1', { goTo: 'q1' }), text('q2', { goTo: 'q1' }), section('s1', { goTo: 'q1' }), text('q3', { goTo: 'gone' }), section('s2'), text('q4')];
    expect(seen(items)).toEqual(['- q1 q2', 's1 q3', 's2 q4']);
  });

  test('after moving or deleting questions, branches that lead nowhere are dropped', () => {
    const items = [text('q1', { goTo: 'q3' }), choice('q2', { options: [{ id: 'a', text: 'A', goTo: 'q1' }, { id: 'b', text: 'B', goTo: END }] }), text('q3', { goTo: 'gone' })];
    const clean = cleanBranches(items);
    expect([clean[0].goTo, clean[1].options![0].goTo, clean[1].options![1].goTo, clean[2].goTo]).toEqual(['q3', undefined, END, undefined]);
    expect(usesBranching(cleanBranches(items, false))).toBe(false);
  });

  test('answers to skipped questions are not saved and not required', () => {
    const items = [choice('q1', { options: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B', goTo: END }] }), text('q2', { required: true })];
    expect(collectAnswers(items, { q1: { o: ['b'] }, q2: 'typed before' })).toEqual({ answers: { q1: { o: ['b'] } }, problems: {}, waiting: false });
    expect(Object.keys(collectAnswers(items, { q1: { o: ['a'] } }).problems)).toEqual(['q2']);
  });

  test('shuffling is stable for one person, differs between people and keeps locked items in place', () => {
    const list = Array.from({ length: 12 }, (_, i) => i);
    expect(shuffled(list, 'kiran')).toEqual(shuffled(list, 'kiran'));
    expect(shuffled(list, 'kiran')).not.toEqual(shuffled(list, 'meera'));
    expect([...shuffled(list, 'kiran')].sort((a, b) => a - b)).toEqual(list);
    const locked = shuffled(list, 'kiran', (n) => n === 0 || n === 5);
    expect([locked[0], locked[5]]).toEqual([0, 5]);
    // every position is reachable, so the order is really mixed
    expect(new Set(Array.from({ length: 60 }, (_, i) => shuffled(list, `p${i}`)[0])).size).toBeGreaterThan(8);
  });
});

describe('checking answers', () => {
  test('required questions', () => {
    for (const type of ['CHOICE', 'TEXT', 'RATING', 'DATE', 'RANKING', 'LIKERT', 'FILE', 'NPS'] as const) {
      const q = { ...newItem(type), required: true };
      expect(answerProblem(q, undefined)).toBeTruthy();
      expect(answerProblem({ ...q, required: false }, undefined)).toBeNull();
    }
    expect(answerProblem(text('q', { required: true }), '   ')).toBeTruthy();
  });

  test('choices: other needs text, and how many to pick', () => {
    const q = choice('q', { multiple: true, other: true, pick: { op: 'EXACTLY', n: 2 } });
    expect(answerProblem(q, { o: ['a', OTHER] })).toMatch(/Other/);
    expect(answerProblem(q, { o: ['a'] })).toMatch(/exactly 2/);
    expect(answerProblem(q, { o: ['a', 'b'] })).toBeNull();
    expect(answerProblem({ ...q, pick: { op: 'AT_MOST', n: 1 } }, { o: ['a', 'b'] })).toMatch(/at most 1/);
  });

  test('written answers follow their rule', () => {
    const ok = (rule: FormItem['rule'], v: string) => answerProblem(text('q', { rule }), v) === null;
    expect(ok({ kind: 'NUMBER', op: 'BETWEEN', a: 1, b: 10 }, '10')).toBe(true);
    expect(ok({ kind: 'NUMBER', op: 'BETWEEN', a: 1, b: 10 }, '11')).toBe(false);
    expect(ok({ kind: 'NUMBER', op: 'NOT_BETWEEN', a: 1, b: 10 }, '11')).toBe(true);
    expect(ok({ kind: 'NUMBER', op: 'GT', a: 5 }, '5')).toBe(false);
    expect(ok({ kind: 'NUMBER', op: 'GTE', a: 5 }, '5')).toBe(true);
    expect(ok({ kind: 'NUMBER', op: 'LT', a: 5 }, '4.5')).toBe(true);
    expect(ok({ kind: 'NUMBER', op: 'LTE', a: 5 }, '6')).toBe(false);
    expect(ok({ kind: 'NUMBER', op: 'EQ', a: 5 }, '5.0')).toBe(true);
    expect(ok({ kind: 'NUMBER', op: 'NEQ', a: 5 }, '5')).toBe(false);
    expect(ok({ kind: 'NUMBER', op: 'WHOLE' }, '2.5')).toBe(false);
    expect(ok({ kind: 'NUMBER', op: 'ANY' }, '1,00,000')).toBe(true);
    for (const bad of [',', 'ten', '1e5', '0x1F', '-']) expect(ok({ kind: 'NUMBER', op: 'ANY' }, bad)).toBe(false);
    expect(ok({ kind: 'EMAIL' }, 'a@campus.edu')).toBe(true);
    expect(ok({ kind: 'EMAIL' }, 'a@campus')).toBe(false);
    expect(ok({ kind: 'URL' }, 'example.com/page')).toBe(true);
    expect(ok({ kind: 'URL' }, 'javascript://alert(1)')).toBe(false);
    expect(ok({ kind: 'URL' }, 'not a link')).toBe(false);
    expect(ok({ kind: 'LENGTH', op: 'MAX', a: 3 }, 'four')).toBe(false);
    expect(ok({ kind: 'LENGTH', op: 'MIN', a: 3 }, 'four')).toBe(true);
    expect(ok({ kind: 'TEXT', op: 'CONTAINS', text: 'Club' }, 'my club')).toBe(true);
    expect(ok({ kind: 'TEXT', op: 'NOT_CONTAINS', text: 'club' }, 'my Club')).toBe(false);
    expect(ruleText({ kind: 'NUMBER', op: 'BETWEEN', a: 1, b: 10 })).toBe('Enter a number from 1 to 10');
  });

  test('a required Likert question needs every row', () => {
    const q: FormItem = { id: 'q', type: 'LIKERT', title: 'q', required: true, statements: opts('s1', 's2'), columns: opts('c1', 'c2') };
    expect(answerProblem(q, { s1: 'c1' })).toMatch(/every row/);
    expect(answerProblem(q, { s1: 'c1', s2: 'c2' })).toBeNull();
    expect(answerProblem({ ...q, required: false }, { s1: 'c1' })).toBeNull();
  });

  test('tampered or outdated answers are cleaned, never trusted', () => {
    const junk = [null, 5, 'x', [], {}, { o: 'a' }, { o: [1, 'gone'] }, [{ url: 'javascript:alert(1)' }], [null], true];
    for (const type of ['CHOICE', 'TEXT', 'RATING', 'DATE', 'RANKING', 'LIKERT', 'FILE', 'NPS'] as const) {
      const q = newItem(type);
      for (const j of junk) expect(() => tallyOf(q, tidyAnswer(q, j))).not.toThrow();
    }
    expect(tidyAnswer(choice('q'), { o: ['a', 'b', 'gone'] })).toEqual({ o: ['a'] }); // single choice keeps one
    expect(tidyAnswer({ ...newItem('RATING'), levels: 5 }, 6)).toBeUndefined();
    expect(tidyAnswer(newItem('NPS'), 0)).toBe(0);
    const file = newItem('FILE');
    expect(tidyAnswer(file, [{ url: 'https://evil.example/forms/x.pdf', name: 'x', size: 1 }])).toBeUndefined();
    const good = { url: 'https://res.cloudinary.com/c/raw/upload/v1/forms/f1/u1/x.pdf', name: 'x.pdf', size: 10 };
    expect(tidyAnswer(file, [good, good])).toEqual([good]); // only as many files as allowed
    expect(tidyAnswers([text('q')], undefined)).toEqual({});
  });
});

describe('counting', () => {
  const items: FormItem[] = [
    choice('c1', { other: true }),
    choice('c2', { multiple: true }),
    { id: 'r', type: 'RATING', title: 'r', levels: 5 },
    { id: 'n', type: 'NPS', title: 'n' },
    { id: 'k', type: 'RANKING', title: 'k', options: opts('x', 'y') },
    { id: 'l', type: 'LIKERT', title: 'l', statements: opts('s1', 's2'), columns: opts('yes', 'no') },
    text('t'),
  ];
  const people: Answers[] = [
    { c1: { o: ['a'] }, c2: { o: ['a', 'b'] }, r: 5, n: 10, k: ['x', 'y'], l: { s1: 'yes', s2: 'no' }, t: 'hello' },
    { c1: { o: [OTHER], x: 'mine' }, c2: { o: ['b'] }, r: 2, n: 7, k: ['y', 'x'], l: { s1: 'yes' } },
    { n: 3, k: ['x', 'y'] },
  ];
  const counts = countAnswers(items, people);
  const [c1, c2, r, n, k, l, t] = items;

  test('every code an answer can produce is in the list the server counts', () => {
    const all = new Set(items.flatMap(tallyKeys));
    for (const p of people) for (const i of items) for (const code of tallyOf(i, p[i.id])) expect(all.has(code)).toBe(true);
  });

  test('totals per question', () => {
    expect(items.map((i) => answeredCount(i, counts))).toEqual([2, 2, 2, 3, 3, 2, 1]);
    expect(counts['c2.b']).toBe(2);
    expect(counts['l.s1.yes']).toBe(2);
    expect(averageRating(r, counts)).toBe(3.5);
    expect(npsResult(n, counts)).toEqual({ score: 0, promoters: 1, passives: 1, detractors: 1 });
    const ranked = rankingResult(k, counts);
    expect(ranked.map((o) => o.id)).toEqual(['x', 'y']);
    expect(ranked[0]).toMatchObject({ first: 2 });
    expect(ranked[0].place).toBeCloseTo(4 / 3);
    expect([c1, c2, l, t].map((i) => answeredCount(i, {}))).toEqual([0, 0, 0, 0]);
    expect(averageRating(r, {})).toBeNull();
    expect(npsResult(n, {}).score).toBeNull();
  });

  test('answers in words and in a spreadsheet', () => {
    expect(answerText(c1, people[1].c1)).toBe('mine');
    expect(answerText(c2, people[0].c2)).toBe('A; B');
    expect(answerText(k, people[1].k)).toBe('Y; X');
    const cols = sheetColumns(items);
    expect(cols.map((c) => c.title)).toEqual(['c1', 'c2', 'r', 'n', 'k', 'l - S1', 'l - S2', 't']);
    expect(cols.map((c) => c.value(people[0]))).toEqual(['A', 'A; B', 5, 10, 'X; Y', 'YES', 'NO', 'hello']);
    expect(cols.map((c) => c.value({}))).toEqual(['', '', '', '', '', '', '', '']);
    const numeric = sheetColumns([text('q', { rule: { kind: 'NUMBER' } })])[0];
    expect([numeric.value({ q: '42' }), numeric.value({ q: '0123' })]).toEqual([42, '0123']);
  });
});

describe('quizzes', () => {
  const items = [choice('c', { points: 2 }), choice('m', { multiple: true }), text('t', { points: 3 }), text('free', { points: 0 }), newItem('RATING')];
  const key = { c: ['b'], m: ['a', 'c'], t: ['New Delhi', '7'] };
  test('marks choices and written answers', () => {
    expect(scoreOf(items, key, { c: { o: ['b'] }, m: { o: ['c', 'a'] }, t: '  new   delhi ' })).toEqual({ score: 6, max: 6 });
    expect(scoreOf(items, key, { c: { o: ['a'] }, m: { o: ['a'] }, t: '7.0' })).toEqual({ score: 3, max: 6 });
    expect(scoreOf(items, key, {})).toEqual({ score: 0, max: 6 });
    expect(isRight(items[0], undefined, { o: ['b'] })).toBe(false);
  });
});

describe('before publishing', () => {
  test('a complete form has no problems', () => {
    expect(publishProblems({ title: 'T', items: [choice('q1'), text('q2')] })).toEqual([]);
  });
  test('says what is missing', () => {
    const texts = (f: Parameters<typeof publishProblems>[0], key = {}) => publishProblems(f, key, 100).map((p) => p.text).join(' | ');
    expect(texts({ title: ' ', items: [] })).toMatch(/title.*Add at least one question/);
    expect(texts({ title: 'T', items: [section('s'), choice('q', { title: '' })] })).toMatch(/Question 1: write the question/);
    expect(texts({ title: 'T', items: [choice('q', { options: [{ id: 'a', text: 'Same' }, { id: 'b', text: 'same ' }] })] })).toMatch(/two options are the same/);
    expect(texts({ title: 'T', items: [choice('q', { options: [{ id: 'a', text: ' ' }] })] })).toMatch(/one option is empty/);
    expect(texts({ title: 'T', items: [choice('q', { multiple: true, pick: { op: 'EXACTLY', n: 9 } })] })).toMatch(/more answers than/);
    expect(texts({ title: 'T', items: [text('q', { rule: { kind: 'NUMBER', op: 'BETWEEN', a: 9, b: 1 } })] })).toMatch(/smaller/);
    expect(texts({ title: 'T', kind: 'QUIZ', items: [choice('q')] })).toMatch(/right answer/);
    expect(texts({ title: 'T', kind: 'QUIZ', items: [choice('q')] }, { q: ['a'] })).toBe('');
    expect(texts({ title: 'T', items: [text('q')], endAt: at(50) })).toMatch(/already passed/);
    expect(texts({ title: 'T', items: [text('q')], startAt: at(300), endAt: at(200) })).toMatch(/after the start/);
  });
  test('a copied question gets its own ids', () => {
    const q = choice('q', { goTo: 'x' });
    const { item, ids } = copyItem(q);
    expect(item.id).not.toBe('q');
    expect(item.goTo).toBeUndefined();
    expect(item.options!.map((o) => o.id)).toEqual(['a', 'b', 'c'].map((id) => ids[id]));
  });
});

test('a form with too many options to count cannot be published', () => {
  const options = Array.from({ length: 60 }, (_, i) => ({ id: `o${i}`, text: `Option ${i}` }));
  const items = (n: number) => Array.from({ length: n }, (_, i) => ({ ...newItem('CHOICE'), title: `Q${i}`, options }));
  expect(publishProblems({ title: 'Big', items: items(10) })).toEqual([]);
  expect(publishProblems({ title: 'Big', items: items(30) }).map((p) => p.text).join()).toMatch(/too big/);
});
