import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkConfig } from './agent.js';
import { createRunControls, parseCommand } from '@replayable/runner/src/agent/commands.js';
import { cleanStart } from '@replayable/runner/src/agent/rules.js';

test('commands from the app move the run, and nothing else does', () => {
  const sent = []; const c = createRunControls((t, p) => sent.push([t, p]));
  assert.equal(c.apply(parseCommand('{"cmd":"note","text":"  use the second account  "}')), true);
  assert.deepEqual(c.notes, ['use the second account']); assert.deepEqual(sent, [['OPERATOR_NOTE', { text: 'use the second account' }]]);
  assert.equal(c.apply(parseCommand('{"cmd":"note","text":"   "}')), false);
  assert.equal(c.apply(parseCommand('{"cmd":"resume","note":"try again"}')), true);
  assert.equal(c.signals.resume.isSet, true); assert.equal(c.notes.length, 2);
  assert.equal(c.apply({ cmd: 'confirm', exclude: ['a'.repeat(32), 7, 'b'] }), true);
  assert.deepEqual(c.excluded, ['a'.repeat(32)]); assert.equal(c.signals.confirm.isSet, true);
  assert.equal(c.apply({ cmd: 'stop' }), true); assert.equal(c.signals.stop.isSet, true);
  assert.equal(c.signals.reject.isSet, false);
  assert.equal(c.apply({ cmd: 'reject' }), true); assert.equal(c.signals.reject.isSet, true);
  for (const junk of ['not json', '{"cmd":"rm -rf"}', '{}', 'null']) assert.equal(createRunControls().apply(parseCommand(junk)), false);
  const gone = createRunControls(); gone.abandon(); assert.ok(gone.signals.stop.isSet && gone.signals.reject.isSet);
});

test('a run needs a sign-in, a project, an address and an instruction; value names are checked', () => {
  const ok = { apiUrl: 'http://localhost:5001', token: 't', instruction: 'Buy a hat', targetUrl: 'https://shop.example/', projectId: '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10' };
  const check = (c) => checkConfig(c, cleanStart);
  assert.equal(check(ok), null);
  assert.equal(check({ ...ok, variables: { LOGIN_PASSWORD: 'x' } }), null);
  assert.match(check({ ...ok, token: '' }), /signed in/);
  assert.match(check({ ...ok, instruction: '  ' }), /what to do/);
  assert.match(check({ ...ok, targetUrl: 'shop.example' }), /web address/);
  assert.match(check({ ...ok, targetUrl: 'javascript:alert(1)' }), /http/);
  assert.match(check({ ...ok, projectId: 'x' }), /project/);
  assert.match(check({ ...ok, variables: { 'my password': 'x' } }), /cannot be used as a name/);
  assert.match(check(null), /configuration/);
});
