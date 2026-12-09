// node --experimental-strip-types --test frontend/scripts/agentReview.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { findRedundant, excludedSteps, replayVerdict } from '../src/lib/agentReview.ts';

let n = 0;
const step = (actionType, extra = {}) => ({ clientId: `s${++n}`, actionType, value: null, url: 'https://a.example/form', selector: null, ...extra });
const ids = (r) => r.map(x => `${x.clientId}:${x.reason}`);

test('a field typed into twice keeps the last fill', () => {
  n = 0;
  const steps = [step('navigate', { url: 'https://a.example/form' }), step('fill', { selector: '#email', value: 'a' }), step('click', { selector: '#other' }), step('fill', { selector: '#email', value: 'b' })];
  assert.deepEqual(ids(findRedundant(steps)), ['s2:refilled']);
});

test('fills of the same field match on any shared selector', () => {
  n = 0;
  const steps = [step('navigate'), step('fill', { selectors: ['#q', 'input[name="q"]'] }), step('fill', { selectors: ['[data-testid="q"]', 'input[name="q"]'] })];
  assert.deepEqual(ids(findRedundant(steps)), ['s2:refilled']);
});

test('typing sent off with Enter, or a new page, is not redundant', () => {
  n = 0;
  const a = [step('navigate'), step('fill', { selector: '#q', value: 'shoes' }), step('press', { value: 'Enter', selector: '#q' }), step('fill', { selector: '#q', value: 'hats' })];
  assert.deepEqual(findRedundant(a), []);
  n = 0;
  const b = [step('navigate'), step('fill', { selector: '#q' }), step('fill', { selector: '#q', url: 'https://a.example/other' })];
  assert.deepEqual(findRedundant(b), []);
});

test('a clear click followed by a fill drops the clear and the earlier fill', () => {
  n = 0;
  const steps = [step('navigate'), step('fill', { selector: '#city', value: 'Paris' }), step('click', { selector: 'button[aria-label="Clear"]' }), step('storage-snapshot'), step('fill', { selector: '#city', value: 'Rome' })];
  const r = findRedundant(steps);
  assert.deepEqual(r.map(x => x.clientId).sort(), ['s2', 's3']);
  assert.equal(r.find(x => x.clientId === 's3').reason, 'cleared');
});

test('a clear click by its label, with nothing typed before, is kept', () => {
  n = 0;
  const steps = [step('navigate'), step('click', { selector: '#x1', label: 'Reset' }), step('fill', { selector: '#city' })];
  assert.deepEqual(findRedundant(steps), []);
});

test('a control that only contains a clear-like word inside another word is kept', () => {
  n = 0;
  const steps = [step('navigate'), step('fill', { selector: '#n' }), step('click', { selector: '#b', label: 'Clearance sale' }), step('fill', { selector: '#n', url: 'https://a.example/x' })];
  assert.deepEqual(findRedundant(steps), []);
});

test('the same address twice in a row drops the second; storage snapshots stay', () => {
  n = 0;
  const steps = [step('navigate', { url: 'https://a.example/' }), step('storage-snapshot'), step('navigate', { url: 'https://a.example/' }), step('navigate', { url: 'https://a.example/b' })];
  assert.deepEqual(ids(findRedundant(steps)), ['s3:same-page']);
});

test('the first step is never left out', () => {
  n = 0;
  const steps = [step('fill', { selector: '#a' }), step('fill', { selector: '#a' })];
  assert.deepEqual(findRedundant(steps), []);
});

test('excludedSteps: unticked plus redundant not ticked again, never the first step', () => {
  n = 0;
  const steps = [step('navigate'), step('fill'), step('fill'), step('click')];
  const red = [{ clientId: 's2', reason: 'refilled', by: 's3' }, { clientId: 's4', reason: 'cleared', by: 's3' }];
  const out = excludedSteps(steps, new Set(['s1', 's3', 'gone']), new Set(['s4']), red);
  assert.deepEqual([...out].sort(), ['s2', 's3']);
});

test('replayVerdict names the first failed step', () => {
  const steps = [{ clientId: 'a' }, { clientId: 'b' }, { clientId: 'c' }];
  assert.deepEqual(replayVerdict(steps, { a: { status: 'passed' }, b: { status: 'passed' } }), { passed: true, failedAt: null });
  assert.deepEqual(replayVerdict(steps, { a: { status: 'passed' }, c: { status: 'failed' } }), { passed: false, failedAt: 3 });
});
