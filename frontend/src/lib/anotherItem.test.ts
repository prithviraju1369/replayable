import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anotherItemLine, kindOf, onlyThisLabel } from './anotherItem.ts';
import { runVerdict } from './runTrace.js';
import { humanizeStepError } from './stepErrors.js';
import { attemptsShown } from './locatorLog.ts';

test('a run that took another item says which, and one that found the recorded one says nothing', () => {
  assert.equal(anotherItemLine({ locator_log: { byKind: { recorded: 'The Lindenhof', found: 'Grand Harborview Miami' } } }), '“The Lindenhof” was not on the page this time, so this step used “Grand Harborview Miami”.');
  assert.equal(anotherItemLine({ locator_log: '{"byKind":{"recorded":null,"found":null}}' }), 'The recorded item was not on the page this time, so this step used another item of the same kind.');
  assert.equal(anotherItemLine({ locator_log: { index: 1 } }), null);
  assert.equal(anotherItemLine({}), null);
});
test('the switch is offered only for a step that could take another item, by the name of its item', () => {
  assert.equal(kindOf({}), null);
  assert.equal(kindOf({ by_kind: null }), null);
  const k = kindOf({ by_kind: JSON.stringify({ selectors: ['//td'], name: '$120', item: 'Oak desk' }) })!;
  assert.equal(onlyThisLabel(k), 'Only accept “Oak desk”');
  assert.equal(onlyThisLabel({}), 'Only accept the recorded item');
});
test('the headline of a run that passed on other items says so', () => {
  const r = (sequence: number, byKind?: object) => ({ sequence, status: 'passed', action_type: 'click', locator_log: byKind ? { byKind } : null }) as any;
  const run = (results: any[]) => { const v = runVerdict({ status: 'completed', results, expectedSteps: results.length, failureReason: null }); return [v.tone, v.title, v.reason]; };
  const nova = { recorded: 'Nova Chelsea', found: 'Nova Miami' };
  assert.deepEqual(run([r(1), r(2, nova), r(3, nova)]), ['success', 'Passed, with another item', 'All 3 steps passed. 2 steps used another item than the recorded one: “Nova Miami”.']);
  assert.deepEqual(run([r(1), r(2, { recorded: 'Nova', found: 'Nova' })]), ['success', 'Passed', 'All 2 steps passed.'], 'the same one in another place is no other item');
});
test('a step that accepts one item, or one selector, says that this is why it failed', () => {
  const click = { action_type: 'click', locator_value_1: "//button[normalize-space(.)='Nova Chelsea']" };
  const tied = humanizeStepError('Not found on the page after 15 s: “Nova Chelsea”. This step is only about that one, so no other was taken.', click)!;
  assert.equal(tied.summary, '“Nova Chelsea” was not on the page (waited 15 s). This step accepts only that one, so no other was used.');
  assert.match(tied.next!, /turn off “Only accept…”/);
  const one = humanizeStepError('Not found on the page after 10 s', { ...click, first_selector_only: true } as any)!;
  assert.equal(one.summary, 'Selector 1 found nothing on the page (waited 10 s)');
  assert.match(one.next!, /untick “Use only selector 1”/);
  assert.equal(humanizeStepError('Not found on the page after 30 s: neither “Nova Chelsea” nor anything else of its kind was there.', click)!.summary, 'Neither “Nova Chelsea” nor another item like it was found on the page (waited 30 s)');
});
test('when nothing worked, no selector is called "not needed"', () => {
  const log: any = { used: null, index: null, total: 2, healed: false, attempts: [{ index: 1, selector: 'a', outcome: 'not-found' }, { index: 2, selector: 'b', outcome: 'skipped' }] };
  assert.equal(attemptsShown(log)[1].label, 'not used: it does not say which item');
});
