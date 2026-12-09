// Run with: node --experimental-strip-types --test frontend/src/lib/stepClipboard.test.ts
// (the backend's unit suite runs it too: backend/src/lib/stepClipboardFrontend.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeSteps, encodeSteps, clipboardStep, looksLikeSteps, canBeOnlyIfShown, rowToInsertAction, parseAddedRange, MAX_STEPS } from './stepClipboard.ts';

const vector = JSON.parse(fs.readFileSync(new URL('./stepClipboard.vector.json', import.meta.url), 'utf8'));
const b64 = (obj: unknown) => Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');

test('the shared vector decodes to its payload', () => {
  const out = decodeSteps(vector.text);
  assert.deepEqual(out.steps, vector.payload.steps);
  assert.deepEqual(out.from, vector.payload.from);
  assert.equal(out.labels.length, vector.payload.steps.length);
  assert.equal(out.labels[0], 'Click “Accept all cookies”');
});

test('encoding the vector payload gives its data line, and it round-trips', () => {
  const text = encodeSteps(vector.payload.steps, vector.payload.from);
  const lines = text.split('\n');
  assert.equal(lines[lines.length - 1], vector.dataLine);
  assert.equal(lines.length, vector.payload.steps.length + 1);
  assert.deepEqual(decodeSteps(text).steps, vector.payload.steps);
  // Both sides word the readable lines with stepWords.js, so the whole text is the same.
  assert.equal(text, vector.text);
});

test('the data line is found anywhere in the text, alone too', () => {
  assert.deepEqual(decodeSteps(vector.dataLine).steps, vector.payload.steps);
  assert.deepEqual(decodeSteps(`Hi, paste these:\n  ${vector.dataLine}  \nthanks`).steps, vector.payload.steps);
  assert.ok(looksLikeSteps(vector.text));
  assert.ok(!looksLikeSteps('just text'));
});

test('refuses other versions, too many steps, too much, and broken data', () => {
  const code = (fn: () => unknown) => { try { fn(); return 'none'; } catch (e: any) { return e.code; } };
  assert.equal(code(() => decodeSteps('hello')), 'NOT_STEPS');
  assert.equal(code(() => decodeSteps(null)), 'NOT_STEPS');
  assert.equal(code(() => decodeSteps(`replayable-steps:v2:${b64({ v: 2, steps: [{ actionType: 'click' }] })}`)), 'VERSION');
  assert.equal(code(() => decodeSteps(`replayable-steps:v1:${b64({ v: 2, steps: [{ actionType: 'click' }] })}`)), 'VERSION');
  const many = Array.from({ length: MAX_STEPS + 1 }, () => ({ actionType: 'click', locatorValues: ['#a'] }));
  assert.equal(code(() => decodeSteps(`replayable-steps:v1:${b64({ v: 1, steps: many })}`)), 'TOO_MANY');
  assert.equal(code(() => decodeSteps(`replayable-steps:v1:${b64({ v: 1, steps: [{ actionType: 'fill', value: 'x'.repeat(210 * 1024) }] })}`)), 'TOO_LARGE');
  assert.equal(code(() => decodeSteps('replayable-steps:v1:!!!')), 'BAD_DATA');
  assert.equal(code(() => decodeSteps('replayable-steps:v1:bm90IGpzb24')), 'BAD_DATA');
  assert.equal(code(() => decodeSteps(`replayable-steps:v1:${b64({ v: 1, steps: [] })}`)), 'BAD_DATA');
  assert.equal(code(() => decodeSteps(`replayable-steps:v1:${b64({ v: 1, steps: [{ value: 'no type' }] })}`)), 'BAD_DATA');
  assert.equal(code(() => encodeSteps([])), 'EMPTY');
});

test('nothing a hand-edited text adds survives, and a typed secret is dropped', () => {
  const text = `replayable-steps:v1:${b64({ v: 1, steps: [{ actionType: 'fill', id: 'x', sequence: 3, clientId: 'c', sessionId: 's', secretValue: 'hunter2', inputType: 'password', value: 'hunter2', locatorValues: ['#pw'], visualCheckData: { figmaToken: 't', label: 'ok' } }] })}`;
  const [s] = decodeSteps(text).steps;
  assert.deepEqual(Object.keys(s), ['actionType', 'url', 'locatorType', 'locatorValues', 'inputType', 'value', 'visualCheckData']);
  assert.equal(s.value, null);
  assert.deepEqual(s.visualCheckData, { label: 'ok' });
  assert.ok(!JSON.stringify(s).includes('hunter2'));
  assert.equal(clipboardStep({ actionType: 'fill', inputType: 'password', value: '{{PASSWORD}}' }).value, '{{PASSWORD}}');
});

test('rows convert for insert-many with their flags; only element steps can be "only if shown"', () => {
  const row = { action_type: 'click', url: 'https://a.test/', locator_type: 'css', locator_value_1: '#a', locator_value_2: null, input_type: null, value: null, visual_check_data: null, frame_chain: null, click_point: { x: 0.1, y: 0.2 }, only_if_shown: true, warn_only: false, id: 'r1', sequence: 4 };
  assert.deepEqual(rowToInsertAction(row), { actionType: 'click', url: 'https://a.test/', locatorType: 'css', locatorValues: ['#a'], inputType: null, value: null, visualCheckData: null, clickPoint: { x: 0.1, y: 0.2 }, onlyIfShown: true });
  assert.equal(canBeOnlyIfShown({ actionType: 'click', locatorValues: ['#a'] }), true);
  assert.equal(canBeOnlyIfShown({ actionType: 'click', locatorValues: [] }), false);
  assert.equal(canBeOnlyIfShown({ actionType: 'navigate', locatorValues: ['#a'] }), false);
  assert.equal(canBeOnlyIfShown({ action_type: 'fill', locator_value_1: '#x' }), true);
});

test('the ?added= range from the recorder', () => {
  assert.deepEqual(parseAddedRange('4-6'), { first: 4, last: 6 });
  assert.deepEqual(parseAddedRange('3'), { first: 3, last: 3 });
  for (const bad of [null, '', '6-4', '0-2', 'x', '1-9999']) assert.equal(parseAddedRange(bad), null, String(bad));
});
