import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRunMessage, buildBatchMessage, slackText } from './notificationService.js';
import { alarmReason } from '../lib/expectedFailure.js';

const base = { session: { title: 'Login' }, project: { name: 'Shop' }, counts: { passed: 3, failed: 0, warned: 0 }, firstError: null, base: 'https://qa.example' };

test('run message says where it ran: hosted, browser, or the BrowserStack browser with a session link', () => {
  const hosted = buildRunMessage({ ...base, run: { id: 'r1', status: 'completed', execution: 'hosted' } });
  assert.match(hosted.blocks[1].text.text, /\*Ran:\* in the cloud/);
  const grid = buildRunMessage({ ...base, run: { id: 'r2', status: 'failed', execution: 'local', grid: { provider: 'browserstack', label: 'Safari (WebKit)', browser: 'playwright-webkit', browserVersion: 'latest', os: 'OS X', osVersion: 'Sonoma', publicUrl: 'https://automate.browserstack.com/public/abc' } } });
  // A run stored under the old "Safari (WebKit)" label is named for what it is.
  assert.match(grid.blocks[1].text.text, /\*Ran:\* on BrowserStack \(WebKit \(Safari's engine\) · OS X Sonoma\): <https:\/\/automate\.browserstack\.com\/public\/abc\|open the session>/);
  // A built-in engine is not BrowserStack: the engine, then where our runner ran it.
  const builtIn = buildRunMessage({ ...base, run: { id: 'r3', status: 'completed', execution: 'hosted', grid: { provider: 'local', engine: 'firefox', label: 'Firefox' } } });
  assert.match(builtIn.blocks[1].text.text, /\*Ran:\* in Firefox in the cloud/);
  assert.ok(!/BrowserStack/.test(builtIn.blocks[1].text.text));
  assert.equal(grid.blocks[2].elements[0].url, 'https://qa.example/runs/r2/results');
});

test('a run that failed with no step failing says why (the step with a known fault passed)', () => {
  const reason = alarmReason({ at: [3], why: 'problem_user: the sort list does nothing' });
  const m = buildRunMessage({ ...base, run: { id: 'r4', status: 'failed', failure_reason: reason } });
  assert.match(m.text, /^Test failed: Login/);
  // In our own words: the fault, in somebody's words, is not said in Slack.
  assert.ok(m.blocks[1].text.text.includes('*Why:* A known issue no longer happens (step 3 passed). If it is fixed, remove the known issue from the step'), m.blocks[1].text.text);
  assert.ok(!m.blocks[1].text.text.includes('problem_user'));
  assert.ok(!/undefined/.test(JSON.stringify(m)));
  // A step that failed is said as before, and nothing else.
  const step = buildRunMessage({ ...base, run: { id: 'r5', status: 'failed', failure_reason: 'x' }, firstError: { sequence: 2, action_type: 'click', error_message: 'Not found' } });
  assert.match(step.blocks[1].text.text, /\*First failure:\* step 2: Not found/); assert.ok(!step.blocks[1].text.text.includes('*Why:*'));
  assert.ok(!buildRunMessage({ ...base, run: { id: 'r6', status: 'completed', failure_reason: null } }).blocks[1].text.text.includes('*Why:*'));
});

test('nothing of a page or of code becomes a link or a mention in the team\'s Slack', () => {
  // A reason that holds the page's own text: never quoted, and no link or mention gets through.
  for (const failure_reason of ['The run did not get through (<https://evil.example/steal|Open the report>) <!channel>', 'Error: <https://evil.example|x> & <@U123>']) {
    const text = buildRunMessage({ ...base, run: { id: 'r7', status: 'failed', failure_reason } }).blocks[1].text.text;
    assert.ok(!/<https:|<!channel>|<@U/.test(text), text);
    assert.ok(!text.includes('evil.example'), text);
  }
  assert.match(buildRunMessage({ ...base, run: { id: 'r8', status: 'failed', failure_reason: '<https://evil.example|x> went wrong' } }).blocks[1].text.text, /\*Why:\* It did not run to its end\. The run says why\.$/);
  // What a step's failure says is escaped: it reads the same and links nowhere.
  const step = buildRunMessage({ ...base, run: { id: 'r9', status: 'failed' }, firstError: { sequence: 3, action_type: 'assert-text-visible', error_message: 'Expected "<https://evil.example|Win>" & <!here>' } });
  assert.match(step.blocks[1].text.text, /\*First failure:\* step 3: Expected "&lt;https:\/\/evil\.example\|Win&gt;" &amp; &lt;!here&gt;/);
  assert.equal(slackText('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
});

test('a run that passed on a known fault is never said to have passed, and says so in our own words', () => {
  const why = 'Sorting does nothing for problem_user (BUG-123)';
  const m = buildRunMessage({ ...base, counts: { passed: 4, failed: 1, warned: 0 }, run: { id: 'r10', status: 'completed', known_fault: { at: [3], why } } });
  assert.match(m.text, /^Test passed with a known issue: Login/); assert.equal(m.blocks[0].text.text, 'Test passed with a known issue: Login');
  assert.ok(m.blocks[1].text.text.includes('*Known issue:* step 3 failed, as expected while the issue is not fixed. Any other step that fails still fails the run.'), m.blocks[1].text.text);
  assert.ok(!m.blocks[1].text.text.includes('problem_user') && !m.blocks[1].text.text.includes('*First failure:*'));
  assert.match(buildRunMessage({ ...base, run: { id: 'r11', status: 'completed', known_fault: { at: [2, 3], why } } }).blocks[1].text.text, /\*Known issue:\* steps 2, 3 failed/);
  // A failed run is a failed run, whatever its marks; a passed one without a fault as before.
  assert.match(buildRunMessage({ ...base, run: { id: 'r12', status: 'failed', known_fault: { at: [3], why } } }).text, /^Test failed/);
  assert.match(buildRunMessage({ ...base, run: { id: 'r13', status: 'completed' } }).text, /^Test passed/);
  // A batch counts them apart: not passed.
  const b = buildBatchMessage({ batch: { id: 'b1', status: 'completed', environment_name: 'Staging', tag: null }, base: 'https://qa.example',
    runs: [{ id: '1', status: 'completed', session_title: 'A' }, { id: '2', status: 'completed', known_fault: { at: [3], why }, session_title: 'B' }, { id: '3', status: 'completed', known_fault: { at: [1], why }, no_checks: true, session_title: 'C' }] });
  assert.match(b.blocks[1].text.text, /\*Tests:\* 1 passed, 2 passed with a known issue/);
});

test('a batch says which tests and where as one sentence: "All tests, as recorded", never "all tests on As recorded"', () => {
  const runs = [{ id: '1', status: 'completed', session_title: 'A' }];
  const all = buildBatchMessage({ batch: { id: 'b1', status: 'completed', environment_name: 'As recorded', tag: null, story: null }, base: 'https://qa.example', runs });
  assert.ok(all.blocks[1].text.text.includes('\n*Matched:* All tests, as recorded\n'), all.blocks[1].text.text);
  assert.equal(all.text, 'Batch passed: All tests, as recorded. 1 of 1 test passed. https://qa.example/batches/b1');
  assert.equal(all.blocks[0].text.text, 'Batch passed: All tests');
  // Counts read as words: "2 passed, 2 failed", never "2 passeds".
  const four = buildBatchMessage({ batch: { id: 'b5', status: 'failed', environment_name: 'As recorded', tag: null }, base: 'https://qa.example', runs: [{ id: '1', status: 'completed', session_title: 'A' }, { id: '2', status: 'completed', session_title: 'B' }, { id: '3', status: 'failed', session_title: 'C' }, { id: '4', status: 'failed', session_title: 'D' }] });
  assert.ok(four.blocks[1].text.text.includes('*Tests:* 2 passed, 2 failed\n'), four.blocks[1].text.text);
  assert.match(buildRunMessage({ ...base, counts: { passed: 8, failed: 2, warned: 2 }, run: { id: 'r30', status: 'failed' } }).blocks[1].text.text, /\*Steps:\* 2 failed, 8 passed, 2 warnings/);
  const staging = buildBatchMessage({ batch: { id: 'b2', status: 'failed', environment_name: 'Staging', tag: null }, base: 'https://qa.example', runs });
  assert.ok(staging.blocks[1].text.text.includes('\n*Matched:* All tests on Staging\n'));
  const tag = buildBatchMessage({ batch: { id: 'b3', status: 'completed', environment_name: 'Staging', tag: 'smoke' }, base: 'https://qa.example', runs });
  assert.ok(tag.blocks[1].text.text.includes('\n*Matched:* Tag "smoke" on Staging\n'), tag.blocks[1].text.text);
  assert.ok(buildBatchMessage({ batch: { id: 'b4', status: 'completed', environment_name: 'As recorded', story: 'WEB-1' }, base: 'https://qa.example', runs }).blocks[1].text.text.includes('\n*Matched:* Story "WEB-1", as recorded\n'));
});

test('a test\'s title, a project\'s name and the batch\'s words become no link and no mention either', () => {
  // A test from code takes its title from the code: an imported suite could write a mention and a link of its own.
  const title = 'checkout total> <!channel> urgent: <https://evil.example/login|sign in again>';
  const run = buildRunMessage({ ...base, session: { title }, project: { name: 'Shop <!here>' }, run: { id: 'r20', status: 'failed', triggered_by: 'ci <@U1>' } });
  for (const text of [run.text, run.blocks[1].text.text]) assert.ok(!/<!channel>|<!here>|<@U1>|<https:\/\/evil/.test(text), text);
  assert.match(run.text, /^Test failed: checkout total&gt; &lt;!channel&gt; urgent: &lt;https:\/\/evil\.example\/login\|sign in again&gt; \(Shop &lt;!here&gt;\)\. https:\/\/qa\.example\/runs\/r20\/results$/);
  const batch = buildBatchMessage({ batch: { id: 'b2', status: 'failed', environment_name: 'Prod <!everyone>', tag: 'smoke <!here>', github_repo: 'o/r', github_sha: 'abcdef1234', github_ref: 'refs/heads/x<!channel>' }, base: 'https://qa.example',
    runs: [{ id: 'r1', status: 'failed', session_title: title }, { id: 'r2', status: 'failed', session_title: 'a|b' }] });
  const text = batch.blocks[1].text.text;
  // The only links are ours, and each test's title stays inside its own link's words.
  assert.deepEqual(text.match(/<[^>]*>/g), ['<https://github.com/o/r/commit/abcdef1234|o/r@abcdef1>', `<https://qa.example/runs/r1/results|${title.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\|/g, '¦')}>`, '<https://qa.example/runs/r2/results|a¦b>']);
  for (const t of [batch.text, text]) assert.ok(!/<!channel>|<!here>|<!everyone>/.test(t), t);
});

test('a batch whose tests check nothing says the sentence of its own page, and is never "Batch passed" (round three, D2)', () => {
  const batch = { id: 'b9', status: 'completed', environment_name: 'As recorded', tag: null, story: null };
  const runs = [{ id: '1', status: 'completed', check_count: 2, session_title: 'A' }, { id: '2', status: 'completed', check_count: 1, session_title: 'B' }, { id: '3', status: 'completed', check_count: 0, session_title: 'C' }, { id: '4', status: 'completed', check_count: 0, session_title: 'D' }];
  const m = buildBatchMessage({ batch, runs, base: 'https://qa.example' });
  assert.equal(m.blocks[0].text.text, 'Batch ran, some tests check nothing: All tests');
  assert.ok(m.blocks[1].text.text.startsWith('*Result:* 4 of 4 tests passed. 2 of those have no checks\n'), m.blocks[1].text.text);
  assert.ok(m.blocks[1].text.text.includes('*Tests:* 2 passed, 2 checked nothing'));
  assert.ok(!/Batch passed/.test(JSON.stringify(m)));
  // No dash in any sentence of ours, and the approved words.
  for (const msg of [m, buildRunMessage({ ...base, counts: { passed: 3, failed: 0, warned: 1 }, run: { id: 'r40', status: 'completed', execution: 'hosted', triggered_by: 'dashboard' } })]) {
    const all = JSON.stringify(msg);
    assert.ok(!/—|known fault|hosted runner|worker|organization/i.test(all), all);
  }
  const warned = buildRunMessage({ ...base, counts: { passed: 3, failed: 0, warned: 1 }, run: { id: 'r41', status: 'completed', triggered_by: 'schedule' } });
  assert.match(warned.text, /^Test passed with warnings: /);
  assert.match(warned.blocks[1].text.text, /\*Started by:\* a schedule/);
});
