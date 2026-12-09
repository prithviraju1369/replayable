// "Run in this browser" and a check of the page's address, title or text (stepCode.js browserNeeds):
// what is refused is read from the check's rule, never from the text a person checks for. A check
// "the page's text contains: Your cart is empty" was refused, with a sentence that blamed code the
// test never had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserNeeds, browserRefusal } from './stepCode.js';
import { neededApp } from '../stepVersions.js';

const page = (spec) => ({ sequence: 3, action_type: 'assert-page', value: JSON.stringify(spec) });
const OUT = ', which a run in your own browser cannot do. Run it on a computer with the desktop app, or in the cloud.';

test('a page check is judged by its rule: a text that ends in "empty", or is the word "part", runs in the own browser', () => {
  for (const spec of [
    { what: 'text', op: 'contains', value: 'Your cart is empty' },
    { what: 'title', op: 'equals', value: 'Your cart is empty' },
    { what: 'text', op: 'matches', value: 'Your cart is empty' },
    { what: 'address', op: 'contains', value: 'part' },
    { what: 'title', op: 'equals', value: 'notEquals' },
    { what: 'text', op: 'contains', value: 'It says "part" and notMatches' },
    { what: 'title', op: 'equals', value: 'Inbox (empty)' },
  ]) {
    assert.equal(browserNeeds(page(spec)), null, JSON.stringify(spec));
    assert.equal(browserRefusal([page(spec)], { recorder: '1.0.30' }), null, JSON.stringify(spec));
    // The desktop rule read the rule all along: both say the same now.
    assert.equal(neededApp([page(spec)]), null, JSON.stringify(spec));
  }
});

test('the rules the own browser does not judge are still refused, each with its own sentence', () => {
  for (const [spec, says] of [
    [{ what: 'address', part: 'path', op: 'equals', value: '/cart' }, 'checks one part of the page’s address'],
    [{ what: 'title', op: 'notEquals', value: 'Your cart is empty' }, 'checks that the page’s title is not a given one'],
    [{ what: 'text', op: 'notMatches', value: 'empty' }, 'checks that the page’s text does not match a pattern'],
    [{ what: 'address', op: 'empty' }, 'checks that the page’s address is empty'],
    [{ what: 'title', op: 'notEmpty' }, 'checks that the page’s title is not empty'],
  ]) {
    assert.equal(browserNeeds(page(spec)), 'never', JSON.stringify(spec));
    assert.equal(browserRefusal([page(spec)]).message, `Step 3 of this test ${says}${OUT}`, JSON.stringify(spec));
    assert.equal(neededApp([page(spec)]), '1.1.37', JSON.stringify(spec));
  }
  // A value that is no rule at all is the engine's to refuse, in its own words.
  for (const value of ['', 'not json', '[]', 'null', '"part"']) assert.equal(browserNeeds({ action_type: 'assert-page', value }), null, value);
});

test('"done the way your code does it" is never said of a step that has nothing of code', () => {
  // Refused for a reason no sentence names, without `code`: not blamed on code.
  for (const a of [
    { sequence: 2, action_type: 'assert-page', value: JSON.stringify({ what: 'text', op: 'contains', value: 'Your cart is empty' }) },
    { sequence: 2, action_type: 'click', locator_value_1: '#a' },
  ]) assert.equal(browserRefusal([a]), null);
  // A step from code still says so; so does a check whose own rules are the code's.
  assert.equal(browserRefusal([{ sequence: 2, action_type: 'navigate', url: 'https://shop.test/', code: { status: 'ok' } }]).message, `Step 2 of this test is done the way your code does it${OUT}`);
  assert.equal(browserRefusal([{ sequence: 2, action_type: 'assert-list', locator_value_1: 'ul', value: JSON.stringify({ items: { selector: 'li' }, rules: [{ kind: 'sorted', by: 'code' }] }) }]).message, `Step 2 of this test is done the way your code does it${OUT}`);
});

test('a step that is turned off: a recorder that leaves it out may run the test, an older one is told which it needs', async () => {
  const { recorderNeeds, RECORDER_6 } = await import('./stepCode.js');
  const off = { sequence: 4, action_type: 'assert-browser', value: '{}', turned_off: true };   // a step a browser can never do, left out
  assert.equal(RECORDER_6, '1.0.32');
  assert.equal(recorderNeeds(off), RECORDER_6);
  assert.equal(browserRefusal([off], { recorder: '1.0.32' }), null);
  const old = browserRefusal([off], { recorder: '1.0.31' });
  assert.equal(old.code, 'RECORDER_TOO_OLD');
  assert.match(old.message, /^Step 4 of this test needs a newer Replayable Recorder \(1\.0\.32 or newer\) than the one in this Chrome \(1\.0\.31\)\./);
  assert.equal(browserRefusal([{ ...off, turned_off: false }], { recorder: '1.0.32' }).code, 'CODE_STEPS', 'switched on, it is the step a browser cannot do again');
});
