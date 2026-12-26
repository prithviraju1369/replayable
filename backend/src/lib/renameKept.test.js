import test from 'node:test';
import assert from 'node:assert/strict';
import { renameUses } from './renameKept.js';
const kept = (name) => JSON.stringify({ name, from: 'size', size: 'height' });
const compare = { id: 'c', action_type: 'assert-compare', value: JSON.stringify({ left: { kind: 'value', label: 'HEIGHT', value: '{{HEIGHT}}' }, op: 'gt', right: [{ kind: 'value', label: '100', value: '100', sign: '+' }], as: 'number' }) };

test('the later steps that use a renamed value follow it, in their settings, address and headers, and in words', () => {
  const later = [compare, { id: 't', action_type: 'assert-text-visible', value: 'It is {{ HEIGHT }} high, {{HEIGHTS}}' }, { id: 'u', action_type: 'navigate', url: 'https://a.test/{{HEIGHT}}', extra_headers: { X: '{{HEIGHT}}' } }, { id: 'n', action_type: 'fill', value: 'HEIGHT' }];
  const out = renameUses(kept('HEIGHT'), kept('POPH'), later, [kept('LOWEST')]);
  assert.deepEqual(out.map(o => o.id), ['c', 't', 'u']);
  assert.deepEqual(JSON.parse(out[0].value).left, { kind: 'value', label: 'POPH', value: '{{POPH}}' });
  assert.equal(out[1].value, 'It is {{POPH}} high, {{HEIGHTS}}');
  assert.deepEqual([out[2].url, out[2].extra_headers], ['https://a.test/{{POPH}}', { X: '{{POPH}}' }]);
});
test('nothing changes when the name stays, is no name, or another step remembers it too', () => {
  assert.deepEqual(renameUses(kept('HEIGHT'), kept('HEIGHT'), [compare]), []);
  assert.deepEqual(renameUses(kept('HEIGHT'), kept('$1'), [compare]), []);
  assert.deepEqual(renameUses('not json', kept('POPH'), [compare]), []);
  assert.deepEqual(renameUses(kept('HEIGHT'), kept('POPH'), [compare], [kept('HEIGHT')]), []);
});
