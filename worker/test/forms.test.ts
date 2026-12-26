import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FormSummaryError, buildFormSummary, formTakesFiles } from '../src/forms.ts';
import { canOpenFolder, isAllowedUploadFolder } from '../src/features.ts';

const NOW = Date.UTC(2026, 11, 26, 6, 0);
const ITEMS = [
  { id: 'q1', type: 'CHOICE', title: 'Lunch?', options: [{ id: 'a', text: 'Yes' }, { id: 'b', text: 'No' }], other: true },
  { id: 's1', type: 'SECTION', title: 'More' },
  { id: 'q2', type: 'TEXT', title: 'Why?' },
  { id: 'q3', type: 'FILE', title: 'Photo' },
];
const FORM = { title: 'Canteen', status: 'OPEN', results: 'SUMMARY', items: ITEMS };
const reply = (tally: string[], answers: any = {}) => ({ id: 'x', data: { tally, answers, name: 'Kiran Rao', email: 'kiran@campus.test' } });

/** A stand-in database: one form, its responses, and a record of what was asked. */
function fake(form: any, responses: any[], total = responses.length) {
  const asked: { kind: string; parent: string; q: any }[] = [];
  const fs: any = {
    getDoc: async (p: string) => (p === 'forms/f1' && form ? { id: 'f1', data: form } : null),
    count: async (q: any, parent: string) => {
      asked.push({ kind: 'count', parent, q });
      const code = q.where?.fieldFilter.value.stringValue;
      return code ? responses.filter((r) => r.data.tally.includes(code)).length : total;
    },
    runQuery: async (q: any, parent: string) => { asked.push({ kind: 'query', parent, q }); return responses.slice(0, q.limit); },
  };
  return { fs, asked };
}
const fails = (status: number) => (e: unknown) => e instanceof FormSummaryError && e.status === status;

test('adds up a few responses, ignores codes that are not in the form, and never returns names', async () => {
  const { fs, asked } = fake(FORM, [reply(['q1.a', 'q2.#']), reply(['q1.a', 'q1.a', 'q9.zz']), reply(['q1.other'], { q1: { o: ['other'], x: 'Maybe' }, q2: 'Tasty' })]);
  const { summary, waitMs } = await buildFormSummary(fs, 'f1', undefined, NOW);
  assert.deepEqual(summary, { total: 3, counts: { 'q1.a': 2, 'q2.#': 1, 'q1.other': 1 }, texts: {}, at: NOW });
  assert.equal(waitMs, 300_000);
  assert.ok(asked.every((a) => a.parent === 'forms/f1'));
  assert.ok(!JSON.stringify(summary).includes('Kiran') && !JSON.stringify(summary).includes('Tasty'));
});

test('with many responses it counts per answer instead of reading them all', async () => {
  const many = Array.from({ length: 300 }, (_, i) => reply([i % 3 ? 'q1.a' : 'q1.b']));
  const { fs, asked } = fake(FORM, many);
  const { summary, waitMs } = await buildFormSummary(fs, 'f1', undefined, NOW);
  assert.deepEqual(summary.counts, { 'q1.a': 200, 'q1.b': 100 });
  assert.ok(asked.every((a) => a.kind === 'count'));
  assert.ok(waitMs >= 300_000);
});

test('a big form waits longer before it is counted again, a closed one a whole day', async () => {
  const options = Array.from({ length: 60 }, (_, i) => ({ id: `o${i}`, text: `${i}` }));
  const big = { ...FORM, items: Array.from({ length: 5 }, (_, i) => ({ id: `q${i}`, type: 'CHOICE', title: 'Q', options })) };
  const { waitMs } = await buildFormSummary(fake(big, [], 4000).fs, 'f1', async (codes) => codes.map(() => 0), NOW);
  assert.equal(waitMs, (2 + 4 + 300) * 30_000);
  assert.equal((await buildFormSummary(fake({ ...FORM, status: 'CLOSED' }, []).fs, 'f1', undefined, NOW)).waitMs, 24 * 3600_000);
});

test('written answers are included only when the admin shares them', async () => {
  const rows = [reply([], { q1: { o: ['other'], x: 'Maybe' }, q2: 'Tasty', q3: [{ url: 'secret' }] }), reply([], { q2: '  ' })];
  const { summary } = await buildFormSummary(fake({ ...FORM, results: 'FULL' }, rows).fs, 'f1', undefined, NOW);
  assert.deepEqual(summary.texts, { q1: ['Maybe'], q2: ['Tasty'] });
});

test('refuses drafts, forms that are not shared, deleted forms and quizzes that are still running', async () => {
  const build = (form: any) => buildFormSummary(fake(form, []).fs, 'f1', undefined, NOW);
  await assert.rejects(build(null), fails(404));
  await assert.rejects(build({ ...FORM, status: 'DRAFT' }), fails(403));
  await assert.rejects(build({ ...FORM, results: 'NONE' }), fails(403));
  await assert.rejects(build({ ...FORM, results: undefined }), fails(403));
  await assert.rejects(build({ ...FORM, kind: 'QUIZ' }), fails(403));
  await build({ ...FORM, kind: 'QUIZ', status: 'CLOSED' });
  await build({ ...FORM, kind: 'QUIZ', endAt: { __ts: NOW - 1000 } });
});

test('files can be uploaded only while the form is open and asks for a file', async () => {
  const takes = (more: any) => formTakesFiles(fake({ ...FORM, ...more }, []).fs, 'f1', NOW);
  assert.equal(await takes({}), true);
  assert.equal(await takes({ status: 'CLOSED' }), false);
  assert.equal(await takes({ endAt: { __ts: NOW - 1 } }), false);
  assert.equal(await takes({ startAt: { __ts: NOW + 1 } }), false);
  assert.equal(await takes({ items: ITEMS.slice(0, 3) }), false);
  assert.equal(await formTakesFiles(fake(null, []).fs, 'f1', NOW), false);
});

test('form folders: your own answers only; pictures in the form are the admin’s', () => {
  assert.equal(isAllowedUploadFolder('forms/f1/kiran', 'kiran', 'STUDENT'), true);
  assert.equal(isAllowedUploadFolder('forms/f1/kiran', 'meera', 'STUDENT'), false);
  assert.equal(isAllowedUploadFolder('forms/f1/media', 'kiran', 'CLUB_OFFICER'), false);
  assert.equal(isAllowedUploadFolder('forms/f1/media', 'asha', 'ADMINISTRATOR'), true);
  assert.equal(isAllowedUploadFolder('forms/f1/kiran', 'asha', 'ADMINISTRATOR'), false);
  assert.equal(isAllowedUploadFolder('forms/f1', 'kiran', 'STUDENT'), false);
  assert.equal(canOpenFolder('forms/f1/kiran', 'kiran', 'STUDENT'), true);
  assert.equal(canOpenFolder('forms/f1/kiran', 'meera', 'STUDENT'), false);
  assert.equal(canOpenFolder('forms/f1/kiran', 'ravi', 'CLUB_OFFICER'), false);
  assert.equal(canOpenFolder('forms/f1/kiran', 'asha', 'ADMINISTRATOR'), true);
  assert.equal(canOpenFolder('forms/f1/media', 'meera', 'STUDENT'), true);
});
