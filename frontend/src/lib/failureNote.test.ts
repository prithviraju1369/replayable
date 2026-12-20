import { test } from 'node:test';
import assert from 'node:assert/strict';
import { failureNote, wrongPageHeadline, wrongPageAdvice, typedSavedPassword, afterWrongPageNote } from './failureNote.js';
import { runVerdict, failureLine, stepOutcome, didNotMoveOnStep } from './runTrace.js';
import { checksPassedWords } from './runCounts.js';
const run = (s: string, types: Record<number, string> = {}, more: Record<number, any> = {}) => s.split('').map((c, i) => ({ sequence: i + 1, status: c === 'f' ? 'failed' : c === 'w' ? 'warned' : c === 's' ? 'skipped' : 'passed', action_type: types[i + 1] || 'click', ...(more[i + 1] || {}) }));
test('a run that passed adds nothing', () => { assert.equal(failureNote(run('ppw')), null); assert.equal(failureNote([]), null); });
test('a step that does something, then passes: said to be worth less', () => assert.equal(failureNote(run('ppppfppp')), '1 of 8 steps failed. The run went on without it, so the steps after it may have passed on the wrong page.'));
test('a check only looks', () => assert.equal(failureNote(run('ppfp', { 3: 'assert-element-has' })), '1 of 4 steps failed. It is a check, so the steps after it ran as usual.'));
test('several: which, and where to begin', () => {
  assert.equal(failureNote(run('pfpff')), '3 of 5 steps failed: 2, 4 and 5. Fix step 2 first: the others may have failed because of it.');
  assert.equal(failureNote(run('pfpf', { 2: 'assert-list' })), '2 of 4 steps failed: 2 and 4. Start with step 2.');
  assert.equal(failureNote(run('ffffffff')), '8 of 8 steps failed: 1, 2, 3, 4, 5 and 3 more. Fix step 1 first: the others may have failed because of it.');
});
test('the last step, a run that ended there, steps a block page kept from being tried, any order', () => {
  assert.equal(failureNote(run('ppf')), '1 of 3 steps failed. It was the last step.');
  assert.equal(failureNote(run('f')), '1 of 1 step failed. It was the last step.');
  assert.equal(failureNote(run('pf'), 6), '1 of 6 steps failed. The run ended there: 4 steps did not run.');
  const b = { visual_comparison: { blocked: { skipped: true } } };
  assert.equal(failureNote(run('pfff', {}, { 3: b, 4: b })), '1 of 4 steps failed. The 2 steps after it were not tried.');
  assert.equal(failureNote(run('ppf').reverse()), '1 of 3 steps failed. It was the last step.');
});

test('what a guard kept from running was not tried', () => {
  const g = { visual_comparison: { kind: 'guard', skipped: true, step: 2 } };
  assert.equal(failureNote(run('pfss', { 2: 'assert-element-has' }, { 3: g, 4: g })), '1 of 4 steps failed. The 2 steps after it were not tried.');
});

test('steps the test’s own "Fail a step when the page…" failed are their own failures; so are those after a page opened anew', async () => {
  // The runner's own sentences (engine/pageWentWrong.js), as a step's message begins with them.
  // @ts-ignore a plain module of the runner, read as it is
  const { errorPageMessage, scriptErrorMessage, questionMessage } = await import('../../../runner/src/engine/pageWentWrong.js');
  // The internet test: 3 opened the 404 page (the tick), 4 "Go to", 5 a script error, 8 a question no step answers.
  const steps = run('ppfpfppf', { 4: 'navigate' }, { 3: { error_message: errorPageMessage(404) }, 5: { error_message: scriptErrorMessage(['x is not defined']) }, 8: { error_message: questionMessage({ message: 'Sure?', accepted: false }) } });
  assert.equal(failureNote(steps), '3 of 8 steps failed: 3, 5 and 8. Step 3 did its work and the page went wrong by itself, so the steps after it ran as usual: each failure is one of its own.');
  assert.equal(failureNote(run('ppfp', {}, { 3: { error_message: errorPageMessage(500) } })), '1 of 4 steps failed. Step 3 did its work and the page went wrong by itself, so the steps after it ran as usual.');
  // A step that failed for its own reason, with the page's sentence after it, is its own reason first.
  assert.equal(failureNote(run('pfpff', {}, { 2: { error_message: `Element not found\n${errorPageMessage(404)}` } })), '3 of 5 steps failed: 2, 4 and 5. Fix step 2 first: the others may have failed because of it.');
  // A page opened anew between two failures.
  assert.equal(failureNote(run('pfpf', { 3: 'navigate' })), '2 of 4 steps failed: 2 and 4. A page was opened anew after step 2, so the later steps did not fail because of it: start with step 2.');
});

// Review of 2026-12-07 (Q2): "Failed at step 19 / 2 of 19 steps failed: 11 and 19. Start with step 11." Step 11
// had a known issue: the run failed at 19, and the note must not send the reader to 11.
test('a step that failed as its known issue says is told apart, and is never where to start', () => {
  const known = { known_fault: { why: 'BUG-77: the name is wrong' } };
  const steps = run('ppppppppppfpppppppf', { 11: 'assert-text-visible', 19: 'spacing-check' }, { 11: known });
  assert.equal(failureNote(steps), '1 of 19 steps failed. Step 11 failed too, as its known issue says: it is not counted. It was the last step.');
  // Two known ones and two real ones.
  assert.equal(failureNote(run('pfpfpfpf', { 2: 'assert-page', 4: 'assert-page', 6: 'assert-page', 8: 'assert-page' }, { 2: known, 6: known })), '2 of 8 steps failed: 4 and 8. Steps 2 and 6 failed too, as their known issues say: they are not counted. Start with step 4.');
  // Without a known issue the first failed step is the first by number, whatever kind of check it is.
  assert.equal(failureNote(run('ppppppppppfpppppppf', { 11: 'assert-text-visible', 19: 'spacing-check' })), '2 of 19 steps failed: 11 and 19. Start with step 11.');
  // Only known ones failed (said of a run that still failed for another reason): they are what there is to say.
  assert.equal(failureNote(run('pfp', { 2: 'assert-page' }, { 2: known })), '1 of 3 steps failed. It is a check, so the steps after it ran as usual.');
});

test('a wrong password: the headline names the cause, and the saved password is pointed at when one was typed', () => {
  assert.equal(wrongPageHeadline(4, 'Click “Login”'), 'The page did not move on after step 4 (Click “Login”)');
  const typed = [{ sequence: 2, action_type: 'fill', value: 'standard_user' }, { sequence: 3, action_type: 'fill', value: '{{PASSWORD}}', input_type: 'password' }, { sequence: 4, action_type: 'click' }];
  assert.equal(typedSavedPassword(typed, 4), true);
  assert.equal(typedSavedPassword(typed, 2), false, 'only steps up to the one the page stopped after');
  assert.equal(typedSavedPassword([{ sequence: 1, action_type: 'fill', value: '{{ADMIN_PASSWORD}}' }], 3), true, 'a saved secret by its name, whatever the field says it is');
  assert.equal(typedSavedPassword([{ sequence: 1, action_type: 'fill', value: 'Ann' }, { sequence: 2, action_type: 'click', value: '{{PASSWORD}}' }], 3), false);
  assert.equal(wrongPageHeadline(4, 'Click “Login”', true), 'Sign-in did not work: the page did not move on after step 4 (Click “Login”)');
  assert.equal(wrongPageAdvice(4, true), 'Check the saved password under “Recorded secrets” on the test’s page. The screenshot of step 4 shows what the site said.');
  assert.equal(wrongPageAdvice(4), 'Look at the screenshot of step 4: the site may have shown an error.');
});

// The third review of 2026-12-07, B1: one first cause on every screen.
test('a wrong saved password: the headline, the line under it, the step row and the one sentence for lists say the same cause', () => {
  const at = (sequence: number, status: string, o: Record<string, unknown>) => ({ sequence, status, url: 'https://www.saucedemo.com/inventory.html', page_url: 'https://www.saucedemo.com/', ...o });
  const results = [
    at(1, 'passed', { action_type: 'navigate', value: 'https://www.saucedemo.com/', url: 'https://www.saucedemo.com/' }),
    at(2, 'passed', { action_type: 'fill', value: 'standard_user', locator_value_1: '#user-name', url: 'https://www.saucedemo.com/' }),
    at(3, 'passed', { action_type: 'fill', value: '{{PASSWORD}}', input_type: 'password', locator_value_1: '#password', url: 'https://www.saucedemo.com/' }),
    at(4, 'passed', { action_type: 'click', locator_value_1: '#login-button', visual_check_data: { label: 'Login' }, url: 'https://www.saucedemo.com/' }),
    at(5, 'failed', { action_type: 'click', locator_value_1: '#add', visual_check_data: { label: 'Add to cart', within: 'Sauce Labs Onesie' }, error_message: 'Element not found within 15000ms with any of 7 selectors' }),
    at(6, 'failed', { action_type: 'assert-text-visible', value: 'Your Cart', error_message: 'Text "Your Cart" was not visible within 10000ms' }),
  ] as never[];
  const o = { status: 'failed', results, expectedSteps: 6, failureReason: null };
  const v = runVerdict(o);
  assert.equal(v.title, 'Sign-in did not work: the page did not move on after step 4 (Click “Login”)');
  assert.equal(v.note, '2 of 6 steps failed after it: they ran on the wrong page.');
  assert.equal(v.lookAt, 4); assert.equal(v.signIn, true);
  assert.equal(afterWrongPageNote(results, 4, 6), v.note);
  assert.equal(failureLine(o), 'Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”.');
  assert.equal(didNotMoveOnStep(results), 4);
  // The step row: it was done, and amber says the page did not move on.
  const row = stepOutcome(results[3], { didNotMoveOn: true });
  assert.deepEqual([row.tone, row.summary], ['warning', 'Done, but the page did not move on']);
  assert.equal(stepOutcome(results[3]).tone === 'warning', false);
  // A failure on its own page: the step itself, in one sentence.
  const own = [results[0], { ...(results[5] as object), sequence: 2, page_url: 'https://www.saucedemo.com/inventory.html' }] as never[];
  assert.equal(failureLine({ status: 'failed', results: own, expectedSteps: 2, failureReason: null }), 'Failed at step 2, Check that the page says “Your Cart”: The text “Your Cart” was not on the page (waited 10 s).');
  assert.equal(didNotMoveOnStep(own), null);
  assert.equal(failureLine({ status: 'completed', results: own.slice(0, 1), expectedSteps: 1, failureReason: null }), null);
});

// B5: a check that is turned off was not run and did not fail.
test('checks passed are counted of those that ran', () => {
  assert.equal(checksPassedWords({ checks: 6, checksPassed: 5, checksTurnedOff: 1 }), '5 of 5 that ran (1 turned off)');
  assert.equal(checksPassedWords({ checks: 6, checksPassed: 5 }), '5 of 6');
  assert.equal(checksPassedWords({ checks: 6, checksPassed: 4, checksTurnedOff: 1 }), '4 of 5 that ran (1 turned off)');
});

test('designs that were not compared: the headline says why when they share one reason', () => {
  const unread = (seq: number, message: string) => ({ sequence: seq, status: 'warned', action_type: 'visual-check', visual_comparison: { kind: 'design', verdict: 'not-compared', notCompared: { code: 'refused', message } } });
  const ok = { sequence: 1, status: 'passed', action_type: 'click' };
  const noToken = 'This project has no Figma token. Any member can save one in the project’s settings (Projects, Settings, Design checks).';
  let v = runVerdict({ status: 'completed', results: [ok, unread(2, noToken), unread(3, noToken)] });
  assert.equal(v.title, 'Passed, designs not compared');
  assert.match(v.reason, /2 designs were not compared: this project has no Figma token\.$/);
  // Different reasons are not merged into one.
  v = runVerdict({ status: 'completed', results: [ok, unread(2, noToken), unread(3, 'Figma is not answering. Try again later.')] });
  assert.match(v.reason, /2 designs were not compared \(the reason is on each one\)\.$/);
  // A window that could not be made a phone's width (a run in the person's own browser).
  v = runVerdict({ status: 'completed', results: [ok, unread(2, 'The window could not be made 390 × 844 in your own browser (the page area is 500 wide). The button “Menu” was not found on the page: it may only be shown on a narrower page. So this design was not compared. Run the test on a computer or in the cloud for the exact size.')] });
  assert.match(v.reason, /1 design was not compared: the window could not be made 390 × 844 in your own browser \(the page area is 500 wide\)\.$/);
});
