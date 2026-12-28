import test from 'node:test';
import assert from 'node:assert/strict';
import { KEEPS, elementSpec, freeName, keepProblem, keptBy, keptKind, renamedFor, sizesAmong, withUnit, nameProblem, pageValueProblem, suggestedName } from './rememberStep.ts';
import { NUMBER_PART, compareSentence, elementRuleWords, rememberSentence } from './stepWords.js';
import { compareSpecOf } from './valueTerms.ts';

test('a name is offered from what is kept, and is never one already used', () => {
  assert.equal(suggestedName({ js: 'window.innerHeight' }, []), 'WINDOW_HEIGHT');
  assert.equal(suggestedName({ js: 'window.innerHeight' }, ['WINDOW_HEIGHT']), 'WINDOW_HEIGHT_2');
  assert.equal(suggestedName({ js: 'digitalData.page.pageName' }, []), 'PAGE_NAME');
  assert.equal(suggestedName({ keep: 'height', words: 'Total: $32' }, []), 'TOTAL_32_HEIGHT');
  assert.equal(suggestedName({ keep: 'text' }, []), 'TEXT');
  assert.notEqual(freeName('today', []), 'TODAY');
});
test('what cannot be remembered is said before saving', () => {
  assert.equal(pageValueProblem('window.innerHeight'), null);
  assert.match(pageValueProblem('')!, /Write the name/);
  for (const bad of ['alert(1)', 'a = 1', '{{NAME}}']) assert.match(pageValueProblem(bad)!, /only the name/);
  assert.match(pageValueProblem('dataLayer[*].event')!, /which entry/);
  assert.match(nameProblem('TOTAL', ['TOTAL'])!, /Another step/);
  assert.equal(nameProblem('TOTAL', []), null);
});
test('the step says what it keeps and from where', () => {
  assert.equal(rememberSentence({ name: 'WINDOW_HEIGHT', from: 'js', js: 'window.innerHeight' }), 'WINDOW_HEIGHT from “window.innerHeight”');
  assert.equal(rememberSentence(elementSpec('CARD_HEIGHT', 'height', '', '“Mug”')), 'CARD_HEIGHT from the height of “Mug”');
  assert.deepEqual(elementSpec('ID', 'attribute', ' data-id ', 'x'), { name: 'ID', from: 'attribute', attribute: 'data-id', target: 'x' });
});
test('every value offered is known again when its step is opened, and is said in words of its own', () => {
  const said = new Set<string>();
  for (const k of KEEPS) {
    const spec = elementSpec('V', k.value, k.value === 'style' ? 'border-radius' : 'data-id', '“Price”');
    assert.equal(keptBy(spec), k.value);
    said.add(rememberSentence(spec));
  }
  assert.equal(said.size, KEEPS.length);
  assert.equal(rememberSentence(elementSpec('LOWEST', 'lowest', '', '“Price”')), 'LOWEST: the lowest number of “Price” and the others like it');
  assert.equal(rememberSentence(elementSpec('GAP', 'gap', '', '“A”', { other: { target: '“B”', locatorType: 'css', locatorValues: ['#b'] } })), 'GAP: the gap down between “A” and “B”');
  assert.equal(keptBy({ from: 'property', property: 'naturalWidth' }), 'other');
  assert.equal(keptBy({ from: 'raw' }), 'value');
});
test('what a choice still needs is said', () => {
  const other = { target: 'x', locatorType: 'css', locatorValues: ['#x'] };
  assert.match(keepProblem('style', { called: ' ' })!, /style’s name/);
  assert.match(keepProblem('gap', { called: '' })!, /other element/);
  assert.equal(keepProblem('gap', { called: '', other }), null);
  assert.match(keepProblem('gap', { called: '', other }, [{ selectors: ['#frame'] }])!, /different frames/);
});
test('only the number of a text', () => {
  const first = (t: string) => t.match(new RegExp(NUMBER_PART))?.[0];
  assert.deepEqual(['Total: $1,049.50.', '3 rooms left', 'Room-12', 'now -5°', 'none'].map(first), ['1,049.50', '3', '12', '-5', undefined]);
});
test('a value is offered only where its kind fits', () => {
  const kept = (name: string, keep: string) => ({ action_type: 'remember', value: JSON.stringify(elementSpec(name, keep, '', 'x')) });
  const steps = [kept('H', 'height'), kept('PRICE', 'lowest'), kept('SHOWN', 'shown'), kept('T', 'text'), kept('GAP', 'gap'), kept('LINK', 'link')];
  assert.deepEqual(steps.map(keptKind), ['pixels', 'number', 'yesno', 'unknown', 'pixels', 'text']);
  assert.deepEqual(sizesAmong(steps, ['H', 'PRICE', 'SHOWN', 'T', 'GAP', 'LINK', 'FROM_API']), ['H', 'T', 'GAP', 'FROM_API']);
  assert.equal(keptKind({ action_type: 'remember', value: JSON.stringify({ from: 'js', js: 'window.innerHeight' }) }), 'pixels');
});
test('a name that says what was kept follows a change of it', () => {
  assert.equal(renamedFor('HEIGHT', 'height', 'gap', []), 'GAP');
  assert.equal(renamedFor('CARD_HEIGHT_2', 'height', 'width', ['CARD_WIDTH']), 'CARD_WIDTH_2');
  assert.equal(renamedFor('POPUP', 'height', 'gap', []), null);
});
test('a run says the unit, and that two things overlap', () => {
  assert.deepEqual(withUnit(elementSpec('G', 'gap', '', 'x'), '-132.27'), { unit: ' pixels', more: 'The two overlap by 132.27 pixels.' });
  assert.equal(withUnit(elementSpec('S', 'time', '', 'x'), '1.2').unit, ' seconds');
  for (const [keep, v] of [['lowest', '89'], ['shown', 'yes'], ['text', '12']]) assert.equal(withUnit(elementSpec('X', keep, '', 'x'), v).unit, '');
});
test('a comparison reads by the names as they are written', () => {
  assert.equal(compareSentence(compareSpecOf('SHOWN', 'equals', [{ kind: 'text', value: 'yes', sign: '+' }], 'text')), 'SHOWN is “yes”');
  assert.equal(compareSentence(compareSpecOf('SECONDS', 'lt', [{ kind: 'number', value: '2', sign: '+' }])), 'SECONDS is less than 2');
  assert.equal(compareSentence(compareSpecOf('TITLE', 'equals', [{ kind: 'name', name: 'NAME', sign: '+' }], 'text')), 'TITLE says the same as NAME');
  assert.equal(elementRuleWords({ kind: 'text', op: 'numEquals', value: '{{LOWEST}}' }), 'is the same number as LOWEST');
  assert.equal(rememberSentence(elementSpec('N', 'text', '', '“Total”', { pattern: NUMBER_PART })), 'N: the first number in “Total”');
});

test('a name the environment has too: said, or refused where the given value would be used after all', async () => {
  const { nameAlsoGiven } = await import('./rememberStep.ts');
  const step = (sequence: number, action_type: string, value: string | null = null) => ({ sequence, action_type, value });
  assert.deepEqual(nameAlsoGiven('ORDER', ['HOST'], [], 2), {});
  assert.match(nameAlsoGiven('ORDER', ['ORDER'], [step(1, 'fill', '{{HOST}}'), step(3, 'fill', '{{ORDER}}')], 2).note || '', /use the remembered value/);
  assert.match(nameAlsoGiven('ORDER', ['ORDER'], [step(1, 'fill', 'x {{ ORDER }}')], 2).problem || '', /Choose another name/);
  assert.match(nameAlsoGiven('ORDER', ['ORDER'], [step(1, 'block-start')], 2).problem || '', /Choose another name/);
  assert.deepEqual(nameAlsoGiven('ORDER', ['ORDER'], [step(1, 'block-start'), step(2, 'block-end')], 3).problem, undefined);
  assert.match(nameAlsoGiven('ORDER', ['ORDER'], [], 2, true).problem || '', /Choose another name/);
});
