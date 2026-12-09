import test from 'node:test';
import assert from 'node:assert/strict';
import { copyName, sharedNames } from './testNames.ts';

test('copyName: adds (copy), and counts on when that name is taken', () => {
  assert.equal(copyName('Sign in', ['Sign in']), 'Sign in (copy)');
  assert.equal(copyName('Sign in', ['Sign in', 'sign in (COPY)']), 'Sign in (copy 2)');
  assert.equal(copyName('Sign in (copy)', ['Sign in', 'Sign in (copy)', 'Sign in (copy 2)']), 'Sign in (copy 3)');
  assert.equal(copyName('', []), 'Test (copy)');
});

test('sharedNames: the tests that share a name, whatever the capitals and spaces', () => {
  const ids = sharedNames([{ id: 'a', title: 'Checkout' }, { id: 'b', title: ' checkout ' }, { id: 'c', title: 'Search' }, { id: 'd', title: '' }, { id: 'e', title: '' }]);
  assert.deepEqual([...ids].sort(), ['a', 'b']);
});
