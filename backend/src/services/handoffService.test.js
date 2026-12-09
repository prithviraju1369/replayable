import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateCode, normalizeCode } from './handoffService.js';

test('generateCode: 8 unambiguous characters shown as two groups', () => {
  for (let i = 0; i < 50; i++) {
    const c = generateCode();
    assert.match(c, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/, c);
  }
  assert.equal(generateCode(() => Buffer.from([0, 1, 2, 3, 4, 5, 6, 7])), 'ABCD-EFGH', 'deterministic for a fixed source');
});

test('normalizeCode: forgiving input, strict output', () => {
  assert.equal(normalizeCode(' k7pq 3m2x '), 'K7PQ-3M2X');
  assert.equal(normalizeCode('K7PQ-3M2X'), 'K7PQ-3M2X');
  assert.equal(normalizeCode('k7pq3m2x'), 'K7PQ-3M2X');
  assert.equal(normalizeCode('K7PQ-3M2'), null, 'too short');
  assert.equal(normalizeCode('K7PQ-3M20'), null, '0 is not in the alphabet');
  assert.equal(normalizeCode(''), null);
});
