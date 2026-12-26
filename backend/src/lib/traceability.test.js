import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanKey, storyKey, failureKey, keysInTitle, outcomeOf, testOutcome, worst, buildTraceability, knownFaultReason } from './traceability.js';
import { junitXml, xml } from './junitXml.js';
import { mayTell, shareable, shareableAddress, shareableError, shareableReason, shareableStep } from './shareable.js';
import { alarmReason, cutReason, notCheckedReason } from './expectedFailure.js';
import { statusFor } from './zephyr.js';
import { bugTextOf } from './bugWords.js';

test('a key is one line, a Jira one in capitals, and nothing that could be markup', () => {
  assert.equal(cleanKey(' web-185711 '), 'WEB-185711'); assert.equal(cleanKey('web-t12'), 'WEB-T12'); assert.equal(cleanKey('C 123'), 'C 123'); assert.equal(storyKey(' web-1 '), 'WEB-1'); assert.equal(storyKey('login'), 'login'); assert.notEqual(storyKey('login'), storyKey('Login'));
  for (const no of ['', '   ', null, 5, ['WEB-1'], '<b>', 'a"b', 'a\u0000b', 'x'.repeat(61), 'W-1, W-2', 'a;b', 'a\u200bb', 'a\u202eb', 'a\ud800', 'a\ufeff\u2066', '\u3164', 'W\u2800', 'a\ufe0f', 'a\u034f', '\u115f', 'WEB-1 WEB-2', 'WEB-1/WEB-2', 'a/b', '=1', '-x']) assert.equal(cleanKey(no), null, String(no));
});
test('keys in a title: test cases apart from stories, standards are none', () => {
  assert.deepEqual(keysInTitle('WEB-185711 TC-1 Sign in'), { testCase: 'TC-1', stories: ['WEB-185711'] });
  assert.deepEqual(keysInTitle('[WEB-T12] pays (SHOP-3, SHOP-4)'), { testCase: 'WEB-T12', stories: ['SHOP-3', 'SHOP-4'] });
  assert.deepEqual(keysInTitle('reads UTF-8 and ISO-8601, not a-b-12 nor WEB-1x'), { testCase: null, stories: [] });
});
test('what a run came to', () => {
  const o = (r) => outcomeOf(r);
  assert.equal(o(null), 'notRun'); assert.equal(o({ status: 'completed', verified: true }), 'passed'); assert.equal(o({ status: 'completed' }), 'notChecked', 'doing steps verifies nothing'); assert.equal(o({ status: 'completed', verified: true, no_checks: true }), 'notChecked');
  assert.equal(o({ status: 'completed', verified: true, blocked: true }), 'blocked', 'a step that only warned met the block'); assert.equal(o({ status: 'completed', verified: true, failed_count: 1, first_error: 'x' }), 'failed', 'a late result');
  assert.equal(o({ status: 'completed', outdated: true }), 'notRun'); assert.equal(o({ status: 'running' }), 'running');
  assert.equal(o({ status: 'failed', failed_count: 1, first_error: 'Element not found' }), 'failed');
  assert.equal(o({ status: 'failed', failed_count: 1, blocked: true }), 'blocked'); assert.equal(o({ status: 'failed', failed_count: 0 }), 'blocked');
  assert.equal(o({ status: 'failed', failed_count: 1, first_error: 'Variable {{X}} is not defined for this run' }), 'blocked');
  assert.equal(worst(['passed', 'notChecked']), 'notChecked'); assert.equal(worst(['blocked', 'failed']), 'failed'); assert.equal(worst([]), 'notRun');
});
const T = (id, o) => ({ id, title: id, project: 'P', testCase: null, stories: [], outcome: 'passed', bugs: [], ...o });
test('the page: tests of one test case together, a story ready when all its test cases passed, whatever its bugs', () => {
  const r = buildTraceability([
    T('a', { testCase: 'TC-2', stories: ['W-10', 'W-9'] }), T('b', { testCase: 'TC-2', stories: ['W-10'], outcome: 'notChecked' }), T('c', { stories: ['W-10'] }),
    T('d', { testCase: 'TC-1', stories: ['W-9'], bugs: [{ key: 'W-77', status: 'closed' }] }), T('e', {}), T('f', { stories: ['W-11'], bugs: [{ key: 'W-78', status: 'open' }] }),
  ]);
  assert.deepEqual(r.stories.map(s => [s.key, s.outcome, s.passed, s.total, s.ready]), [['W-9', 'passed', 2, 2, true], ['W-10', 'notChecked', 1, 2, false], ['W-11', 'passed', 1, 1, true]]);
  assert.deepEqual(r.stories[2].openBugs, ['W-78'], 'a bug not done is still named');
  assert.deepEqual(r.stories[1].testCases.map(c => [c.key, c.testIds]), [['TC-2', ['a', 'b']], [null, ['c']]]);
  assert.deepEqual(r.noStory, ['e']); assert.equal(r.tests.length, 6, 'every test once');
  assert.equal(r.summary.withoutTestCase, 3); assert.equal(r.summary.openBugs, 1); assert.equal(r.summary.ready, 2);
});
test('JUnit: the key in the name and as a property; a failure is written once; a test without a check is passed with checks="0"', () => {
  const out = junitXml({ name: 'A & B', timestamp: '2026-12-01T10:00:00Z', cases: [
    { title: 'Sign in', project: 'Shop', outcome: 'passed', testCase: 'WEB-T1', stories: ['WEB-1', 'WEB-2'], started_at: '2026-12-01T10:00:00Z', completed_at: '2026-12-01T10:00:02.500Z' },
    { title: 'WEB-T2 pays', project: 'Shop', outcome: 'failed', testCase: 'WEB-T2', problems: [{ step: 3, text: 'Check <b>', error: 'it reads "x" & y\u0000' }] },
    { title: 'WEB-T11', outcome: 'blocked', testCase: 'WEB-T1', reason: 'blocked by the site' }, { title: 'n', outcome: 'notChecked' }, { title: 'm', outcome: 'notRun', reason: 'no environment' }] });
  assert.match(out, /<testsuites name="A &amp; B" tests="5" failures="1" errors="1" time="2\.500">/);
  assert.match(out, /name="WEB-T1 Sign in" classname="Shop" time="2\.500"/); assert.match(out, /name="test_key" value="WEB-T1"/); assert.match(out, /name="requirements" value="WEB-1,WEB-2"/);
  assert.match(out, /<testcase name="WEB-T2 pays"/); assert.match(out, /name="WEB-T1 WEB-T11"/, 'T11 does not hold T1');
  // A failure says the step's number and name, then what happened (the QA-terms review of 2026-12-06, C9).
  // Written once (the third review of 2026-12-07, B2): the message is the headline, the text holds only what it does not say.
  assert.match(out, /<failure message="Step 3, Check &lt;b&gt;: it reads &quot;x&quot; &amp; y"><\/failure>/);
  const more = junitXml({ name: 'x', cases: [{ title: 'Cart', outcome: 'failed', environment: 'Staging', startedBy: 'Ana Rao', counts: { steps: 8, actions: 6, checks: 2, checksPassed: 1, checksFailed: 1 }, problems: [{ step: 8, text: 'Check badge “2”', expected: 'The check holds', error: 'It was not as the step expects. The run says what there was.' }] }] });
  assert.match(more, /<failure message="Step 8, Check badge “2”: It was not as the step expects\. The run says what there was\.">Expected: The check holds<\/failure>/);
  for (const [k, v] of [['environment', 'Staging'], ['started_by', 'Ana Rao'], ['steps', '8'], ['actions', '6'], ['checks', '2'], ['checks_passed', '1'], ['checks_failed', '1']]) assert.ok(more.includes(`<property name="${k}" value="${v}"/>`), k);
  // A test that ran and checks nothing is a passed test with `checks="0"` and a line of output; one that was not run is skipped.
  assert.match(out, /errors="1" time="2\.500" skipped="1"/); assert.equal((out.match(/<skipped /g) || []).length, 1); assert.ok(!out.includes('\u0000'));
  assert.match(out, /<testcase name="n"[^>]*>\n      <properties>\n        <property name="checks" value="0"\/>\n      <\/properties>\n      <system-out>The test ran and passed, but it has no check/);
  assert.equal(xml('a\ud800b\n'), 'ab&#10;');
  assert.ok(!junitXml({ name: 'x', strict: true, cases: [{ title: 'a', outcome: 'passed', testCase: 'W-T1' }] }).includes('<properties>'));
});

test('a known fault: amber when only its steps failed, a failure the day they pass, said in our own words', () => {
  const why = 'problem_user: the sort list does nothing';
  const alarm = { status: 'failed', failed_count: 0, failure_reason: alarmReason({ at: [3], why }) };
  // Not "could not be judged": it was judged, and it failed as the code's own runner fails it.
  assert.equal(outcomeOf(alarm), 'failed'); assert.equal(statusFor(outcomeOf(alarm)), 'Fail');
  // Not reached (bot protection, a browser that ended, a marked step not checked), and every other run without a failed step, as before.
  for (const reason of [cutReason('the site’s bot protection refused it'), notCheckedReason({ at: [3], why }), 'No step reported a result (3 expected)', null]) assert.equal(outcomeOf({ status: 'failed', failed_count: 0, failure_reason: reason }), 'blocked', String(reason));
  // Passed with the marked step failed: a known fault, never "passed"; in Zephyr a failed execution; worse than running, better than nothing checked.
  const amber = { status: 'completed', failed_count: 1, verified: true, known_fault: { at: [3], why } };
  assert.equal(outcomeOf({ ...amber, known_fault: undefined }), 'failed', 'a late result of a run without one: failed, as before');
  assert.equal(outcomeOf(amber), 'knownFault'); assert.equal(statusFor('knownFault'), 'Fail');
  assert.deepEqual([worst(['passed', 'knownFault']), worst(['knownFault', 'notChecked']), worst(['knownFault', 'running'])], ['knownFault', 'notChecked', 'knownFault']);
  assert.equal(buildTraceability([{ id: 't', title: 'Sort', stories: ['WEB-1'], outcome: 'knownFault' }]).stories[0].ready, false, 'a story with a known fault is not ready');
  // The file and the bug say it without anybody's own words; the JUnit file skips a known fault, with its words.
  assert.equal(shareableReason(alarm.failure_reason), 'A known issue no longer happens (step 3 passed). If it is fixed, remove the known issue from the step');
  assert.equal(shareableReason(alarmReason({ at: [3, 4], why })), 'A known issue no longer happens (steps 3 and 4 passed). If it is fixed, remove the known issue from the step');
  assert.equal(shareableReason(notCheckedReason({ at: [2, 3], why })), 'A step with a known issue was not checked, so nothing is known about the issue');
  assert.equal(shareableReason(cutReason('the browser ended before the last step')), 'The run did not get through, so nothing is known about the known issue');
  const out = junitXml({ name: 'x', cases: [{ title: 'Sort', outcome: outcomeOf(alarm), reason: shareableReason(alarm.failure_reason), problems: [] }, { title: 'Sort 2', outcome: 'knownFault', reason: `Known issue: “${why}”`, problems: [] }, { title: 'Sort 3', outcome: 'knownFault', problems: [] }] });
  assert.match(out, /<failure message="A known issue no longer happens \(step 3 passed\)\. If it is fixed, remove the known issue from the step">/);
  assert.match(out, /<skipped message="Known issue: “problem_user: the sort list does nothing”"\/>/);
  assert.match(out, /<skipped message="Known issue"\/>/);
  assert.match(out, /failures="1" errors="0"/); assert.match(out, /skipped="2"/);
  // No bug is made of it by itself: no step failed, so there is nothing of the site to report.
  assert.equal(bugTextOf({ test: 'Sort', results: [{ sequence: 1, status: 'passed', action_type: 'click' }], runUrl: 'https://x/runs/1' }), null);
});

test('a test is as good as the worst of its browsers, environments and data rows', () => {
  const r = (...o) => testOutcome(o.map(outcome => ({ outcome })));
  assert.equal(r('passed', 'failed', 'passed'), 'failed'); assert.equal(r('passed', 'notRun'), 'notRun'); assert.equal(r('passed', 'passed'), 'passed'); assert.equal(r(), 'notRun');
});
test('the same failure: not the number of the step, not what the page answered, and which of two equal checks', () => {
  const check = { action_type: 'assert-text-visible', value: 'Paid', locator_value_1: '#s' }, other = { action_type: 'click', locator_value_1: '#b' };
  const key = (steps, n) => failureKey(steps.map((step, i) => ({ sequence: i + 1, step })), { ...steps[n - 1], sequence: n });
  const one = key([other, check], 2);
  assert.equal(key([other, other, other, check], 4), one, 'steps put in before it');
  assert.notEqual(key([other, { ...check, value: 'Sent' }], 2), one, 'another expectation'); assert.notEqual(key([other, { ...check, locator_value_1: '#t' }], 2), one, 'another element');
  assert.notEqual(key([check, other, check], 3), one, 'the second of two equal checks'); assert.equal(key([check, other, check], 1), one);
  assert.equal(key([{ ...check, code: { shown: 'role=status', key: 'a' } }], 1), key([{ ...check, code: { shown: 'role=status', key: 'b', learned: { x: 1 } }, locator_value_1: '#learned' }], 1), 'what a run learned is not another step');
  assert.notEqual(key([{ ...check, from_test: { id: 'x' } }], 1), one, 'the step of another test');
});

test('a text the test itself says: no query, no name and password, no token, no code, no card, no markup, only the first line', () => {
  const gone = [['https://ann:s3cr3t@shop.example/x?code=SSO-CODE-123&access_token=eyJabc', /ann|s3cr3t|SSO|eyJ|\?/], ['https://ann:p/w@x.com/a', /ann|p\/w/], ['//ann:pw1@x.com/a', /pw1/], ['myapp://cb?token=abc123', /token|abc/], ["see 'https://x.com/a?q='tok123456' now", /tok123/], ['go to https://x.com/a?q=one SECRETQ', /SECRETQ/], ['the page is on /cb?code=SSO123&state=abc)', /SSO|state/], ['https://idp/cb%3Fcode%3DABC123', /ABC123/], ['https://x.com/a;jsessionid=S3SS/b', /S3SS/], ['https://x.com/reset/8f3k2j9', /8f3k/], ['https://x.com/magic/QwErTyUiOpAsDfGhJkL', /QwEr/],
    ['went to page?key=K-9911', /K-9911/], ['header eyJhbGciOi.eyJzdWIi.abc-def', /eyJ|abc-def/], ['card 4111 1111 1111 1111 here', /4111/], ['card 4111.1111.1111.1111', /4111/], ['id 9f86d081884c7d659a2f', /9f86/], ['key sk_live_51H8xYzAbCdEfGh9', /51H8/], ['sk_live_a1.b2c3', /b2c3/], ['password is "hunter2" there', /hunter2/], ['password was: hunter2', /hunter2/], ['{"password":"hunter2"}', /hunter2/], ['client_secret: abcxyz', /abcxyz/], ['accessToken: abcxyz', /abcxyz/], ['Passwort: geheim', /geheim/], ['Cookie: sid=a1b2', /a1b2/], ['pass\u200bword: hunter2', /hunter2/], ['pin code 1234', /1234/], ['Your code is 482913', /482913/], ['Authorization: Bearer abc', /abc/], ['123-45-6789', /6789/], ['ann@corp.com', /ann/],
    ['<input value="4111111111111111"> x', /input|4111/], ['<input placeholder="a>b" value="CARD"', /CARD/], ['first\nsecond secret line', /second/], ['timeout\nCall log: - fill("x")', /fill/], ['Timeout 10000ms exceeded. Call log: - fill("x1")', /Call log|x1/], ['a\u202eb', /\u202e/], ['input[value="hunter2"]', /hunter2/]];
  for (const [text, re] of gone) assert.ok(!re.test(shareable(text)), `${text} → ${shareable(text)}`);
  for (const same of ['Text "Thank you" was not visible within 10000ms', 'Go to https://shop.example.com/orders/2024/cart', 'led to /orders/2024/summary, but', '3 of 4 items', 'it reads “£12.50”', 'Your token has expired', 'Password must have 8 characters', 'Could not pass the gate', 'a < b and c > d', '1 2 3 4 5 6 7 8 9 10 11 12 13 should be sorted', '[data-test="add-to-cart-sauce-labs-backpack-2"]', '#checkout-step-2-submit', 'Order 12345 was placed on 2026-12-01', 'https://staging2.shop.example.com/de/checkout/step-2', 'Secret Santa 2026']) assert.equal(shareable(same), same);
  assert.equal(shareableAddress('https://u:p@x.com/a?b#c'), ''); assert.equal(shareableAddress('https://x.com/a/•••/pay?b=1#c…'), 'https://x.com/a/•••/pay'); assert.equal(shareableAddress('javascript:alert(1)'), ''); assert.ok(shareable('x '.repeat(5000)).length <= 300);
  // It takes time in proportion to the text, and no more of it is read than is needed.
  for (const t of ['a', '+/a', ' ', '=/', '(/a', '<', '<a', '1', '1 ', 'a=', '?a=', 'eyJa', 'https://', '@', '“', 'pass', 'A1b']) { const t0 = performance.now(); for (let i = 0; i < 20; i++) shareable(t.repeat(20000)); assert.ok(performance.now() - t0 < 400, t); }
});
test('why a step failed is one of our own sentences; a step about what is private is only named', () => {
  for (const action_type of ['assert-cookie', 'assert-storage', 'assert-browser', 'api-call', 'db-query', 'email', 'dialog', 'force-response', 'assert-network-request', 'browser', 'remember', 'assert-compare', 'assert-any', 'assert-page-health', 'fill', 'select', 'press', 'element']) {
    const r = { action_type, value: JSON.stringify({ name: 'LEAK', url: 'LEAK', query: 'LEAK', value: 'LEAK' }), selector_used: '#LEAK', url: 'https://LEAK/', error_message: 'Cookie "session" has value "LEAK", expected x' };
    assert.ok(!/LEAK/.test(shareableStep(r) + shareableError(r)), action_type);
  }
  for (const [e, want] of [['Text "Tr0ub4dor&3" was not visible within 15000ms', 'It was not shown'], ['Element not found within 15000ms with any of 3 selectors', 'The element was not found'], ['page.goto: net::ERR_NAME_NOT_RESOLVED at https://x/?t=LEAK', 'The page could not be opened (ERR_NAME_NOT_RESOLVED)'], ['Field: current value should be “LEAK”', 'It was not as the step expects. The run says what there was.'],
    ['This step did not end within 10 minutes, so it was stopped and the browser was closed.', 'It did not end, so it was stopped'], ['This step did not end within 22 minutes, so it was stopped and the browser was closed.', 'It did not end, so it was stopped'],
    // "Fail a step when the page…": the page's own words, which may say "blocked" or "timeout", are not what the step failed for.
    ['The site showed an error page here (it answered 404).', 'The site showed an error page (it answered 404)'], ['The site showed an error page here (it answered 503).', 'The site showed an error page (it answered 503)'],
    ['The page asked “Request blocked: timeout LEAK” and no step answers it. It was answered Cancel.', 'The page asked a question that no step answers'], ['The page asked a question and no step answers it. It was answered OK.', 'The page asked a question that no step answers'],
    ['The page\'s scripts had an error that nothing caught.\nThe error: “Error: blocked by timeout LEAK”', 'The page’s scripts had an error that nothing caught'], ['The page\'s scripts had 3 errors that nothing caught.\nThe first of them: “x”', 'The page’s scripts had an error that nothing caught']]) assert.equal(shareableError({ action_type: 'assert-text-visible', error_message: e }), want);
  assert.equal(shareableStep({ action_type: 'fill', value: 'hunter2', locator_value_1: '#password' }), 'Type into #password'); assert.equal(shareableStep({ action_type: 'assert-text-visible', value: 'Paid' }), 'Check that this is shown: Paid'); assert.equal(shareableStep({ action_type: 'assert-text-visible', value: '{{DB_PASS}}' }), 'Check that this is shown:');
  assert.equal(shareableStep({ action_type: 'navigate', url: 'https://x.com/a?t=1' }), 'Go to https://x.com/a …'); assert.equal(shareableStep({ action_type: 'constructor' }), 'constructor'); assert.equal(shareableStep({ action_type: '<b>' }), 'Step');
  const has = (kind) => ({ action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind, value: 'x' }] }) });
  assert.deepEqual([mayTell(has('text')), mayTell(has('value')), mayTell(has('property')), mayTell({ action_type: 'assert-text-visible', value: 'a {{X}}' }), mayTell({ action_type: 'assert-cookie' }), mayTell({ action_type: 'fill', value: 'x' }), mayTell({ action_type: 'assert-text-visible', value: 'Paid' })], [true, false, false, false, false, false, true]);
  // A text set against another element: that one may be a field, whose content is quoted when the two differ.
  const against = (kind) => ({ action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind, op: 'equals', against: 'element', other: { target: 'Name' } }] }), error_message: '“Guest” text should be the text of Name, but it reads “a”, Name holds “LEAK”' });
  assert.deepEqual([mayTell(against('text')), mayTell(against('size'))], [false, true]); assert.doesNotMatch(shareableError(against('text')), /LEAK/);
});
test('why a run ended is one of our own sentences, and the one that is true', () => {
  const other = 'It did not run to its end. The run says why.';
  for (const [raw, want] of [
    ['No worker picked this run up within 24 hours, so it was ended. Open the desktop app', 'No computer took the run in time'],
    ['The run was interrupted', 'The run was interrupted'], ['The worker stopped responding and the run was not finished', 'The run was interrupted'], ['The worker finished without reporting a final status', 'The run was interrupted'], ['The cloud runners doing this run were stopped several times in a row', 'The run was interrupted'],
    ['No step reported a result (9 expected)', 'Not every step of the run reported a result'], ['Only 3 of 9 steps reported a result', 'Not every step of the run reported a result'],
    ['BrowserStack refused the saved key. Check', 'BrowserStack did not give a browser'], ['Every parallel of your BrowserStack plan was busy.', 'BrowserStack did not give a browser'],
    ['Firefox is not installed on this computer. Run', 'The browser is not on that computer'], ['WebKit could not be downloaded to this computer: LEAK', 'The browser is not on that computer'], ['Firefox was downloaded but cannot be started on this computer.', 'The browser is not on that computer'],
    ['The variable {{LEAK}} has no value for this run. The environment', 'A variable it uses has no value in this run'], ['These variables {{LEAK}}, {{B}} have no value for this run.', 'A variable it uses has no value in this run'], ['BASE_URL is not a full web address ("LEAK")', 'The address of the environment is not a full web address'],
    ['Session has no steps', 'The test has no steps'], ['session has no steps', 'The test has no steps'],
    ["no 'LEAK' environment exists", 'The environment it should run against is not there'], ['its environment was deleted', 'The environment it should run against is not there'], ['the test is being recorded', 'The test is still being recorded'],
    // What stands after the colon is somebody's words and decides nothing.
    ['The browser could not be started: LEAK was blocked, closed, interrupted by BrowserStack', 'The browser could not be started'], ['The run stopped before it finished: LEAK blocked by the environment, variable', 'The run was interrupted'],
    ['The worker could not run this: LEAK the site blocked it, no credits', other], ['The run could not be queued: LEAK timeout', other], ['connect LEAK@10.0.0.5 refused, No worker picked this run up', other], ['', ''], ['  ', ''], [null, '']]) assert.equal(shareableReason(raw), want, raw);
  assert.equal(shareableReason('LEAK', 'x'), 'x'); const t0 = performance.now(); for (const t of ['The variable ', "no '", 'a ', 'Only 1']) for (let i = 0; i < 50; i++) shareableReason(t.repeat(50000));
  // A pattern that backtracks takes seconds to minutes on these; a sound one well under one (0.65 s on a
  // laptop). The margin is for slower CI machines, where 1.5 s once failed a sound pattern.
  assert.ok(performance.now() - t0 < 5000);
});

test('a known fault in a JUnit file says the fault cleaned of what may open a door, as every word of a test is there', () => {
  // A person may write an address with a token, an email and a password into the fault: the file goes to CI and to apps.
  const why = 'Reset link https://shop.test/reset?token=8f3a9c2e7b1d4a6f fails for qa.lead@corp.example pw Winter2026x';
  const said = knownFaultReason({ at: [3], why });
  assert.match(said, /^Known issue: “Reset link https:\/\/shop\.test\/reset …”$/);
  for (const secret of ['8f3a9c2e7b1d4a6f', 'qa.lead@corp.example', 'Winter2026x', 'token=']) assert.ok(!said.includes(secret), `${secret} in ${said}`);
  // Plain words stay whole; no words, no quote.
  assert.equal(knownFaultReason({ why: 'Sorting does nothing for problem_user (BUG-123)' }), 'Known issue: “Sorting does nothing for problem_user (BUG-123)”');
  assert.equal(knownFaultReason(null), 'Known issue'); assert.equal(knownFaultReason({ at: [1] }), 'Known issue');
  assert.match(junitXml({ name: 'x', cases: [{ title: 'Reset', outcome: 'knownFault', reason: said, problems: [] }] }), /<skipped message="Known issue: “Reset link https:\/\/shop\.test\/reset …”"\/>/);
});
