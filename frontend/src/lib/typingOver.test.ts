// The test page says of a typed fill what a run does with the field's text. A step brought over from
// code that types over the field says so in the code's own words, which the engine obeys: the page
// once read only the step's own mark, said "Empties the field first, then types" of such a step and
// offered a menu line that changed nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { typesOver, typingLine, typingSwitch } from './typingOver.ts';

const fill = (more: Record<string, unknown> = {}) => ({ action_type: 'fill', value: 'Maria', typed: true, typed_over: false, ...more });
// As the import writes a TestCafe typeText, or a Cypress type() after a select-all: the column stays false.
const fromCode = fill({ code: { locator: { css: '#name' }, how: { existing: 'typedOver' } } });

test('a typed fill from code that types over the field reads so, and its menu line offers the other way', () => {
  assert.equal(typesOver(fromCode), true);
  assert.equal(typingLine(fromCode), 'Over what the field holds');
  assert.equal(typingSwitch(fromCode), 'Empty the field before typing');
  // With the date keys of a date field beside it, the same.
  assert.equal(typingLine(fill({ code: { how: { existing: 'typedOver', dateKeys: true } } })), 'Over what the field holds');
});

test('a recorded or edited step reads by its own mark, as before', () => {
  assert.equal(typingLine(fill()), 'Empties the field first, then types');
  assert.equal(typingSwitch(fill()), "Type over the field's text (never empty it)");
  assert.equal(typingLine(fill({ typed_over: true })), 'Over what the field holds');
  assert.equal(typingSwitch(fill({ typed_over: true })), 'Empty the field before typing');
  // A step from code that says nothing of it empties the field first.
  for (const code of [null, undefined, {}, { locator: { css: '#a' } }, { how: {} }, { how: { dateKeys: true } }, { how: { existing: 'kept' } }, { how: 'typedOver' }, 'typedOver']) assert.equal(typesOver(fill({ code })), false, JSON.stringify(code));
});

test('only a fill typed key by key types over anything', () => {
  // Set in one go: the old text is replaced in one go, whatever a mark says (as every engine reads it).
  assert.equal(typesOver(fill({ typed: false, typed_over: true })), false);
  assert.equal(typesOver({ ...fromCode, typed: false }), false);
  assert.equal(typesOver({ ...fromCode, action_type: 'click' }), false);
  assert.equal(typesOver(null), false);
});

test('the test page takes both lines from here, and the switch sends the way the step does not type now', () => {
  const page = fs.readFileSync(new URL('../pages/SessionDetail.tsx', import.meta.url), 'utf8');
  assert.match(page, /<MenuCheck checked=\{typesOver\(a\)\} onChange=\{\(\) => handleToggleTypedOver\(a\.id, typesOver\(a\)\)\}>\{TYPE_OVER_LABEL\}<\/MenuCheck>/);
  assert.match(page, />Typing<\/dt>[\s\S]{0,200}\{typingLine\(a\)\}/);
  assert.doesNotMatch(page, /a\.typed_over \?/, 'no line of the page reads the mark alone');
});
