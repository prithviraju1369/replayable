import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caseLineOf, globalIdOf, lineOf, remoteLink, sentText, spaceOf, wanted } from './jiraLines.js';

const story = (key, outcomes, { openBugs = [] } = {}) => {
  const testCases = outcomes.map((outcome, i) => ({ key: `TC-${i}`, outcome, testIds: [`t${i}`] }));
  const passed = testCases.filter(c => c.outcome === 'passed').length;
  return { key, outcome: 'x', passed, total: testCases.length, openBugs, ready: passed === testCases.length, testCases };
};

test('the line says what the story came to, in our words and counts only', () => {
  assert.equal(lineOf(story('TT-1', ['passed', 'passed'])).title, 'Ready, all 2 test cases passed');
  assert.equal(lineOf(story('TT-1', ['passed'])).title, 'Ready, its test case passed');
  assert.equal(lineOf(story('TT-1', ['passed', 'failed', 'blocked', 'notChecked', 'notRun'])).title,
    '1 of 5 test cases passed · 1 failed · 1 could not be run · 1 checked nothing · 1 not run in the last 30 days');
  assert.equal(lineOf(story('TT-1', ['passed'], { openBugs: ['TT-9', 'TT-10'] })).title, 'Ready, its test case passed', 'bugs are Jira\'s own: not counted on the line');
  // No date: a line is written again only when what it says changes.
  const l = lineOf(story('TT-1', ['passed']));
  assert.equal(l.summary, 'The newest result of each environment, browser, device and data row in the last 30 days counts.'); assert.ok(!/\d{4}-\d\d/.test(JSON.stringify([l, lineOf(null), lineOf(null, { closed: true })])));
  // A story without tests, and lines that stopped: said once.
  assert.deepEqual([lineOf(null).final, lineOf(story('TT-1', [])).title], [true, 'No tests are linked to this story any more']);
  assert.equal(lineOf(null, { closed: true }).title, 'Results are no longer sent here');
  assert.equal(lineOf(story('TT-1', ['passed'])).final, false);
});

test('one global id for a story of a workspace, that says nothing of the workspace', () => {
  const org = '6f0b1f4e-1111-4222-8333-444455556666';
  assert.equal(globalIdOf(org, 'TT-1'), globalIdOf(org, 'TT-1'));
  assert.notEqual(globalIdOf(org, 'TT-1'), globalIdOf(org, 'TT-2'));
  assert.notEqual(globalIdOf(org, 'TT-1'), globalIdOf('6f0b1f4e-1111-4222-8333-444455556667', 'TT-1'));
  assert.ok(!globalIdOf(org, 'TT-1').includes(org) && globalIdOf(org, 'TT-1').length < 255);
  const body = remoteLink({ orgId: org, key: 'TT-1', line: lineOf(story('TT-1', ['passed'])), url: 'https://app.example/traceability?story=TT-1' });
  assert.deepEqual(Object.keys(body).sort(), ['application', 'globalId', 'object', 'relationship']);
  // Never resolved: Jira strikes a resolved link through.
  assert.deepEqual(Object.keys(body.object).sort(), ['summary', 'title', 'url']);
  assert.equal(JSON.parse(sentText(body))[1], 'Ready, its test case passed');
});

test('only the chosen spaces get a line; one that had a line and is no longer ours is told once', () => {
  assert.deepEqual([spaceOf('TT-1'), spaceOf('ab_c-12'), spaceOf('WEB-T12'), spaceOf('no key'), spaceOf(null)], ['TT', 'AB_C', null, null, null]);
  const stories = [story('TT-1', ['passed']), story('SEC-1', ['passed']), story('WEB-T3', ['passed']), story('Checkout', ['passed'])];
  const keys = (list) => list.map(w => `${w.key}:${w.line.title}`);
  const sent = (...k) => k.map(key => ({ kind: 'story', key }));
  assert.deepEqual(keys(wanted({ stories, sent: [], spaces: ['TT'], on: true })), ['TT-1:Ready, its test case passed']);
  // TT-2 had a line and no test is linked any more; SEC-9 is of a space that is not chosen now.
  assert.deepEqual(keys(wanted({ stories, sent: sent('TT-2', 'SEC-9'), spaces: ['TT'], on: true })),
    ['TT-1:Ready, its test case passed', 'TT-2:No tests are linked to this story any more', 'SEC-9:Results are no longer sent here']);
  // Off: every line that was written says so, and nothing else is written.
  assert.deepEqual(keys(wanted({ stories, sent: sent('TT-1'), spaces: ['TT'], on: false })), ['TT-1:Results are no longer sent here']);
});

const result = (outcome, browser = 'Chromium', environment = null, extra = {}) => ({ outcome, browser, environment, device: null, ...extra });
test('the line on a test case says where it passed and where not, by browser, environment and device, never a data row or a test', () => {
  assert.equal(caseLineOf([{ id: 't1', title: 'Secret test name', results: [result('failed', 'Firefox', 'Staging'), result('passed', 'Chromium', 'Staging')] }]).title, 'Failed: Firefox on Staging · Passed: Chromium on Staging');
  assert.equal(caseLineOf([{ id: 't1', results: [result('passed')] }]).title, 'Passed: Chromium');
  // Two data rows in one place: the worst, and how many of them.
  assert.equal(caseLineOf([{ id: 't1', results: [result('failed', 'Chromium', 'Prod', { row: 'jane@example.com' }), result('passed', 'Chromium', 'Prod', { row: 'bob' })] }]).title, 'Failed: Chromium on Prod (1 of 2 data rows)');
  assert.equal(caseLineOf([{ id: 't1', results: [result('blocked', 'WebKit', null), result('notRun', 'Chromium')] }]).title, 'Could not be run: WebKit · Not run since the test changed: Chromium');
  assert.equal(caseLineOf([{ id: 't1', results: [] }]).title, 'Not run in the last 30 days');
  const two = caseLineOf([{ id: 't1', results: [result('passed')], bugs: [{ key: 'TT-9', status: 'open' }, { key: 'TT-8', status: 'closed' }] }, { id: 't2', results: [], moreResults: 3 }]);
  assert.equal(two.title, 'Passed: Chromium · 1 test not run in the last 30 days · 3 more results · 1 open bug'); assert.match(two.summary, /2 tests are linked/);
  // A name the team typed is one plain line in Jira.
  assert.equal(caseLineOf([{ id: 't1', results: [result('passed', 'Chromium', 'Stag\ning‮')] }]).title, 'Passed: Chromium on Stag ing');
  const all = JSON.stringify(caseLineOf([{ id: 't1', title: 'Secret test name', results: [result('failed', 'Chromium', 'Prod', { row: 'jane@example.com' }), result('passed', 'Chromium', 'Prod', { row: 'x' })] }]));
  assert.ok(!all.includes('Secret') && !all.includes('jane'));
  assert.equal(caseLineOf([]).title, 'No tests are linked to this test case any more');
});

test('test cases of the chosen spaces get a line of their own, apart from the stories', () => {
  const tests = [{ id: 't1', testCase: 'TT-30', results: [result('passed')] }, { id: 't2', testCase: 'tt-30', results: [result('failed', 'Firefox')] }, { id: 't3', testCase: 'TT-T5', results: [] }, { id: 't4', testCase: 'HR-3', results: [] }, { id: 't5', testCase: null, results: [] }];
  const out = wanted({ stories: [story('TT-30', ['passed'])], tests, sent: [{ kind: 'case', key: 'TT-31' }], spaces: ['TT'], on: true });
  assert.deepEqual(out.map(w => [w.kind, w.key, w.line.title, w.testIds ?? null]), [
    ['story', 'TT-30', 'Ready, its test case passed', null],
    ['case', 'TT-30', 'Failed: Firefox · Passed: Chromium', ['t1', 't2']],
    ['case', 'TT-31', 'No tests are linked to this test case any more', null],
  ]);
  const org = '6f0b1f4e-1111-4222-8333-444455556666';
  assert.notEqual(globalIdOf(org, 'TT-30', 'story'), globalIdOf(org, 'TT-30', 'case'));
  assert.equal(globalIdOf(org, 'TT-30'), globalIdOf(org, 'TT-30', 'story'), 'a story keeps the id its line already has');
});

test('several tests of one test case are counted as tests, not as data rows; one still being recorded has not run', () => {
  assert.equal(caseLineOf([{ id: 'a', results: [result('failed', 'Chromium', 'Staging')] }, { id: 'b', results: [result('passed', 'Chromium', 'Staging')] }]).title, 'Failed: Chromium on Staging (1 of 2 tests)');
  assert.equal(caseLineOf([{ id: 'a', results: [result('failed', 'Chromium', 'S', { row: 'r1' }), result('passed', 'Chromium', 'S', { row: 'r2' })] }, { id: 'b', results: [result('passed', 'Chromium', 'S')] }]).title, 'Failed: Chromium on S (1 of 3 results)');
  assert.equal(caseLineOf([{ id: 'a', recording: true, results: [result('passed', 'Chromium', 'Staging')] }]).title, 'Not run in the last 30 days');
  // Not every test looked at: no test case is written, nor told goodbye.
  const tests = [{ id: 't1', testCase: 'TT-30', results: [result('passed')] }];
  assert.deepEqual(wanted({ stories: [], tests, sent: [{ kind: 'case', key: 'TT-31' }, { kind: 'story', key: 'TT-1' }], spaces: ['TT'], on: true, partial: true }).map(w => `${w.kind} ${w.key}`), ['story TT-1']);
});
