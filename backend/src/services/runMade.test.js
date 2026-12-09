// What is written into runs.made (runService.madeColumn): the two parts madeForReader gives, as texts,
// and nothing else of a run's values. The writing itself, for single runs, runs in the person's own
// browser and batches, is in routes/runMade.e2e.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeColumn } from './runService.js';

test('madeColumn keeps the shown values and the hidden names with why, as texts', () => {
  const made = { shown: { UNIQUE_EMAIL: 'test.k3x9p2ab@example.com', RANDOM_NUMBER_1_TO_28: '17' }, hidden: { RANDOM_LETTERS_12: 'password' } };
  assert.deepEqual(JSON.parse(madeColumn(made)), made);
});

test('madeColumn writes nothing for a run that made none up, and nothing that is not a name and a text', () => {
  for (const none of [null, undefined, 'x', {}, { shown: {}, hidden: {} }, { shown: [] }]) assert.equal(madeColumn(none), null, JSON.stringify(none));
  const out = JSON.parse(madeColumn({ shown: { OK_NAME: 'v', 'not a name': 'x', N: 5, O: { deep: 1 } }, hidden: { H: 'password' }, variables: { PASSWORD: 'hunter2' } }));
  assert.deepEqual(out, { shown: { OK_NAME: 'v' }, hidden: { H: 'password' } });
  assert.ok(!JSON.stringify(out).includes('hunter2'));
  assert.equal(JSON.parse(madeColumn({ shown: { LONG: 'x'.repeat(2000) } })).shown.LONG.length, 500);
});
