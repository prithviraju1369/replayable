import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserCheckSentence } from './stepWords.js';
import { isPageValueName } from './pageValueName.ts';

test('a JavaScript value of the page reads as a sentence; “is not” about a list is about each entry', () => {
  const says = (name: string, op: string, value?: string) => browserCheckSentence({ what: 'js', name, op, value });
  assert.equal(says('digitalData.page.name', 'equals', 'home'), '“digitalData.page.name” in the page’s JavaScript is “home”');
  assert.equal(says('digitalData', 'exists'), '“digitalData” in the page’s JavaScript is there');
  assert.equal(says('dataLayer[*].event', 'equals', 'purchase'), 'one of “dataLayer[*].event” in the page’s JavaScript is “purchase”');
  assert.equal(says('dataLayer[*].event', 'notEquals', 'purchase'), 'each of “dataLayer[*].event” in the page’s JavaScript is not “purchase”');
  assert.equal(says('dataLayer[*].event', 'notEmpty'), 'one of “dataLayer[*].event” in the page’s JavaScript is not empty');
});
test('a name is taken, code is not', () => {
  for (const n of ['digitalData', 'window.digitalData.page.name', 'dataLayer[0].event', 'dataLayer[*].event', 'window["my-app"].v', "a['b c']", 'a.0', '$x._y', '{{NAME}}.x']) assert.equal(isPageValueName(n), true, n);
  for (const n of ['a()', 'a=1', 'a b', '.x', '[0]', 'x..y', 'x[y]', 'a;b', '']) assert.equal(isPageValueName(n), false, n);
});
test('a shortcut reads the way it is pressed on either computer; other keys as they are', async () => {
  const { keyWords } = await import('./stepWords.js');
  assert.equal(keyWords('ControlOrMeta+k'), 'Ctrl+K (Cmd+K on a Mac)');
  assert.equal(keyWords('Meta+Shift+k'), 'Ctrl+Shift+K (Cmd+Shift+K on a Mac)');
  assert.equal(keyWords('Control+a'), 'Control+a');
  assert.equal(keyWords('Enter'), 'Enter');
  assert.equal(keyWords('+'), '+');
});
