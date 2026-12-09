import { test } from 'node:test';
import assert from 'node:assert/strict';
import { substituteString, substituteVariables } from './variables.js';

test('substituteString: replaces known placeholders, tolerates spaces, leaves unknown ones intact', () => {
  const vars = { PASSWORD: 'hunter2', BASE_URL: 'https://staging.example.com' };
  assert.equal(substituteString('{{PASSWORD}}', vars), 'hunter2');
  assert.equal(substituteString('{{ BASE_URL }}/login', vars), 'https://staging.example.com/login');
  assert.equal(substituteString('{{MISSING}}', vars), '{{MISSING}}');
  assert.equal(substituteString('plain', vars), 'plain');
  assert.equal(substituteString(null, vars), null);
});

test('substituteVariables: applies to value and url of every action without mutating input', () => {
  const actions = [
    { action_type: 'navigate', url: '{{BASE_URL}}/login', value: null },
    { action_type: 'fill', url: 'https://x/login', value: '{{PASSWORD}}', locator_value_1: '#pw' },
  ];
  const out = substituteVariables(actions, { BASE_URL: 'https://s', PASSWORD: 'pw' });
  assert.equal(out[0].url, 'https://s/login');
  assert.equal(out[1].value, 'pw');
  assert.equal(out[1].locator_value_1, '#pw');
  assert.equal(actions[1].value, '{{PASSWORD}}'); // original untouched
});

test('substituteVariables: no variables → same array back (fast path)', () => {
  const actions = [{ action_type: 'wait', value: '{{X}}' }];
  assert.equal(substituteVariables(actions, {}), actions);
  assert.equal(substituteVariables(actions), actions);
});

test('substituteVariables: placeholders inside a network spec are resolved without breaking the JSON', () => {
  const spec = { urlPattern: '*/api/users/{{USER}}*', checks: [{ field: 'requestBody', path: '$.name', op: 'equals', value: '{{NAME}}' }] };
  const [out] = substituteVariables([{ action_type: 'assert-network-request', url: null, value: JSON.stringify(spec) }], { USER: 'ada', NAME: 'Ada "the" Count\\ess' });
  const parsed = JSON.parse(out.value);
  assert.equal(parsed.urlPattern, '*/api/users/ada*');
  assert.equal(parsed.checks[0].value, 'Ada "the" Count\\ess');
  // Other action types still get plain text substitution.
  const [fill] = substituteVariables([{ action_type: 'fill', value: '{"q":"{{NAME}}"}' }], { NAME: 'x"y' });
  assert.equal(fill.value, '{"q":"x"y"}');
});

import { unresolvedVariable, unresolvedVariableMessage } from './variables.js';

test('unresolvedVariable: names the first placeholder the run does not define, in value or url', () => {
  const vars = { BASE_URL: 'https://s' };
  assert.equal(unresolvedVariable({ action_type: 'fill', value: '{{PASSWORD}}' }, vars), 'PASSWORD');
  assert.equal(unresolvedVariable({ action_type: 'navigate', url: '{{BASE_URL}}/u/{{ USER_ID }}' }, vars), 'USER_ID');
  assert.equal(unresolvedVariable({ action_type: 'navigate', url: '{{BASE_URL}}/login', value: null }, vars), null);
  assert.equal(unresolvedVariable({ action_type: 'fill', value: 'plain' }), null);
  // a variable that is defined but empty is defined
  assert.equal(unresolvedVariable({ action_type: 'fill', value: '{{EMPTY}}' }, { EMPTY: '' }), null);
  assert.equal(unresolvedVariableMessage('PASSWORD'), 'Variable {{PASSWORD}} is not defined for this run');
});

test('unresolvedVariable: braces that are not a placeholder are not variables', () => {
  for (const value of ['{"a":{"b":1}}', '{{user.name}}', '{{#each items}}', '{{ }}', 'a {{1abc}} b', '\\{\\{x\\}\\}', JSON.stringify({ deltaX: 1, nested: { deep: {} } })]) {
    assert.equal(unresolvedVariable({ action_type: 'fill', value }), null, value);
  }
  // network specs: per JSON field, like substitution; a JSON body rule is not a placeholder
  const spec = (o) => ({ action_type: 'assert-network-request', value: JSON.stringify(o) });
  assert.equal(unresolvedVariable(spec({ urlPattern: '/api/*', checks: [{ field: 'requestBody', op: 'equals', value: '{"filter":{"a":{}}}' }] })), null);
  assert.equal(unresolvedVariable(spec({ urlPattern: '/api/{{TENANT}}/*', checks: [] }), { OTHER: 1 }), 'TENANT');
  assert.equal(unresolvedVariable(spec({ urlPattern: '/api/{{TENANT}}/*' }), { TENANT: 'acme' }), null);
  // a dialog step's value is text the page produced
  assert.equal(unresolvedVariable({ action_type: 'dialog', value: JSON.stringify({ type: 'alert', message: 'Hello {{name}}' }) }), null);
});

test('an "either … or" is filled in step by step, and a name nobody defines is found in it', () => {
  const step = { action_type: 'assert-any', value: JSON.stringify({ checks: [{ action_type: 'assert-page', value: JSON.stringify({ what: 'title', op: 'equals', value: '{{T}}' }) }, { action_type: 'assert-text-visible', value: 'x' }] }) };
  assert.equal(unresolvedVariable(step, {}), 'T');
  assert.equal(unresolvedVariable(step, { T: '1' }), null);
  assert.equal(JSON.parse(JSON.parse(substituteVariables([step], { T: 'a "q"' })[0].value).checks[0].value).value, 'a "q"');
  const how = { action_type: 'select', value: 'a, b', code: { how: { options: ['{{T}}'] } } };
  assert.equal(substituteVariables([how], { T: 'q' })[0].code.how.options[0], 'q');
});
