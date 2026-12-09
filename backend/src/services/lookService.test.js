import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subjectOf, wholePicture } from './lookService.js';

// What a picture is OF: an edit that changes it forgets the accepted pictures (forgetWhenSubjectChanged).
test('the page from top to bottom is another picture than the window\'s; how much may differ is not what it is of', () => {
  const step = (v, locator = null) => ({ action_type: 'assert-looks-same', locator_value_1: locator, value: JSON.stringify(v) });
  const window = subjectOf(step({ target: '', ignore: ['#clock'], strictness: 'normal' }));
  assert.equal(window, '["",["#clock"]]', 'as every step saved so far has it');
  assert.notEqual(subjectOf(step({ target: '', ignore: ['#clock'], strictness: 'normal', whole: true })), window, 'a value that gains "whole" starts over');
  assert.equal(subjectOf(step({ target: '', ignore: ['#clock'], strictness: 'normal', whole: false })), window);
  assert.equal(subjectOf(step({ target: '', ignore: ['#clock'], strictness: 'loose', mayDiffer: { share: 0.02 } })), window, 'as with "How strict"');
  assert.equal(subjectOf({ action_type: 'assert-accessible', value: '{}' }), null);
});

// What counts toward the plan's storage (usageService.storedBytes): a picture of the whole page,
// top to bottom, as the engine takes one (runner looksSame.js takeLook: `whole` on a step that
// names no element).
test('only a picture of the whole page, top to bottom, is marked to count toward the plan\'s storage', () => {
  const step = (v, extra = {}) => ({ value: JSON.stringify(v), locator_value_1: null, code: null, ...extra });
  assert.equal(wholePicture(step({ target: '', whole: true })), true);
  for (const s of [step({ target: '' }), step({ whole: false }), step({ whole: 'true' }), step({ whole: true }, { locator_value_1: '#hero' }), step({ whole: true }, { code: { locator: { testId: 'hero' } } }), { value: '{oops' }, null])
    assert.equal(wholePicture(s), false, JSON.stringify(s));
});
