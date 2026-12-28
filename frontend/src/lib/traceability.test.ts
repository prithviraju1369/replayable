import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bugText, notRunWhy, OUTCOME, showsTestCaseTile, STORY_BECAUSE, traceCsv, whereOf, type Trace, type TraceTest } from './traceability.ts';

const T = (o: Partial<TraceTest>): TraceTest => ({ id: 'a', title: 'Pays', projectId: 'p', project: 'Shop', testCase: null, stories: [], bugs: [], outcome: 'passed', run: null, results: [], moreResults: 0, ...o });
test('the server\'s outcomes all have words', async () => {
  // @ts-ignore a plain module of the server, read as it is
  const { OUTCOMES, RESULT_DAYS } = await import('../../../backend/src/lib/traceability.js');
  assert.deepEqual(Object.keys(OUTCOME).sort(), [...OUTCOMES].sort()); assert.equal(RESULT_DAYS, 30);
});
test('"tests not linked to a test case" is counted only for a team that keeps test cases in a tool', () => {
  assert.equal(showsTestCaseTile({ tests: 4, withoutTestCase: 4 }, false), false);
  assert.equal(showsTestCaseTile({ tests: 4, withoutTestCase: 3 }, false), true);
  assert.equal(showsTestCaseTile({ tests: 4, withoutTestCase: 4 }, true), true);
});
test('a story that is not verified says why in words that read on from "Not verified"', () => {
  for (const o of Object.keys(OUTCOME) as (keyof typeof OUTCOME)[]) { if (o === 'passed') assert.equal(STORY_BECAUSE[o], ''); else assert.match(STORY_BECAUSE[o], /^because a test /, o); }
  assert.equal(STORY_BECAUSE.failed, 'because a test failed');
});
test('why a test has no result that counts, and where one was', () => {
  const r = { outcome: 'notRun' as const, runId: 'r', at: '2026-12-01', environment: 'Staging', browser: 'Firefox', device: null, row: 'A' };
  assert.equal(notRunWhy(T({}), 30), 'Not run yet'); assert.equal(notRunWhy(T({ run: { id: 'r', at: 'x' } }), 30), 'Not run in the last 30 days');
  assert.match(notRunWhy(T({ results: [{ ...r, outdated: true }] }), 30), /changed after/); assert.equal(whereOf(r), 'Staging, Firefox, A'); assert.equal(whereOf({ ...r, environment: null, browser: 'Chromium', row: null }), '');
});
test('a spreadsheet cell is never a formula, and a comma or a quote does not move the rest', () => {
  const trace = { stories: [{ key: '=1+1', outcome: 'passed', passed: 1, total: 1, openBugs: [], ready: true, testCases: [{ key: '@x', outcome: 'passed', testIds: ['t1'] }] }], tests: [T({ id: 't1', title: 'a, "b"\nc' }), T({ id: 't2', title: '+tel', testCase: '-1' })], noStory: ['t2'], days: 30, summary: {} as any } as unknown as Trace;
  const lines = traceCsv(trace).split('\r\n'); assert.equal(lines[0], 'Story,Story verified,Linked test case,Test,Project,Result,Where it did not pass,Last run,Open bugs'); assert.equal(lines[1], `'=1+1,yes,'@x,"a, ""b""\nc",Shop,Last run passed,,,`); assert.equal(lines[2], `,,'-1,'+tel,Shop,Last run passed,,,`);
});
test('a bug has the steps up to the failure, what was expected and found, and nothing private', () => {
  const R = (sequence: number, status: string, o = {}) => ({ id: String(sequence), sequence, status, action_type: 'click', page_url: 'https://shop.example/orders/•••/pay?token=abc#x…', ...o }) as any;
  const results = [R(1, 'passed'), R(2, 'skipped'), R(3, 'failed'), R(4, 'failed')];
  const { title, text } = bugText({ test: 'Pays', testCase: 'TC-1', stories: ['W-1'], results, failed: results[2], sentence: r => `Step ${r.sequence}: go to https://user:pw@shop.example/a?session=secret now`, expected: () => 'Paid', happened: () => 'it was on https://shop.example/x?key=1#t now', environment: 'Staging', browser: 'Firefox', device: null, row: 'A', runUrl: 'http://localhost:3000/runs/1/results' });
  assert.equal(title, 'Pays: Step 3: go to https://…'); assert.ok(!/secret|token|pw@|key=1|user:/.test(text + title), text);
  assert.match(text, /^Test: Pays \(TC-1\)\nStory: W-1\n\nSteps\n1\. Step 1: .*\n3\. Step 3: /); assert.ok(!text.includes('Step 4')); assert.match(text, /Page: https:\/\/shop\.example\/orders\/•••\/pay\n/); assert.match(text, /Data row: A\nRun: http:\/\/localhost:3000\/runs\/1/);
  const many = Array.from({ length: 80 }, (_, i) => R(i + 1, i === 79 ? 'failed' : 'passed')); assert.match(bugText({ test: 'x', testCase: null, stories: [], results: many, failed: many[79], sentence: () => 's', expected: () => 'e', happened: () => 'h', environment: null, browser: 'Chromium', device: null, row: null, runUrl: 'u' }).text, /\(20 steps before these are in the run\)\n21\. s/);
});

test('what a bug may say is decided in one file, the server\'s', async () => {
  const fs = await import('node:fs');
  assert.equal(fs.readFileSync(new URL('./shareable.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../../backend/src/lib/shareable.js', import.meta.url), 'utf8'), 'copy backend/src/lib/shareable.js to frontend/src/lib/shareable.js');
});
test('a bug about a cookie, a request or an answer says neither what was expected nor what was found', () => {
  for (const action_type of ['assert-cookie', 'assert-network-request', 'api-call', 'dialog', 'assert-browser']) {
    const failed = { id: '2', sequence: 2, status: 'failed', action_type, value: 'LEAK', error_message: 'Cookie has value "LEAK"', page_url: null } as any, click = { id: '1', sequence: 1, status: 'passed', action_type, value: 'LEAK' } as any;
    const { title, text } = bugText({ test: 'Pays', testCase: null, stories: [], results: [click, failed], failed, sentence: () => 'Check that LEAK', expected: () => 'LEAK', happened: () => 'it was LEAK', environment: null, browser: 'Chromium', device: null, row: null, runUrl: 'u' });
    assert.ok(!/LEAK/.test(title + text), `${action_type}: ${text}`);
  }
  const went = { id: '1', sequence: 1, status: 'failed', action_type: 'click', page_url: null } as any;
  assert.ok(!/SSO123|abc/.test(bugText({ test: 'x', testCase: null, stories: [], results: [went], failed: went, sentence: () => 's', expected: () => 'Arrive on /home?x=abc', happened: () => 'The previous step did not lead to /home (the page is on /cb?code=SSO123&state=abc)', environment: null, browser: 'Chromium', device: null, row: null, runUrl: 'u' }).text));
});

test('what was typed is in a bug unless it is a secret: a password field, a saved value, a field that keeps one', () => {
  const base = { test: 'x', testCase: null, stories: [], environment: null, browser: 'Chromium', device: null, row: null, runUrl: 'u', expected: () => 'E', happened: () => 'H' };
  const R = (sequence: number, o: object) => ({ id: String(sequence), sequence, status: 'passed', action_type: 'fill', value: 'v', input_type: 'text', page_url: null, ...o }) as any;
  const name = R(1, { value: 'standard_user' }), pass = R(2, { value: 'LEAK', input_type: 'password' }), saved = R(3, { value: '{{PASSWORD}}' }), card = R(4, { value: 'LEAK' }), failed = R(5, { status: 'failed', action_type: 'click' });
  const words: Record<string, string> = { '1': 'Type “standard_user” into “Username”', '2': 'Type “LEAK” into “Secret word”', '3': 'Type the saved password into “Password”', '4': 'Type “LEAK” into “Card number”', '5': 'Click “Login”' };
  const { text } = bugText({ ...base, results: [name, pass, saved, card, failed], failed, sentence: r => words[r.id] });
  assert.match(text, /1\. Type “standard_user” into “Username”/); assert.ok(!/LEAK/.test(text), text); assert.match(text, /4\. Type “…” into “Card number”/); assert.match(text, /3\. Type the saved password into “Password”/);
});

test('what was typed into a field that keeps a secret is never in a bug, and what a check with a filled-in value found is not either', () => {
  const base = { test: 'x', testCase: null, stories: [], environment: null, browser: 'Chromium', device: null, row: null, runUrl: 'u', expected: () => 'E LEAK', happened: () => 'H LEAK' };
  const fill = { id: '1', sequence: 1, status: 'passed', action_type: 'fill', value: 'LEAK', page_url: null } as any, select = { ...fill, id: '2', sequence: 2, action_type: 'select' }, typed = { ...fill, id: '3', sequence: 3, action_type: 'element' };
  const failed = { id: '4', sequence: 4, status: 'failed', action_type: 'assert-text-visible', value: '{{DB_PASS}}', page_url: null } as any;
  const words: Record<string, string> = { '1': 'Type “LEAK” into “ssn”', '2': 'Choose “LEAK” in “Card”', '3': 'Set “Volume” to “LEAK”', '4': 'Check that “LEAK” is shown' };
  const { title, text } = bugText({ ...base, results: [fill, select, typed, failed], failed, sentence: r => words[r.id] }); assert.ok(!/LEAK/.test(title + text), text); assert.match(text, /Type “…” into “ssn”/);
  const shown = { ...failed, value: 'Paid' }; assert.match(bugText({ ...base, results: [shown], failed: shown, sentence: () => 'Check that “Paid” is shown', expected: () => '“Paid” is visible', happened: () => 'It reads “Unpaid”' }).text, /Expected\n“Paid” is visible\n\nWhat happened\nIt reads “Unpaid”/);
});

test('a bug of a test with data names the column and the field, never what the column holds', () => {
  const R = (sequence: number, o: object) => ({ id: String(sequence), sequence, status: 'passed', action_type: 'fill', input_type: 'text', page_url: null, ...o }) as any;
  const failed = R(3, { status: 'failed', action_type: 'assert-text-visible', value: '{{EXPECTED}}', error_message: 'The text “LEAK” was not on the page (waited 10 s)' });
  const words: Record<string, string> = { '1': 'Type {{USERNAME}} into “Username”', '2': 'Type “LEAK{{X}}” into “Note”', '3': 'Check that the page says “{{EXPECTED}}”' };
  const { title, text } = bugText({ test: 'Sign in', testCase: null, stories: [], results: [R(1, { value: '{{USERNAME}}' }), R(2, { value: 'LEAK{{X}}' }), failed], failed, sentence: r => words[r.id], expected: () => 'E', happened: () => 'The text “LEAK” was not on the page (waited 10 s)', environment: null, browser: 'Chrome', device: null, row: 'NEW-CUSTOMER', runUrl: 'u' });
  assert.equal(title, 'Sign in: Check that the page says “{{EXPECTED}}”');
  assert.match(text, /1\. Type \{\{USERNAME\}\} into “Username”/); assert.match(text, /2\. Type “…” into “Note”/); assert.match(text, /Data row: NEW-CUSTOMER/);
  assert.ok(!/LEAK/.test(title + text), text);
});

test('a test says "Last run passed", "Last run failed" or "Not run yet", and never "Ready" or "Never run"', () => {
  assert.deepEqual([OUTCOME.passed.label, OUTCOME.failed.label, OUTCOME.notRun.label], ['Last run passed', 'Last run failed', 'Not run yet']);
  assert.equal(OUTCOME.knownFault.label, 'Passed with a known issue');
  for (const o of Object.values(OUTCOME)) assert.ok(!/\bready\b|never run|fault|variable/i.test(`${o.label} ${o.short} ${o.why}`), o.label);
});
