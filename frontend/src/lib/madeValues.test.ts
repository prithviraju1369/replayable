import { test } from 'node:test';
import assert from 'node:assert/strict';
import { madeLines, hiddenWords } from './madeValues.ts';

const made = {
  shown: { UNIQUE_EMAIL: 'test.k3x9p2ab@example.com', RANDOM_NUMBER_1_TO_28: '17', TODAY_MINUS_18_YEARS: '2008-12-06' },
  hidden: { RANDOM_LETTERS_12: 'password' },
};

test('a step that used a made-up value says it, once per name, in the order the step uses them', () => {
  assert.deepEqual(madeLines({ value: '{{UNIQUE_EMAIL}}' }, made), [{ name: 'UNIQUE_EMAIL', value: 'test.k3x9p2ab@example.com' }]);
  assert.deepEqual(madeLines({ value: 'day {{ RANDOM_NUMBER_1_TO_28 }}, born {{TODAY_MINUS_18_YEARS}}, again {{RANDOM_NUMBER_1_TO_28}}' }, made).map(l => l.name), ['RANDOM_NUMBER_1_TO_28', 'TODAY_MINUS_18_YEARS']);
  // In the address, a selector or the code's words too.
  assert.deepEqual(madeLines({ url: 'https://shop.test/u/{{RANDOM_NUMBER_1_TO_28}}' }, made).map(l => l.name), ['RANDOM_NUMBER_1_TO_28']);
  assert.deepEqual(madeLines({ locator_value_2: 'text={{UNIQUE_EMAIL}}' }, made).map(l => l.name), ['UNIQUE_EMAIL']);
  assert.deepEqual(madeLines({ code: { shown: 'getByText("{{TODAY_MINUS_18_YEARS}}")' } }, made).map(l => l.name), ['TODAY_MINUS_18_YEARS']);
});

test('a step that used none, a name the run did not make, and a run from before: no line', () => {
  assert.deepEqual(madeLines({ value: 'Janet' }, made), []);
  assert.deepEqual(madeLines({ value: '{{PASSWORD}} {{ORDER_NUMBER}}' }, made), [], 'the environment\'s or a remembered value is no made-up one');
  assert.deepEqual(madeLines({ value: '{{UNIQUE_EMAIL}}' }, null), []);
  assert.deepEqual(madeLines({ value: '{{UNIQUE_EMAIL}}' }, undefined), []);
  assert.deepEqual(madeLines({ value: '{{UNIQUE_EMAIL}}' }, {}), []);
});

test('a hidden value is never in a line: only its name and why', () => {
  const lines = madeLines({ value: 'Aa1!{{RANDOM_LETTERS_12}}' }, made);
  assert.deepEqual(lines, [{ name: 'RANDOM_LETTERS_12', why: 'It went into a password field, so it is not shown.' }]);
  // Hidden wins over shown, should an answer ever hold both.
  assert.deepEqual(madeLines({ value: '{{X_TEXT}}' }, { shown: { X_TEXT: 'k3x9p2ab' }, hidden: { X_TEXT: 'sent' } }), [{ name: 'X_TEXT', why: 'It is sent to a server as a password or a sign-in, so it is not shown.' }]);
});

test('why a value is not shown, in plain words', () => {
  const hidden = { UNIQUE_TEXT: 'password', UNIQUE_EMAIL: 'same', A: 'browser', B: 'browserCheck', C: 'sent', D: 'unknown' };
  const m = { shown: {}, hidden };
  assert.equal(hiddenWords('UNIQUE_TEXT', m), 'It went into a password field, so it is not shown.');
  assert.equal(hiddenWords('UNIQUE_EMAIL', m), 'It holds the same letters as UNIQUE_TEXT, which went into a password field, so it is not shown.');
  assert.equal(hiddenWords('A', m), 'It went into a cookie or a stored value, so it is not shown.');
  assert.equal(hiddenWords('B', m), 'It is compared with a cookie or a stored value, so it is not shown.');
  assert.equal(hiddenWords('C', m), 'It is sent to a server as a password or a sign-in, so it is not shown.');
  assert.equal(hiddenWords('D', m), 'It is not shown.');
  assert.equal(hiddenWords('UNIQUE_EMAIL', { hidden: { UNIQUE_EMAIL: 'base' } }), 'It is made from UNIQUE_EMAIL_BASE, which is a secret, so it is not shown.');
  assert.equal(hiddenWords('UNIQUE_TEXT', { hidden: { UNIQUE_TEXT: 'same', UNIQUE_EMAIL: 'browser' } }), 'It holds the same letters as UNIQUE_EMAIL, which went into a cookie or a stored value, so it is not shown.');
});

test('a guess is said as a guess: a field that repeats something, of a kind nobody noted, is not called a password field', () => {
  const m = { shown: {}, hidden: { UNIQUE_TEXT: 'maybePassword', UNIQUE_EMAIL: 'same' } };
  assert.equal(hiddenWords('UNIQUE_TEXT', m), 'It went into a field that may be a password field, so it is not shown.');
  assert.equal(hiddenWords('UNIQUE_EMAIL', m), 'It holds the same letters as UNIQUE_TEXT, which went into a field that may be a password field, so it is not shown.');
  assert.deepEqual(madeLines({ value: '{{UNIQUE_TEXT}}', locator_value_1: '#confirm' }, m), [{ name: 'UNIQUE_TEXT', why: 'It went into a field that may be a password field, so it is not shown.' }]);
});
