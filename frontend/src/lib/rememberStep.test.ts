import test from 'node:test';
import assert from 'node:assert/strict';
import { elementSpec, freeName, nameProblem, pageValueProblem, suggestedName } from './rememberStep.ts';
import { rememberSentence } from './stepWords.js';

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
