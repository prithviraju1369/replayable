import test from 'node:test';
import assert from 'node:assert/strict';
import { bodyText, bodyToSave, ruleForField, opsFor, bodyProblem, saysForm, sentAsForm, mustBeFields, formTextHint } from './apiCallEdit.ts';

test('a body kept as an object stays one through the editor; a text stays the text written', () => {
  const fields = { email: '{{UNIQUE_EMAIL}}', qty: 2 };
  assert.equal(bodyText(fields), '{\n  "email": "{{UNIQUE_EMAIL}}",\n  "qty": 2\n}');
  assert.deepEqual(bodyToSave(fields, bodyText(fields), true), fields, 'opened and saved untouched: the same fields');
  assert.deepEqual(bodyToSave(fields, '{"email":"{{UNIQUE_EMAIL}}","qty":3}', true), { email: '{{UNIQUE_EMAIL}}', qty: 3 });
  assert.equal(bodyToSave(fields, 'email=a', true), 'email=a', 'no longer an object: the text');
  assert.equal(bodyToSave(fields, '["a"]', true), '["a"]');
  assert.equal(bodyToSave('{"a":1}', '{"a":1}', true), '{"a":1}', 'a body written as a text is saved as a text, as always');
  assert.equal(bodyToSave(null, '{"a":1}', true), '{"a":1}');
  assert.equal(bodyText('a=1'), 'a=1'); assert.equal(bodyText(null), '');
  assert.equal(bodyToSave(fields, '  ', true), null); assert.equal(bodyToSave(fields, bodyText(fields), false), null);
});

test('a field of the answer becomes the rule it holds now; a field that holds nothing is checked to hold nothing', () => {
  assert.deepEqual(ruleForField({ path: '$.bio', value: 'null', kind: 'null' }), { field: 'responseBody', path: '$.bio', op: 'typeIs', value: 'null' });
  assert.deepEqual(ruleForField({ path: '$.token', value: '', kind: 'blanked' }), { field: 'responseBody', path: '$.token', op: 'exists' });
  assert.deepEqual(ruleForField({ path: '$.items', value: '', kind: 'list', count: 3 }), { field: 'responseBody', path: '$.items', op: 'lengthEquals', value: '3' });
  assert.deepEqual(ruleForField({ path: '$.name', value: 'Ana', kind: 'text' }), { field: 'responseBody', path: '$.name', op: 'equals', value: 'Ana' });
});

test('a rule from code keeps its own way of comparing in the list', () => {
  const ops = ['equals', 'exists'];
  assert.deepEqual(opsFor(ops, 'isThere'), ['equals', 'exists', 'isThere']);
  assert.deepEqual(opsFor(ops, 'exists'), ops); assert.deepEqual(opsFor(ops, undefined), ops);
});

test('form fields written as a form text are said to be wrong before saving, not on every run', () => {
  const words = 'Form fields are written as { "name": "value" }, each a text or a number.';
  for (const t of ['a=1&b=2', '["a"]', '{"a":[1]}', '{"a":{"b":1}}', '{"a":null}', '{oops']) assert.equal(bodyProblem(t, true, true), words, t);
  for (const t of ['{"email":"{{UNIQUE_EMAIL}}","qty":2}', '{"qty":{{QTY}}}', '{"ok":true}', '{}', '  ']) assert.equal(bodyProblem(t, true, true), null, t);
  // Not form fields: as before, only a text that starts as JSON must be JSON.
  assert.equal(bodyProblem('a=1&b=2', true), null);
  assert.equal(bodyProblem('{"a":[1]}', true), null);
  assert.match(String(bodyProblem('{oops', true)), /^This reads as JSON but is not valid: /);
  assert.equal(bodyProblem('a=1', false, true), null, 'a GET sends no body');
});

test('the step\'s own header decides that its body goes out as form fields, as soon as the header and the body say so', () => {
  const form: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded']];
  const fields = '{ "email": "{{EMAIL}}", "qty": 2 }';
  assert.equal(saysForm(form), true);
  assert.equal(saysForm([[' content-type ', 'Application/X-WWW-Form-Urlencoded; charset=UTF-8']]), true);
  assert.equal(saysForm({ 'Content-Type': 'application/json' }), false);
  assert.equal(saysForm([['Accept', 'application/x-www-form-urlencoded']]), false, 'only the Content-Type says it');
  const now = (o: Partial<Parameters<typeof sentAsForm>[0]>) => sentAsForm({ stored: undefined, headers: form, text: fields, hasBody: true, changed: true, ...o });
  assert.equal(now({}), true, 'while the person types');
  assert.equal(now({ text: '{"qty":{{QTY}}}' }), true, 'a number filled in by the run');
  for (const text of ['email={{EMAIL}}&password=x', '{"a":[1]}', '{oops', '', '["a"]']) assert.equal(now({ text }), false, text);
  assert.equal(now({ headers: [['Content-Type', 'application/json']] }), false);
  assert.equal(now({ headers: [] }), false);
  assert.equal(now({ hasBody: false }), false, 'a GET sends no body');
  // Saved for another reason (a rule, the address): the step keeps what it has.
  assert.equal(now({ changed: false }), false, 'a step of today with the form header is not made a form by saving a rule');
  assert.equal(now({ changed: false, stored: 'form', headers: [] }), true, 'nor a form undone');
  // A step from code that goes out as a form: the header taken away, it goes out as JSON.
  assert.equal(now({ stored: 'form', headers: [] }), false);
  // Saved as an object, so that the run fills its values in one by one.
  assert.deepEqual(bodyToSave('{"a":"b"}', fields, true, true), { email: '{{EMAIL}}', qty: 2 });
  assert.equal(bodyToSave(null, '{"qty":{{QTY}}}', true, true), '{"qty":{{QTY}}}', 'read as fields once the run has filled it in');
  assert.equal(bodyToSave('{"a":"b"}', '{"a":"b"}', true), '{"a":"b"}', 'not a form: the text, as always');
});

test('under the form header, a body written as JSON must be form fields; a body written as text stays a text', () => {
  const form: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded']];
  const must = (o: Partial<Parameters<typeof mustBeFields>[0]>) => mustBeFields({ stored: undefined, headers: form, text: '{"a":[1]}', hasBody: true, changed: true, ...o });
  assert.equal(must({}), true);
  assert.equal(bodyProblem('{"a":[1]}', true, must({})), 'Form fields are written as { "name": "value" }, each a text or a number.');
  assert.equal(must({ text: 'a=1&b=2' }), false);
  assert.equal(bodyProblem('a=1&b=2', true, must({ text: 'a=1&b=2' })), null, 'goes out as it always did');
  assert.equal(must({ headers: [] }), false);
  assert.equal(must({ changed: false }), false, 'untouched: as today');
  assert.equal(must({ changed: false, stored: 'form', text: 'a=1' }), true, 'a step from code: as today');
});

test('a form written as text that holds a value of the run says how to write it safely', () => {
  const form: [string, string][] = [['Content-Type', 'application/x-www-form-urlencoded']];
  assert.equal(formTextHint(form, 'email={{EMAIL}}&password=x', true),
    'A value filled in from {{EMAIL}} may hold + or &, which breaks this text. Write the fields as { "email": "{{EMAIL}}" } and each one is sent safely.');
  assert.equal(formTextHint(form, 'user=ann&pass={{ PASSWORD }}', true),
    'A value filled in from {{ PASSWORD }} may hold + or &, which breaks this text. Write the fields as { "pass": "{{ PASSWORD }}" } and each one is sent safely.');
  for (const text of ['email=a@b.test&password=x', '{"email":"{{EMAIL}}"}', '', 'just {{EMAIL}}']) assert.equal(formTextHint(form, text, true), null, text);
  assert.equal(formTextHint([], 'email={{EMAIL}}', true), null, 'without the form header');
  assert.equal(formTextHint(form, 'email={{EMAIL}}', false), null, 'a GET sends no body');
});
