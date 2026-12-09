import test from 'node:test';
import assert from 'node:assert/strict';
import { MARK_MENU_LABEL, EITHER_MENU_LABEL, EITHER_CONFIRM, eitherTitle } from './stepMenuWords.ts';
import { FEATURE_GUIDE } from './featureGuide.ts';

test('the step menu names the two checks it combines, and a known issue can always be marked', () => {
  assert.equal(EITHER_MENU_LABEL, 'Pass if either this check or the one before it holds…');
  assert.equal(eitherTitle(9, 10), 'Combine step 9 and step 10 into one check that passes when either is true?');
  assert.equal(EITHER_CONFIRM, 'Combine the two checks');
  assert.equal(MARK_MENU_LABEL, 'Mark as a known issue…');
});
test('the guide tells the way through the step menu in the menu’s own words', () => {
  const item = FEATURE_GUIDE.flatMap(s => s.items).find(i => i.name === 'A known issue');
  assert.ok(item && item.how[0].includes(`“${MARK_MENU_LABEL}”`));
});
