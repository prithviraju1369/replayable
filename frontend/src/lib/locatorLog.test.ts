import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attemptsShown, foundAnotherWay, FOUND_ANOTHER_WAY, FOUND_ANOTHER_WAY_TAG, type LocatorLog } from './locatorLog.ts';

const log: LocatorLog = { used: "//button[starts-with(@aria-label, 'Open details for ')]", index: null, total: 2, healed: false, byKind: { recorded: 'The Lindenhof', found: 'Grand Harborview Miami' },
  attempts: [{ index: 1, selector: "//p[.='The Lindenhof']", outcome: 'not-found', matches: 0 }, { index: 2, selector: '/html/body/p[1]', outcome: 'skipped' }] };

test('a step that used another item shows the way that found it, and says no earlier way did', () => {
  const shown = attemptsShown(log);
  assert.equal(shown.length, 3);
  assert.deepEqual([shown[2].selector, shown[2].outcome, shown[2].label], [log.used, 'used', 'found another item of the same kind, used']);
  assert.equal(shown[1].label, 'not used: it does not say which item');
  assert.equal(attemptsShown({ ...log, byKind: { recorded: 'A', found: 'A' } })[2].label, 'found it in another place, used');
});
test('every other step shows its recorded ways as they are', () => {
  const plain = { ...log, byKind: undefined };
  assert.equal(attemptsShown(plain), plain.attempts);
});

test('a passed step found another way than recorded says so to everybody, without a selector', () => {
  const r = (used: string | null, status = 'passed') => ({ status, selector_used: used, locator_value_1: '#add', locator_value_2: 'button.main' }) as never;
  assert.deepEqual([foundAnotherWay(r('button.main')), foundAnotherWay(r('#add')), foundAnotherWay(r('button.main', 'failed')), foundAnotherWay(r(null))], [true, false, false, false]);
  assert.doesNotMatch(`${FOUND_ANOTHER_WAY} ${FOUND_ANOTHER_WAY_TAG}`, /selector|locator|fallback|heal/i);
});
