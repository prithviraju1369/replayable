import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { humanizeStepError, missingName } from './stepErrors.js';

test('an engine message is said as a person would, and the raw text is kept for the details', () => {
  const found = humanizeStepError('Element not found within 15000ms with any of 5 selectors');
  assert.equal(found?.summary, 'Could not find it on the page after 15 s');
  assert.equal(found?.detail, 'Element not found within 15000ms with any of 5 selectors');
  // Whatever follows "Element not found" (a selector, usually) is not what a reader needs first.
  assert.equal(humanizeStepError('Element not found: .product-grid')?.summary, 'Could not find it on the page');
  // A text check says the TEXT was not on the page, and what to do next (the usability review of 2026-12-06, B3).
  const text = humanizeStepError('Text "Welcome back" was not visible within 5000 ms');
  assert.equal(text?.summary, 'The text “Welcome back” was not on the page (waited 5 s)');
  assert.match(text?.next || '', /^What to do: look at the screenshot to see what the page said\. .*“Change this step”/);
  assert.equal(humanizeStepError('net::ERR_CONNECTION_REFUSED at http://localhost:3000')?.summary, 'The site refused the connection');
  assert.equal(humanizeStepError(null), null);
});

test('a message nobody wrote a rule for keeps its first sentence', () => {
  assert.equal(humanizeStepError('Something odd happened. Stack: at foo (bar.js:1)')?.summary, 'Something odd happened.');
});

test('a date field given a text written another way is said whole, with what to do (runner dateFieldWords)', () => {
  for (const said of [
    'This date field takes a date written 2026-12-05 (year, month, day); the text of this step is written another way. Write it 2026-12-05, or in “Use a variable” choose Dates: 2026-11-27.',
    'This time field takes a time written 09:30 (hours, minutes); the text of this step is written another way. Write it 09:30.',
    'This date and time field takes a date and time written 2026-12-05T09:30 (year, month, day, then the time); the text of this step is written another way. Write it 2026-12-05T09:30.',
    'This month field takes a month written 2026-12 (year, month); the text of this step is written another way. Write it 2026-12.',
    'This week field takes a week written 2026-W49 (year, week); the text of this step is written another way. Write it 2026-W49.',
  ]) assert.equal(humanizeStepError(said)?.summary, said);
});

// The sentences are read from the engine's own files, so the run page shows whole what a run says
// (review 2026-12-06: AE-4, AE-6, AE-1). Unknown words are cut after their first sentence, which is
// where each of these says what to do.
test('a date or time that does not exist, a scroll without a direction or a distance, and a drag that takes hold outside the window are said whole', () => {
  const engine = (file: string) => fs.readFileSync(new URL(`../../../runner/src/engine/${file}`, import.meta.url), 'utf8');
  const sentences = (text: string, start: RegExp) => [...text.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m => m[1]).filter(t => start.test(t));
  const noSuch = sentences(engine('dateFieldWords.js'), /^This .* field takes only /);
  assert.equal(noSuch.length, 5, 'one for each kind of date or time field');
  const handlers = engine('actionHandlers.js');
  const scroll = sentences(handlers, /^This scroll has no direction /), drag = sentences(handlers, /^The place where this drag takes hold /);
  assert.deepEqual([scroll.length, drag.length], [1, 1]);
  for (const said of [...noSuch, ...scroll, ...drag]) {
    assert.ok(said.length > 140 || /\. \S/.test(said), `more than a first short sentence: ${said}`);
    assert.equal(humanizeStepError(said)?.summary, said);
  }
  assert.equal(humanizeStepError(noSuch[0])?.summary, 'This date field takes only a date that exists; the text of this step is written the right way (year, month, day), but there is no such date. Check its month and its day.');
  assert.match(humanizeStepError(scroll[0])!.summary, /Make the step again with “Add step → Scroll”\.$/);
  assert.match(humanizeStepError(drag[0])!.summary, /Add a scroll step before this one that brings it into the window\.$/);
});

test('an element that was found and could not be used is said as the page\'s state, not as a timeout', () => {
  // The runner's words (Playwright's call log), from a run of 2026-11-24: a sign-in button the page kept greyed out.
  const notEnabled = 'elementHandle.click: Timeout 10000ms exceeded.\nCall log:\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not enabled\n    - retrying click action\n    - waiting 20ms\n    19 × waiting for element to be visible, enabled and stable\n       - element is not enabled\n     - retrying click action\n       - waiting 500ms\n';
  const found = humanizeStepError(notEnabled);
  assert.equal(found?.summary, 'It is on the page, but greyed out for 10 s, so it could not be clicked');
  assert.equal(found?.detail, notEnabled.trim(), 'the engine\'s own message stays available');
  assert.equal(humanizeStepError('locator.fill: Timeout 10000ms exceeded.\nCall log:\n  - element is not visible\n')?.summary, 'It is part of the page, but stayed hidden for 10 s, so it could not be filled in');
  assert.equal(humanizeStepError('locator.click: Timeout 10000ms exceeded.\nCall log:\n  - <div class="modal-backdrop"></div> intercepts pointer events\n  - retrying click action')?.summary, 'It is on the page, but something else covered it for 10 s, so it could not be clicked');
  assert.equal(humanizeStepError('locator.hover: Timeout 5000ms exceeded.\n  - element is not stable')?.summary, 'It is on the page, but kept moving for 5 s, so it could not be hovered');
  // The extension's own words for the same states (replay/stepExecutor.js waitActionable).
  assert.equal(humanizeStepError('Cannot click the element: it is disabled (waited 10000ms)')?.summary, 'It is on the page, but greyed out for 10 s, so it could not be clicked');
  assert.equal(humanizeStepError('Cannot click the element: it is covered by div.cookie-banner (waited 10000ms)')?.summary, 'It is on the page, but something else covered it for 10 s, so it could not be clicked');
  assert.equal(humanizeStepError('Cannot fill the element: it is read-only (waited 10000ms)')?.summary, 'The field is there, but the page does not let anyone type in it for 10 s, so it could not be filled in');
  // The engine retries until its time is up: the reason it wrote last is the one that held.
  assert.match(humanizeStepError('locator.click: Timeout 10000ms exceeded.\n  - element is not visible\n  - retrying\n  - element is not enabled\n')!.summary, /greyed out/);
  // The line every attempt starts with names all the states and means none of them.
  assert.equal(humanizeStepError('locator.click: Timeout 10000ms exceeded.\n  - waiting for element to be visible, enabled and stable')?.summary, 'locator.click: Timeout 10000ms exceeded.');
});

test('a check that failed is shown in its own words, whatever the page\'s text holds', () => {
  const total = 'cell “Total”: text should be the number $40.00 + $3.25 (it reads “$44.00”)';
  assert.equal(humanizeStepError(total)?.summary, total);
  // The page said "blocked" and "timeout": that is the page's text, not what went wrong.
  const blocked = 'text “Status”: text should be “Active” (it reads “Card blocked after a timeout. Access denied”)';
  // (Said as one sentence since the third review of 2026-12-07, B10.)
  assert.equal(humanizeStepError(blocked)?.summary, 'It should say “Active”. It says “Card blocked after a timeout. Access denied”.');
  assert.equal(humanizeStepError('badge “2”: text should be “3” (it reads “2”)')?.summary, 'It should say “3”. It says “2”.');
  const state = 'button “Pay”: State should be “open” (it is “blocked”)';
  assert.equal(humanizeStepError(state)?.summary, state);
  const page = 'The page title should be “Cart” (it is “Access denied”)';
  assert.equal(humanizeStepError(page)?.summary, page);
  const remember = 'Nothing to remember as ORDER_NUMBER: heading “Order”: it shows no text';
  assert.equal(humanizeStepError(remember)?.summary, remember);
  const style = 'button “Add to cart”: style “is-active” is missing (it has “btn blocked”)';
  assert.equal(humanizeStepError(style)?.summary, style);
  // The same said as "class", as every engine says it (an app not yet updated says "style").
  const cls = 'button “Add to cart”: class “is-active” is missing (it has “btn blocked”)';
  assert.equal(humanizeStepError(cls)?.summary, cls);
  // "Wait for an email": what did not arrive, what it said, and what is wrong with the mailbox.
  for (const own of [
    'No email arrived within 60 seconds: the step waited for an email to qa+k3@shop.com with “Your code” in its subject. No email at all arrived in that mailbox since the run started.',
    'The email: its text should contain “Welcome” (its text is not shown here)',
    'The mailbox (qa@shop.com at imap.gmail.com) refused the user name or password. Many providers want an app password here, not the account\'s own.',
    'The mail server (qa@shop.com at imap.shop.com) did not answer in time',
    'The mailbox\'s address has no password. A run in the cloud only reads a mailbox that has one.',
  ]) assert.equal(humanizeStepError(own)?.summary, own.slice(0, 400));
  // "Looks the same as last time": what changed, the first picture, and where it is not compared.
  for (const own of [
    'Card “Linen shirt” does not look the same as the accepted picture: its size changed from 316×153 to 316×149',
    'The page does not look the same as the accepted picture: 0.57% of it changed',
    'This is the first picture of this step here, so there was nothing to compare it with: it is kept as how the step should look from now on. Look at it once on this run\'s page.',
    'Not compared in this run: a run in your own browser takes no picture to compare. It is compared in the cloud, on a computer and from the command line.',
  ]) assert.equal(humanizeStepError(own)?.summary, own.split('\n')[0].slice(0, 400).replace('accepted picture', 'accepted screenshot').replace('first picture', 'first screenshot').replace('no picture', 'no screenshot'));
  // One word for what we take of the page: "screenshot" (review 2026-12-06, C8).
  assert.equal(humanizeStepError('The page does not look the same as the accepted picture: 0.57% of it changed')?.summary, 'The page does not look the same as the accepted screenshot: 0.57% of it changed');
  // A real block page is still said as one.
  assert.equal(humanizeStepError('Akamai blocked this request (reference 18.2f)')?.summary, 'The site blocked the automated browser');
  // A visit of Cypress's that the page answered with an error: both sentences.
  assert.equal(humanizeStepError('The page answered 404. In the code this fails the test.')?.summary, 'The page answered 404. In the code this fails the test.');
  // "Fail a step when the page…": what the page did by itself, in its own words, even when they say
  // "blocked" or "timeout".
  for (const own of ['The site showed an error page here (it answered 404).', 'The page asked “Request blocked: timeout” and no step answers it. It was answered Cancel.',
    'The page asked a question and no step answers it. It was answered OK.']) assert.deepEqual(humanizeStepError(own), { summary: own, detail: own });
  // The error the scripts threw is a technical detail.
  const thrown = 'The page\'s scripts had an error that nothing caught.\nThe error: “Error: navigation timeout, blocked”';
  assert.deepEqual(humanizeStepError(thrown), { summary: 'The page\'s scripts had an error that nothing caught.', detail: thrown });
  assert.equal(humanizeStepError('The page\'s scripts had 2 errors that nothing caught.\nThe first of them: “x”')?.summary, 'The page\'s scripts had 2 errors that nothing caught.');
});

test('a step that failed for its own reason says as well what the page did by itself during it', () => {
  const both = 'Element not found: #pay\nThe page asked “Are you sure?” and no step answers it. It was answered Cancel.';
  assert.deepEqual(humanizeStepError(both), { summary: `${humanizeStepError('Element not found: #pay')?.summary.replace(/\.+$/, '')}. The page asked “Are you sure?” and no step answers it. It was answered Cancel.`, detail: both });
  const thrown = 'cell “Total”: text should be the number 43.25 (it reads “$44.00”)\nThe page\'s scripts had an error that nothing caught.\nThe error: “TypeError: x”';
  assert.equal(humanizeStepError(thrown)?.summary, 'cell “Total”: text should be the number 43.25 (it reads “$44.00”). The page\'s scripts had an error that nothing caught.');
  assert.equal(humanizeStepError(thrown)?.detail, thrown);
  // A line of the page's own words that only looks like one is not taken for it.
  assert.equal(humanizeStepError('The page asked “x” and no step answers it. It was answered OK.')?.summary, 'The page asked “x” and no step answers it. It was answered OK.');
});

test('a stored value before any page says what to do, not only that no page is open', () => {
  for (const own of ['No page is open yet: open one first. To store it for the first page the test opens, move it, or change it and save it.',
    'No page is open yet: open one first. To do it for the first page the test opens, move it, or change it and save it.']) assert.equal(humanizeStepError(own)?.summary, own);
  // An older engine's sentence, as before.
  assert.equal(humanizeStepError('No page is open yet: open one first')?.summary, 'No page is open yet: open one first');
});

test('a step or a rule the app does not know is explained as an app older than the test', () => {
  assert.match(humanizeStepError('Unknown action type: remember')?.summary || '', /older than the test and does not know this kind of step \(remember\)\. Update the Replayable app/);
  assert.match(humanizeStepError('cell “Total”: a rule could not be checked (this rule is not understood)')?.summary || '', /does not know one of this check's rules\. Update the Replayable app/);
});

test('what the code\'s own locator found is said as it is, whatever the locator holds', () => {
  const say = (s: string) => humanizeStepError(`The code's own locator (${s}`)?.summary;
  assert.equal(say('css ".blocked" with the text "Access denied") finds 3 elements, and the code would refuse that: it has to find exactly one'), 'css ".blocked" with the text "Access denied": 3 of them are on the page, and the code allows exactly one. If you know which one it is, choose it on the test\'s page: open this step, “Which one”');
  assert.equal(say('data-test="box") finds a box with 2 fields in it, so which one to type into is not known'), 'data-test="box" is a box with 2 fields in it, so it is not clear which one to type into');
  assert.equal(say('data-test="box") finds a box with no field in it, so there is nothing to choose from'), 'data-test="box" is on the page, but there is no field in it to choose from');
  assert.equal(say('css ".price") finds 6 elements, and 1 of them is not shown: each of them should be'), 'css ".price": 6 are on the page and 1 of them is hidden, but each should be shown');
  assert.match(say('css "a[") cannot be used: Unexpected token')!, /cannot be used to find anything: Unexpected token/);
  assert.equal(humanizeStepError('Not run: step 3 before it guards the rest of the test, and it failed.')?.summary, 'Not run: step 3 before it guards the rest of the test, and it failed.');
});

// The usability review of 2026-12-06, B3: "Could not find it on the page after 15 s" named nothing.
test('a step that found nothing names the thing it looked for, and says what to do next', () => {
  const gone = 'Element not found within 15000ms with any of 5 selectors';
  const button = { action_type: 'click', input_type: 'button', value: null, locator_value_1: '//button[normalize-space()="Add to cart"]', selector_used: null };
  assert.equal(missingName(button), 'The button “Add to cart”');
  const said = humanizeStepError(gone, button);
  assert.equal(said?.summary, 'The button “Add to cart” was not on the page (waited 15 s)');
  assert.match(said?.next || '', /“Change this step”/); assert.match(said?.next || '', /record this part again/i);
  assert.equal(said?.detail, gone, 'the program\'s own words stay for the technical details');
  // A check made in the recorder names what it was pointed at.
  const badge = { action_type: 'assert-element-has', value: JSON.stringify({ target: 'badge “2”', rules: [{ kind: 'text', op: 'equals', value: '2' }] }), locator_value_1: '//span[@data-test="shopping-cart-badge"]' };
  assert.equal(humanizeStepError(gone, badge)?.summary, 'The badge “2” was not on the page (waited 15 s)');
  // A click whose kind is not known is not called a button.
  assert.equal(humanizeStepError(gone, { action_type: 'click', locator_value_1: '//a[normalize-space()="Proceed to payment"]' })?.summary, 'The button or link “Proceed to payment” was not on the page (waited 15 s)');
  // Without the step, or with a step that names nothing, the sentence of before.
  assert.equal(humanizeStepError(gone)?.summary, 'Could not find it on the page after 15 s');
  assert.equal(humanizeStepError(gone, { action_type: 'click', locator_value_1: 'div.x9 > span:nth-child(2)' })?.summary, 'Could not find it on the page after 15 s');
});

test('an "is hidden" check of something the page does not have: says which check to choose', () => {
  const check = (name: string) => ({ action_type: 'assert-element-has', locator_value_1: 'div.t', value: JSON.stringify({ target: 'the text “Settings”', rules: [{ kind: 'state', name }] }) });
  const gone = 'Not found on the page after 10 s (looked for in 4 ways)';
  assert.match(humanizeStepError(gone, check('hidden'))?.next || '', /“is not on the page at all”/);
  assert.doesNotMatch(humanizeStepError(gone, check('visible'))?.next || '', /at all/);
  assert.equal(humanizeStepError('The text “Settings”: it should not be on the page at all (it is there, but hidden)', check('absent'))?.summary, 'The text “Settings”: it should not be on the page at all (it is there, but hidden)');
  assert.match(humanizeStepError('“Settings” should not be on the page at all (it is there, but hidden)')?.next || '', /the screenshot does not show it/);
  assert.equal(humanizeStepError('“Settings” should not be on the page at all (it is there, but hidden)')?.summary, '“Settings” should not be on the page at all (it is there, but hidden)');
});

test('a check that found only something reading otherwise: says what was meant and what was there', () => {
  const said = humanizeStepError('Not found on the page after 10 s: nothing there reads “View All … Rooms”. The closest reads “View Details”.', { action_type: 'assert-element-has', locator_value_1: 'span.btn-label' });
  assert.equal(said?.summary, '“View All … Rooms” was not on the page (waited 10 s). The closest thing there says “View Details”.');
  assert.match(said?.next || '', /Change this step/);
  assert.equal(humanizeStepError('Not found on the page after 10 s: nothing there reads “Pay now”.')?.summary, '“Pay now” was not on the page (waited 10 s).');
});

test('the text of something hidden: said plainly, with what to do', () => {
  const one = humanizeStepError('“Status”: text should be “Paid” (it is hidden, so its text cannot be seen)');
  assert.equal(one?.summary, 'It should say “Paid”, but it is hidden: nobody can read it on the page.');
  assert.match(one?.next || '', /add it before this one\. If the text is meant to be hidden, .*“A text is on the page, shown or hidden…”/);
  assert.equal(humanizeStepError('Total: text should contain “$5 (net)” (it is hidden, so its text cannot be seen)')?.summary, 'It should contain “$5 (net)”, but it is hidden: nobody can read it on the page.');
  const more = humanizeStepError('Total: text should be more than 3 (it is hidden, so its text cannot be seen)');
  assert.equal(more?.summary, 'Total: text should be more than 3 (it is hidden, so its text cannot be seen)');
  assert.ok(more?.next);
});
