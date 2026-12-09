// "Fail a step when the page…" (the test page's More settings; APP-SIDE.md feature 9): the words a
// person reads, when the one-time question is asked, and the line under a failed step of a run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeFailWhenSaying, FAIL_WHEN_BOXES, FAIL_WHEN_HEADING, FAIL_WHEN_HINT, failWhenSummary, tickedToast, tickForAllQuestion, tickedForAllToast, asksForAll, errorPageBeforeLine, errorPageBeforeOf, failWhenSettingHref, OPEN_THAT_SETTING, tickedOf, pageWentWrongOf, ownSettingLine } from './failWhen.ts';

test('the block reads as designed', () => {
  assert.equal(FAIL_WHEN_HEADING, 'Fail a step when the page…');
  assert.deepEqual(FAIL_WHEN_BOXES.map(b => b.label), [
    'shows an error page (such as “Page not found” or “Server error”)',
    'has a hidden error: something in the page broke although it looks fine (also in parts from other sites, such as visitor counters)',
    'opens a pop-up question (such as “Leave this page?”) that no step answers']);
  assert.equal(FAIL_WHEN_HINT, 'Each one is off until you tick it. The step in which it happens fails, and the run goes on. The check “It has no errors” looks once, at its own step; these watch every step. A run in your own browser cannot watch for these yet.');
  // Plain words: no request, response, selector or element.
  for (const words of [FAIL_WHEN_HINT, ...FAIL_WHEN_BOXES.map(b => b.label)]) assert.doesNotMatch(words, /request|response|selector|element|exception|dialog/i);
});

test('a tick says what the test now does, and the closed panel names what is not the default', () => {
  assert.equal(tickedToast('errorPage', true), 'This test now fails a step when the page shows an error page');
  assert.equal(tickedToast('scriptError', true), 'This test now fails a step when the page has a hidden error (something in it broke although it looks fine)');
  assert.equal(tickedToast('question', true), 'This test now fails a step when the page opens a pop-up question that no step answers');
  assert.equal(tickedToast('errorPage', false), 'This test no longer fails a step when the page shows an error page');
  assert.equal(failWhenSummary({ errorPage: true }), 'fails on an error page');
  assert.equal(failWhenSummary({ question: true, errorPage: true }), 'fails on an error page and a pop-up question no step answers');
  assert.equal(failWhenSummary({ errorPage: true, scriptError: true, question: true }), 'fails on an error page, a hidden error and a pop-up question no step answers');
  for (const v of [null, undefined, {}, { errorPage: false }]) assert.equal(failWhenSummary(v), '', JSON.stringify(v));
  assert.deepEqual(tickedOf({ question: true, scriptError: false, errorPage: true }), ['errorPage', 'question']);
});

test('the first tick in a project asks once whether the other tests get it too', () => {
  assert.deepEqual(tickForAllQuestion('errorPage', 79), {
    title: 'Tick this for the other tests of this project too?',
    message: '79 other tests would also fail a step when the page shows an error page.',
    confirmLabel: 'Tick for all 80', cancelLabel: 'Only this test' });
  assert.equal(tickForAllQuestion('question', 1).message, '1 other test would also fail a step when the page opens a pop-up question that no step answers.');
  assert.equal(tickedForAllToast('errorPage', 80), 'All 80 tests of this project now fail a step when the page shows an error page');
  const none = { errorPage: 0, scriptError: 0, question: 0 };
  assert.equal(asksForAll('errorPage', true, { others: 79, ticked: none }), true);
  // Not when another test has it already (it is not the first time), when unticking, or alone in the project.
  assert.equal(asksForAll('errorPage', true, { others: 79, ticked: { ...none, errorPage: 1 } }), false);
  assert.equal(asksForAll('scriptError', true, { others: 79, ticked: { ...none, errorPage: 3 } }), true);
  assert.equal(asksForAll('errorPage', false, { others: 79, ticked: none }), false);
  assert.equal(asksForAll('errorPage', true, { others: 0, ticked: none }), false);
  assert.equal(asksForAll('errorPage', true, null), false);
  // Asked once on a visit of the page: the next box ticked asks nothing.
  assert.equal(asksForAll('scriptError', true, { others: 79, ticked: none }, true), false);
});

test('a failed step after an error page points at the setting, until the box is ticked', () => {
  const failed = { status: 'failed', visual_comparison: { kind: 'element', errorPageBefore: { status: 404 } } };
  assert.equal(errorPageBeforeOf(failed, null), 404);
  assert.equal(errorPageBeforeLine(404), 'The page before this showed an error page (404). To fail right there next time: More settings → Fail a step when the page…');
  assert.equal(OPEN_THAT_SETTING, 'Open that setting');
  assert.equal(failWhenSettingHref('abc'), '/tests/abc?settings=fail-when');
  assert.equal(errorPageBeforeOf(failed, { errorPage: true }), null);
  assert.equal(errorPageBeforeOf(failed, { question: true }), 404);
  for (const r of [{ ...failed, status: 'passed' }, { ...failed, status: 'warned' }, { status: 'failed', visual_comparison: null }, { status: 'failed', visual_comparison: { errorPageBefore: { status: 200 } } }, { status: 'failed', visual_comparison: { errorPageBefore: { status: 'x' } } }, null]) assert.equal(errorPageBeforeOf(r, null), null, JSON.stringify(r));
});

test('the upload page says what an upload does to "Fail a step when the page…", only where it changes it', () => {
  const on = { failWhen: { before: null, after: { question: true } } };
  assert.equal(codeFailWhenSaying([{}, {}], 2), null, 'tests the same as before say nothing');
  assert.equal(codeFailWhenSaying([on, on], 2), 'These tests will fail a step when the page opens a pop-up question that no step answers, as they do in your code. Each can be unticked on its page, under More settings.');
  assert.equal(codeFailWhenSaying([on], 3), '1 of these tests will fail a step when the page opens a pop-up question that no step answers, as it does in your code. Each can be unticked on its page, under More settings.');
  assert.equal(codeFailWhenSaying([{ failWhen: { before: { scriptError: true }, after: null } }], 1), 'This test will no longer fail a step when the page has a hidden error (something in it broke although it looks fine): your code does not any more.');
  for (const words of [codeFailWhenSaying([on], 1)!]) assert.doesNotMatch(words, /request|response|selector|element|exception|dialog/i);
});

test('a step the test’s own setting failed is known by its sentence, and is said to be the setting’s', async () => {
  // @ts-ignore a plain module of the runner, read as it is
  const { errorPageMessage, scriptErrorMessage, questionMessage } = await import('../../../runner/src/engine/pageWentWrong.js');
  assert.equal(pageWentWrongOf(errorPageMessage(404)), 'errorPage');
  assert.equal(pageWentWrongOf(scriptErrorMessage(['x is not defined', 'y'])), 'scriptError');
  assert.equal(pageWentWrongOf(questionMessage({ message: 'Leave the page?', accepted: true })), 'question');
  // A step that failed for its own reason begins with that reason: the page's sentence is added after it.
  assert.equal(pageWentWrongOf(`Element not found\n${errorPageMessage(404)}`), null);
  assert.equal(pageWentWrongOf(null), null);
  assert.equal(ownSettingLine('errorPage'), 'This test fails a step when the page shows an error page: the step itself did what it should.');
});

test('a "Go to" may say that its page may be an error page: offered only where a rule would fail it, and always where it is set', async () => {
  const { MAY_BE_ERROR_PAGE, mayBeErrorPage, offersMayBeErrorPage, mayBeErrorPageLabel, MAY_BE_ERROR_PAGE_LINE } = await import('./failWhen.ts');
  const goTo = { action_type: 'navigate', url: 'https://shop.test/no-such-page' };
  // The word the engine and the import read (runner pageWentWrong.js, backend lib/failWhen.js).
  assert.equal(MAY_BE_ERROR_PAGE, 'may-be-error-page');
  assert.equal(mayBeErrorPage({ ...goTo, input_type: MAY_BE_ERROR_PAGE }), true);
  assert.equal(mayBeErrorPage(goTo), false);
  assert.equal(mayBeErrorPage({ action_type: 'fill', input_type: MAY_BE_ERROR_PAGE }), false, 'only a "Go to" can say it');
  // Nothing ticked and no rule of the visit's own: the choice would change nothing, so it is not shown.
  assert.equal(offersMayBeErrorPage(goTo, null), false);
  assert.equal(offersMayBeErrorPage(goTo, { scriptError: true }), false);
  // The test's box is ticked, or the visit came from Cypress with its own rule: offered.
  assert.equal(offersMayBeErrorPage(goTo, { errorPage: true }), true);
  assert.equal(offersMayBeErrorPage({ ...goTo, code: { status: 'ok' } }, null), true);
  // Set already: always offered, so that it can be taken off.
  assert.equal(offersMayBeErrorPage({ ...goTo, input_type: MAY_BE_ERROR_PAGE }, null), true);
  assert.equal(offersMayBeErrorPage({ action_type: 'click' }, { errorPage: true }), false);
  assert.equal(mayBeErrorPageLabel(false), 'This page may be an error page');
  assert.equal(mayBeErrorPageLabel(true), 'This page must not be an error page');
  assert.match(MAY_BE_ERROR_PAGE_LINE, /does not fail/);
});
