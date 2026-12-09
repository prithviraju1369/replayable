import test from 'node:test';
import assert from 'node:assert/strict';
import { patternMeaning, patternWords } from './patternWords.ts';

// Review 2026-12-07, N16: the opened price check showed its raw pattern.
test('a recorded pattern is said in words', () => {
  assert.equal(patternWords('$…', '^\\$[\\d,]+\\.\\d{2}$'), 'reads like “$…” (an amount with 2 digits after the point)');
  assert.equal(patternMeaning('^₹[\\d,]+\\.\\d{2}$'), 'an amount with 2 digits after the point');
  assert.equal(patternMeaning('^₹[\\d.,]+$'), 'an amount');
  assert.equal(patternMeaning('^\\d+$'), 'a whole number');
});
test('a pattern of a shape this file does not know is not explained', () => {
  assert.equal(patternMeaning('^[A-Z]{3}-\\w+$'), '');
  assert.equal(patternWords('ABC-…', '^[A-Z]{3}-\\w+$'), 'reads like “ABC-…”');
});
