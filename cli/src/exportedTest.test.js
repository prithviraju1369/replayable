import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { testsInFile, chosenTests, stepsToRun, namesWithoutValue, jobOf } from './exportedTest.js';

const ID = '3f1c2a9e-0000-4000-8000-00000000000';
const bundle = { formatVersion: 1, standaloneSessions: [], projects: [{ name: 'Shop', sessions: [
  { sourceId: `${ID}1`, title: 'Buy', actions: [{ sequence: 2, actionType: 'click', locatorValue1: '#buy', locatorType: 'id', typed: false }, { sequence: 1, actionType: 'run-test', value: JSON.stringify({ sessionId: `${ID}2`, title: 'Sign in' }) }] },
  { sourceId: `${ID}2`, title: 'Sign in', actions: [{ sequence: 1, actionType: 'navigate', url: 'https://shop.example.com/' }, { sequence: 2, actionType: 'fill', locatorValue1: '#pw', value: '{{PASSWORD}}', typed: true }] },
] }] };

test('the file Export writes is read, with the steps the engine takes', () => {
  const tests = testsInFile(bundle);
  assert.deepEqual(tests.map(t => t.title), ['Buy', 'Sign in']);
  assert.deepEqual(tests[0].actions.map(a => [a.sequence, a.action_type, a.locator_value_1]), [[1, 'run-test', null], [2, 'click', '#buy']]);
  assert.equal(tests[1].actions[1].typed, true);
});

test('one test\'s steps as JSON, and the database\'s own shape, are read too', () => {
  const [a] = testsInFile([{ sequence: 1, actionType: 'click', locatorType: 'css', locatorValues: ['#a', '.b'], value: null, visualCheckData: null }]);
  assert.deepEqual([a.actions[0].locator_value_1, a.actions[0].locator_value_2, a.actions[0].locator_value_3], ['#a', '.b', null]);
  const [b] = testsInFile({ title: 'T', actions: [{ sequence: 1, action_type: 'fill', locator_value_1: '#a', value: 'x' }] });
  assert.deepEqual([b.title, b.actions[0].value], ['T', 'x']);
});

test('a file without a test says so, whatever it is', () => {
  for (const raw of [null, 'x', 5, {}, [], { actions: [] }, { projects: [] }, { projects: [{ name: 'P', sessions: [{ title: 'Empty', actions: [] }] }] }]) assert.throws(() => testsInFile(raw), /holds no test/);
});

test('a test is chosen by its title or its number', () => {
  const tests = testsInFile(bundle);
  assert.deepEqual(chosenTests(tests, null).length, 2);
  assert.deepEqual(chosenTests(tests, 'sign in').map(t => t.title), ['Sign in']);
  assert.deepEqual(chosenTests(tests, '1').map(t => t.title), ['Buy']);
  assert.throws(() => chosenTests(tests, 'Nope'), /1\. Buy; 2\. Sign in/);
});

test('the steps of the test it uses are put in place, and blocks unrolled', async () => {
  const tests = testsInFile(bundle);
  assert.deepEqual((await stepsToRun(tests[0], tests)).map(a => [a.sequence, a.action_type]), [[1, 'navigate'], [2, 'fill'], [3, 'click']]);
  const loop = testsInFile([{ actionType: 'block-start', value: '{"kind":"repeat","times":3}' }, { actionType: 'click', locatorValues: ['#a'] }, { actionType: 'block-end' }]);
  assert.equal((await stepsToRun(loop[0], loop)).length, 3);
  await assert.rejects(stepsToRun(tests[0], [tests[0]]), /not in this file/);
});

test('what has no value is named before anything runs', () => {
  const tests = testsInFile(bundle);
  assert.deepEqual(namesWithoutValue(tests[1].actions), ['PASSWORD']);
  assert.deepEqual(namesWithoutValue(tests[1].actions, { PASSWORD: 'x' }), []);
  const kept = testsInFile([{ actionType: 'remember', locatorValues: ['#a'], value: '{"name":"ORDER","from":"text"}' }, { actionType: 'fill', locatorValues: ['#b'], value: '{{ORDER}}' }]);
  assert.deepEqual(namesWithoutValue(kept[0].actions), []);
});

test('a value a step remembers is used, also when the command line gives one of the same name', () => {
  const [t] = testsInFile([{ actionType: 'remember', locatorValues: ['#a'], value: '{"name":"ORDER","from":"text"}' }, { actionType: 'fill', locatorValues: ['#b'], value: '{{ORDER}} {{HOST}}' }]);
  const given = { ORDER: 'old', HOST: 'h' };
  assert.deepEqual(jobOf(t, given).variables, { HOST: 'h' });
  assert.deepEqual(given, { ORDER: 'old', HOST: 'h' }, 'what was given is not changed');
});

const there = fs.existsSync(new URL('../../backend/src/lib/includedTests.js', import.meta.url));
test('the platform\'s own rules, copied, are the platform\'s', { skip: !there }, () => {
  // (variables.js: stepBlocks.js asks it which names are secret. knownFaultJudge.js: how a run with a known fault is judged, knownFault.js.)
  for (const f of ['includedTests.js', 'stepBlocks.js', 'variables.js', 'knownFaultJudge.js']) assert.equal(fs.readFileSync(new URL(`./mirror/${f}`, import.meta.url), 'utf8'), fs.readFileSync(new URL(`../../backend/src/lib/${f}`, import.meta.url), 'utf8'), `cli/src/mirror/${f} is not backend/src/lib/${f}: copy it again`);
});
