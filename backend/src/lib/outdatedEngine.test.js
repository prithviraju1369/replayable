import test from 'node:test';
import assert from 'node:assert/strict';
import { isOutdatedEngineFailure, outdatedEngineMessage } from './outdatedEngine.js';

test('a computer whose app is older than the step: recognised by the sentence and the step together', () => {
  const each = { action_type: 'assert-list', value: JSON.stringify({ target: '4 values', each: [{ label: 'A', locators: ['#a'] }], rules: [] }) };
  assert.equal(isOutdatedEngineFailure('assert-list does not say which items to look at', each), true, 'values clicked one by one, read by an engine before them');
  assert.equal(isOutdatedEngineFailure('assert-list has a rule this version cannot check', { action_type: 'assert-list', value: '{"items":{"selector":"li"},"rules":[{"kind":"total"}]}' }), true);
  assert.equal(isOutdatedEngineFailure('Unknown action type: assert-compare', { action_type: 'assert-compare', value: '{}' }), true);
  // The same sentence for a step that really names nothing is the step's own fault.
  assert.equal(isOutdatedEngineFailure('assert-list does not say which items to look at', { action_type: 'assert-list', value: '{"rules":[]}' }), false);
  // Ordinary failures are left as they are.
  assert.equal(isOutdatedEngineFailure('“$29.99” (1st) comes before “$9.99” (2nd)', each), false);
  assert.equal(isOutdatedEngineFailure(null, each), false);
});

test('the sentence names the computer and what to do, and keeps what the app said', () => {
  const s = outdatedEngineMessage('assert-list does not say which items to look at', { computer: 'my-MacBook-Pro.local' });
  assert.match(s, /^The Replayable app on “my-MacBook-Pro\.local” is older than this step needs/);
  assert.match(s, /Install the current version of the app there/);
  assert.match(s, /\(The app said: assert-list does not say which items to look at\)$/);
  assert.match(outdatedEngineMessage('x'), /on that computer/);
});
