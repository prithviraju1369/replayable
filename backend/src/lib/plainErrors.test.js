import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainError, bodyError } from './plainErrors.js';
import { withoutNul, noteNul } from './withoutNul.js';

test('what the database says about a value becomes a refusal a reader understands', () => {
  assert.deepEqual([plainError('invalid input syntax for type uuid: "abc"').status, plainError('invalid input syntax for type uuid: "abc"').code], [400, 'BAD_ID']);
  assert.match(plainError('value too long for type character varying(255)').error, /up to 255 characters/);
  assert.equal(plainError('malformed array literal: "x"').status, 400);
  assert.equal(plainError('integer out of range').status, 400);
});
test('our own mistakes keep their status and lose their wording; every other sentence is left alone', () => {
  assert.deepEqual(plainError("Cannot read properties of undefined (reading 'x')"), { status: 500, error: 'Internal server error' });
  assert.equal(plainError('Jira did not answer in time.'), null);
  assert.equal(plainError(''), null);
});
test('a body that cannot be read keeps its own status', () => {
  assert.equal(bodyError({ type: 'entity.parse.failed', status: 400 }).status, 400);
  assert.equal(bodyError({ type: 'entity.too.large', status: 413 }).status, 413);
  assert.equal(bodyError(new Error('x')), null);
});
test('a NUL character is taken out wherever it stands, and nothing else is touched', () => {
  const body = JSON.parse('{"a":"x\\u0000y","b":[1,null,"\\u0000"],"c":{"k\\u0000":true},"d":"plain"}');
  assert.deepEqual(withoutNul(body), { a: 'xy', b: [1, null, ''], c: { k: true }, d: 'plain' });
  const req = {}; noteNul(req, null, Buffer.from('{"a":"\\u0000"}')); assert.equal(req.mayHoldNul, true);
  noteNul(req, null, Buffer.from('{"a":"x"}')); assert.equal(req.mayHoldNul, false);
});
