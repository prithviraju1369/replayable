import test from 'node:test';
import assert from 'node:assert/strict';
import { slowPattern } from './patternSafety.ts';
import { patternFromMarks } from './stepWords.js';

test('a stored pattern is run on the test page only when it cannot go slow', () => {
  // The kind that freezes a page: a repeated group, a repeat of a repeat, a back-reference, a very long one.
  for (const p of ['(a+)+$', '(a|aa)*b', '(\\d+\\.)+\\d+', 'a**', 'x+{2}', '(a)\\1', 'a'.repeat(201)]) assert.equal(slowPattern(p), true, p);
  // Ordinary ones, and every pattern made by marking a recorded value.
  for (const p of ['^\\$[\\d.,]+$', '^\\$[\\d,]+\\.\\d{2}$', '^Order\\s+#\\d+\\s+placed$', '^INV-\\d{3}$', 'shirt|mug', '^[A-Z]{2}-\\d+$']) assert.equal(slowPattern(p), false, p);
  const marked = patternFromMarks('Order #12345 placed by Ana', [{ start: 7, end: 12, kind: 'number' }, { start: 23, end: 26, kind: 'letters' }]);
  assert.equal(slowPattern(marked), false, marked);
  // A price marked as a number keeps its two decimals; the pattern is still one this page may run.
  const price = patternFromMarks('$29.99', [{ start: 1, end: 6, kind: 'number' }]);
  assert.equal(price, '^\\$[\\d,]+\\.\\d{2}$');
  assert.equal(slowPattern(price), false);
  assert.ok(new RegExp(price).test('$1,299.00') && !new RegExp(price).test('$7') && !new RegExp(price).test('$7.5'));
});

test('marks that touch are one changing part', () => {
  assert.equal(patternFromMarks('ab12cd', [{ start: 2, end: 3, kind: 'any' }, { start: 3, end: 4, kind: 'any' }]), '^ab.+?cd$');
  assert.equal(patternFromMarks('ab12cd', [{ start: 2, end: 3, kind: 'number' }, { start: 3, end: 4, kind: 'number' }]), '^ab\\d+cd$');
  // Different kinds side by side stay two parts: a number, then letters.
  assert.equal(patternFromMarks('12ab', [{ start: 0, end: 2, kind: 'number' }, { start: 2, end: 4, kind: 'letters' }]), '^\\d+[^\\W\\d_]+$');
});
