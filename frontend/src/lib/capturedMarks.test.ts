// APP-SIDE.md 10a to 10d and 12 (2026-12-06) on the test page and the run page: how a step with one of
// the new marks reads, what a person chooses to set one, and the failure sentence of "shown" a person
// can see. Steps of today read as before, apart from the upload's ending, which the design changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { plainStep, describeStep, uploadFiles, scrollMade, scrollValue } from './stepLabels.js';
import { stepSentence } from './stepWords.js';
import { humanizeStepError } from './stepErrors.js';
import { clipboardStep, rowToInsertAction } from './stepClipboard.ts';
import { typingLine, typingSwitch } from './typingOver.ts';
import { withState } from './stateRule.ts';
import { FEATURE_GUIDE } from './featureGuide.ts';
import { shareableError } from './shareable.js';

const step = (action_type: string, over: Record<string, unknown> = {}) => ({ action_type, value: null, url: null, ...over });
const files = (...names: string[]) => names.map(name => ({ name, type: 'image/png', size: 10 }));
const upload = (names: string[], more: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => step('upload', { value: JSON.stringify({ files: files(...names), ...more }), ...over });

test('an upload says a stand-in file of that name is used; a drop says where the files were dropped', () => {
  assert.equal(plainStep(upload(['evening.png'], {}, { locator_value_1: '#photo' })), 'Upload evening.png (a stand-in file of that name is used)');
  assert.equal(plainStep(upload(['a.png', 'b.png'])), 'Upload a.png, b.png (stand-in files of those names are used)');
  assert.equal(plainStep(upload(['evening.png'], { dropped: true }, { locator_value_1: "//div[normalize-space(.)='Drop files here']" })), 'Drop evening.png onto “Drop files here” (a stand-in file of that name is used)');
  assert.equal(plainStep(upload(['evening.png', 'b.png', 'c.png'], { dropped: true }, { locator_value_1: "//div[normalize-space(.)='Drop files here']" })), 'Drop evening.png and 2 more onto “Drop files here” (stand-in files of those names are used)');
  assert.equal(plainStep(upload(['evening.png'], { dropped: true }, { locator_value_1: 'div > div:nth-child(2)' })), 'Drop evening.png onto the page (a stand-in file of that name is used)');
  // The run page's line (FunctionalResultsTable, runTrace) and the recorder's own words.
  assert.equal(describeStep(upload(['a.pdf'])), 'Upload a.pdf (a stand-in file of that name is used)');
  assert.equal(stepSentence({ action_type: 'upload', value: JSON.stringify({ files: files('a.pdf') }), locator_value_1: '#cv' }), 'Upload a.pdf (a stand-in file of that name is used)');
  assert.equal(stepSentence({ action_type: 'upload', value: JSON.stringify({ files: files('evening.png', 'b.png', 'c.png'), dropped: true }), locator_value_1: "//div[normalize-space(.)='Drop files here']" }), 'Drop evening.png and 2 more onto “Drop files here” (stand-in files of those names are used)');
  assert.deepEqual(uploadFiles(JSON.stringify({ files: files('a.png', 'b.png'), dropped: true })), { names: ['a.png', 'b.png'], dropped: true });
  assert.deepEqual(uploadFiles(JSON.stringify({ files: files('a.png'), dropped: 'true' })), { names: ['a.png'], dropped: false });
  assert.deepEqual(uploadFiles('{bad'), { names: [], dropped: false });
});

test('a scroll made on the test page says what it does: by a distance when marked, to the top when stored without the mark', () => {
  assert.equal(plainStep(step('scroll', { value: scrollValue('down', '300') })), 'Scroll the page down 300 px');
  assert.equal(plainStep(step('scroll', { value: scrollValue('up', 120) })), 'Scroll the page up 120 px');
  assert.equal(plainStep(step('scroll', { value: JSON.stringify({ direction: 'down', amount: 300 }) })), 'Scroll to the top of the page');
  assert.equal(describeStep(step('scroll', { value: JSON.stringify({ direction: 'down', amount: 300 }) })), 'Scroll to the top of the page', 'the run page says it too');
  assert.equal(stepSentence({ action_type: 'scroll', value: scrollValue('down', 300) }), 'Scroll the page down 300 px');
  assert.equal(stepSentence({ action_type: 'scroll', value: JSON.stringify({ direction: 'up', amount: 300 }) }), 'Scroll to the top of the page');
  // A recorded scroll and a scroll without a value: as before.
  assert.equal(plainStep(step('scroll', { value: JSON.stringify({ x: 0, y: 800 }) })), 'Scroll the page');
  assert.equal(plainStep(step('scroll')), 'Scroll the page');
  assert.equal(scrollMade(JSON.stringify({ x: 0, y: 800 })), null);
  // What "Add step → Scroll" and the step's details save: always with the mark.
  assert.deepEqual(JSON.parse(scrollValue('down', '300')), { direction: 'down', amount: 300, by: true });
  assert.deepEqual(JSON.parse(scrollValue('up', 'lots')), { direction: 'up', amount: 300, by: true });
  assert.deepEqual(JSON.parse(scrollValue('down', '-5')), { direction: 'down', amount: 300, by: true });
  assert.deepEqual(scrollMade(JSON.stringify({ direction: 'down', amount: 300 })), { direction: 'down', amount: 300, by: false });
  const dialog = fs.readFileSync(new URL('../components/AddStepDialog.tsx', import.meta.url), 'utf8');
  assert.match(dialog, /case 'scroll': \{[\s\S]{0,300}value: scrollValue\(scrollDir, scrollAmount\)/);
});

test('"shown" a person can see fails in one sentence, on the test page and in what is shared', () => {
  const rule = humanizeStepError('“Product card” is on the page but cannot be seen: it is transparent');
  assert.equal(rule?.summary, '“Product card” is on the page but cannot be seen: it is transparent');
  // Said as it is, whatever words the thing's name holds.
  assert.equal(humanizeStepError('“Blocked accounts” is on the page but cannot be seen: it is transparent')?.summary, '“Blocked accounts” is on the page but cannot be seen: it is transparent');
  const code = humanizeStepError("Element not found within 4000ms with the code's own locator ([data-testid=\"product-card\"]): it is on the page but cannot be seen: it is transparent");
  assert.equal(code?.summary, '“[data-testid="product-card"]” is on the page but cannot be seen: it is transparent');
  assert.equal(humanizeStepError("Element not found within 4000ms with the code's own locator (of this step): it is on the page but cannot be seen: it is transparent")?.summary, 'What the code names is on the page but cannot be seen: it is transparent');
  assert.equal(humanizeStepError("Element not found within 4000ms with the code's own locator (.card): 3 are on the page and none can be seen: they are transparent")?.summary, '“.card”: 3 are on the page and none can be seen: they are transparent');
  // Slack, bugs, JUnit: one of our own sentences, whichever engine said it.
  for (const error_message of ['“Product card” is on the page but cannot be seen: it is transparent', "Element not found within 4000ms with the code's own locator (.card): 2 are on the page and none can be seen: 1 of them is transparent"]) {
    assert.equal(shareableError({ action_type: 'assert-element-has', error_message }), 'It is on the page but cannot be seen: it is transparent');
  }
  assert.equal(shareableError({ action_type: 'assert-element-has', error_message: 'Element not found within 4000ms with any of 3 selectors' }), 'The element was not found');
});

test('a stand-in file is said as one on the run page', () => {
  assert.equal(humanizeStepError('A placeholder file was uploaded for "evening.png": the recording does not contain the file contents')?.summary, 'A stand-in file of the same name was used in place of the recorded one');
});

test('choosing "is hidden" in a rule means hidden as a person sees it; any other choice means what it always did', () => {
  assert.deepEqual(withState({ kind: 'state', name: 'visible' }, 'hidden'), { kind: 'state', name: 'hidden', seen: true });
  assert.deepEqual(withState({ kind: 'state', name: 'hidden', seen: true }, 'visible'), { kind: 'state', name: 'visible' });
  assert.deepEqual(withState({ kind: 'state', name: 'hidden', seen: true }, 'enabled'), { kind: 'state', name: 'enabled' });
  const editor = fs.readFileSync(new URL('../components/ElementHasEditor.tsx', import.meta.url), 'utf8');
  assert.match(editor, /onChange=\{e => setState\(i, e\.target\.value\)\} aria-label="State"/);
  assert.match(editor, /setRules\(rs => rs\.map\(\(r, k\) => \(k === i \? withState\(r, name\) : r\)\)\)/, 'only the rule chosen is touched');
});

test('the step clipboard carries typing over, only with typed', () => {
  assert.equal(clipboardStep({ action_type: 'fill', value: 'x', typed: true, typed_over: true }).typedOver, true);
  assert.equal(clipboardStep({ actionType: 'fill', value: 'x', typed: true, typedOver: true }).typedOver, true);
  assert.equal(clipboardStep({ action_type: 'fill', value: 'x', typed: false, typed_over: true }).typedOver, undefined);
  assert.equal(clipboardStep({ action_type: 'fill', value: 'x', typed: true }).typedOver, undefined);
  assert.equal(clipboardStep({ action_type: 'fill', value: 'x', typed: true, typed_over: 'true' }).typedOver, undefined);
  assert.equal(rowToInsertAction({ action_type: 'fill', value: 'x', typed: true, typed_over: true }).typedOver, true, '"Paste from a recording" keeps it');
});

test('the test page offers typing over on a typed fill, says how it types, and shows a scroll\'s and an upload\'s fields', () => {
  const page = fs.readFileSync(new URL('../pages/SessionDetail.tsx', import.meta.url), 'utf8');
  // How the step types now is read by lib/typingOver.ts (its own mark, or the code's word for it on a step
  // from code): the page said "Empties the field first" of a step from code that types over the field.
  // A tick box that shows how the step types now (review 2026-12-06, B8).
  assert.match(page, /\{typedFill && \(\s+<MenuCheck checked=\{typesOver\(a\)\} onChange=\{\(\) => handleToggleTypedOver\(a\.id, typesOver\(a\)\)\}>\{TYPE_OVER_LABEL\}<\/MenuCheck>/);
  assert.match(page, /updateAction\(actionId, \{ typed_over: !current \}\)/);
  assert.match(page, />Typing<\/dt>[\s\S]{0,200}\{typingLine\(a\)\}/);
  // A recorded or edited step reads word for word as it did.
  assert.deepEqual([typingSwitch({ action_type: 'fill', typed: true, typed_over: true }), typingSwitch({ action_type: 'fill', typed: true })], ['Empty the field before typing', "Type over the field's text (never empty it)"]);
  assert.deepEqual([typingLine({ action_type: 'fill', typed: true, typed_over: true }), typingLine({ action_type: 'fill', typed: true })], ['Over what the field holds', 'Empties the field first, then types']);
  assert.match(page, /\{upload\.dropped && <span className="block text-xs text-muted">Dropped onto the page<\/span>\}/);
  assert.match(page, /!\(\(upload \|\| madeScroll\) && !showTechnical\)/, 'the raw value only under "Technical details"');
  assert.match(page, /<ScrollEditor key=\{a\.value \|\| ''\} value=\{a\.value\}/);
  const editor = fs.readFileSync(new URL('../components/ScrollEditor.tsx', import.meta.url), 'utf8');
  for (const words of ['Direction', 'How far (pixels)', 'This step scrolls to the top of the page. To scroll by a distance instead, choose the direction and how far, then save.']) assert.ok(editor.includes(words), words);
});

test('the guide says what a scroll made on the test page does, and that a stand-in file is used', () => {
  const items = FEATURE_GUIDE.flatMap(s => s.items);
  assert.equal(items.find(i => i.name === 'Scroll')?.does, 'Scrolls the page up or down by so many pixels from where it is.');
  assert.match(items.find(i => i.name === 'Lists, tick boxes and files')?.more || '', /stand-in file of the same name/);
  assert.match(items.find(i => i.name === 'Typing')?.more || '', /Type over the field's text \(never empty it\)/);
});
