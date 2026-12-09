// "Spaces and line breaks must match exactly" on a text rule: the test page says it in the engine's words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elementRuleWords, exactTextRule, EXACT_TEXT_OPS } from './stepWords.js';
// @ts-expect-error the engine's file has no types of its own
import { ruleWords, exactRule, EXACT_TEXT_OPS as ENGINE_OPS } from '../../../runner/src/engine/elementFacts.js';

test('a rule that counts every space reads so, as the engine reads it', () => {
  assert.deepEqual(EXACT_TEXT_OPS, ENGINE_OPS);
  const rules = [
    { kind: 'text', op: 'equals', value: ' A ', exact: true }, { kind: 'text', op: 'notEquals', value: 'A', exact: true },
    { kind: 'text', op: 'contains', value: 'Line 1\nLine 2', exact: true }, { kind: 'text', op: 'notContains', value: 'a\tb', exact: true },
    { kind: 'text', op: 'equals', value: 'x'.repeat(200), exact: true }, { kind: 'text', op: 'equals', value: 'A\r\nB', exact: true },
  ] as const;
  for (const r of rules) {
    assert.equal(exactTextRule(r), true);
    assert.equal(elementRuleWords(r), ruleWords(r), JSON.stringify(r));
  }
  assert.equal(elementRuleWords(rules[0]), 'says “ A ”, spaces and line breaks exactly');
  assert.equal(elementRuleWords(rules[2]), 'contains “Line 1↵Line 2”, spaces and line breaks exactly');
  // Not for a pattern, a number, "is empty", a field's value, or a rule without the word.
  for (const r of [{ kind: 'text', op: 'matches', value: '^A$', exact: true }, { kind: 'text', op: 'numEquals', value: '3', exact: true }, { kind: 'text', op: 'empty', exact: true }, { kind: 'value', op: 'equals', value: 'A', exact: true }, { kind: 'text', op: 'equals', value: 'A' }] as const) {
    assert.equal(exactTextRule(r), exactRule(r), JSON.stringify(r));
    assert.equal(exactTextRule(r), false, JSON.stringify(r));
    assert.doesNotMatch(elementRuleWords(r), /spaces and line breaks/);
  }
  assert.equal(elementRuleWords({ kind: 'text', op: 'equals', value: ' A ' }), 'says “A”', 'a rule without the word reads as it always did');
});
