import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isVariableName, webAddress, cleanStart, cleanCommand, sortEvent, isTerminal } from './rules.js';
import { stale } from '../../../scripts/sync-agent-rules.mjs';

test('the copies in the backend and the dashboard are this file, word for word', () => {
  assert.deepEqual(stale(), [], 'run: node scripts/sync-agent-rules.mjs');
});

test('names, addresses and what a run needs', () => {
  assert.ok(isVariableName('LOGIN_PASSWORD') && !isVariableName('login') && !isVariableName('1A') && !isVariableName('A B') && !isVariableName(null));
  assert.equal(webAddress(' https://shop.example/a?b=1 '), 'https://shop.example/a?b=1');
  assert.equal(webAddress('http://192.168.1.20:8080/'), 'http://192.168.1.20:8080/');
  for (const bad of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'data:text/html,x', 'shop.example', '', null]) assert.throws(() => webAddress(bad), /web/);
  const ok = { instruction: ' Buy a hat ', targetUrl: 'https://shop.example/a', projectId: '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10' };
  assert.deepEqual(cleanStart({ ...ok, variables: { LOGIN_PASSWORD: 'x', EMPTY: '' }, orgId: 'someone-else' }), { instruction: 'Buy a hat', targetUrl: 'https://shop.example/a', projectId: ok.projectId, variables: { LOGIN_PASSWORD: 'x' } });
  for (const [patch, re] of [[{ instruction: '  ' }, /what to do/], [{ targetUrl: 'file:///x' }, /http/], [{ projectId: 'x' }, /project/], [{ variables: { 'my pass': 'x' } }, /cannot be used as a name/]]) assert.throws(() => cleanStart({ ...ok, ...patch }), re);
  assert.equal(cleanStart({ ...ok, instruction: 'x'.repeat(9000) }).instruction.length, 4000);
  assert.deepEqual(cleanStart({ ...ok, variables: ['a'] }).variables, {});
  assert.throws(() => cleanStart(null), /what to do/);
});

test('only the five commands get through, cleaned', () => {
  assert.deepEqual(cleanCommand({ cmd: 'stop', extra: 1 }), { cmd: 'stop' });
  assert.deepEqual(cleanCommand({ cmd: 'note', text: '  hi  ' }), { cmd: 'note', text: 'hi' });
  assert.equal(cleanCommand({ cmd: 'note', text: ' ' }), null);
  assert.deepEqual(cleanCommand({ cmd: 'resume', note: '' }), { cmd: 'resume' });
  assert.deepEqual(cleanCommand({ cmd: 'confirm', exclude: ['a'.repeat(32), 'nope', 5] }), { cmd: 'confirm', exclude: ['a'.repeat(32)] });
  for (const bad of [{ cmd: 'shell' }, {}, null, 'stop']) assert.equal(cleanCommand(bad), null);
});

test('what is kept of an event: pictures apart, by turn; history without them; endings and the test id noticed', () => {
  const jpg = 'data:image/jpeg;base64,AAAA';
  assert.deepEqual(sortEvent({ type: 'THINKING', payload: { step: 3, plan: 'p' } }, 2), { turn: 3, picture: null, stored: { type: 'THINKING', payload: { step: 3, plan: 'p' } }, terminal: false, sessionId: null });
  const shot = sortEvent({ type: 'SCREENSHOT', payload: { data_url: jpg, url: 'https://x/' } }, 3);
  assert.deepEqual(shot.picture, { data_url: jpg, step: 3, url: 'https://x/' }); assert.equal(shot.stored, null);
  const pause = sortEvent({ type: 'HITL_MID', payload: { reason: 'captcha', step: 4, screenshot: jpg } }, 3);
  assert.equal(pause.picture.step, 4); assert.deepEqual(pause.stored.payload, { reason: 'captcha', step: 4 });
  assert.equal(sortEvent({ type: 'SCREENSHOT', payload: { data_url: 'https://evil.example/x.png' } }).picture, null, 'only an embedded picture is kept');
  assert.equal(sortEvent({ type: 'ERROR', payload: {} }).terminal, true); assert.ok(isTerminal('COMMITTED') && !isTerminal('HITL_REVIEW'));
  assert.equal(sortEvent({ type: 'SESSION', payload: { session_id: 's1' } }).sessionId, 's1');
  assert.equal(sortEvent({ type: 'drop table', payload: {} }).stored, null); assert.equal(sortEvent(null).stored, null);
});

test('start after a test: the test is kept, and no address is asked', () => {
  const projectId = '11111111-2222-4333-8444-555555555555', pre = 'AAAAAAAA-2222-4333-8444-555555555555';
  const c = cleanStart({ instruction: 'Check the checkout total', projectId, startAfter: pre });
  assert.deepEqual(c, { instruction: 'Check the checkout total', targetUrl: null, projectId, variables: {}, startAfter: pre.toLowerCase() });
  // An address given with it is not used: the test's own first step opens the page.
  assert.equal(cleanStart({ instruction: 'x', projectId, startAfter: pre, targetUrl: 'https://shop.example/' }).targetUrl, null);
  // Something that is not a test is no start: the address is asked as always.
  assert.throws(() => cleanStart({ instruction: 'x', projectId, startAfter: 'cart' }), /http/);
  assert.equal(cleanStart({ instruction: 'x', projectId, startAfter: 'cart', targetUrl: 'https://shop.example/' }).startAfter, undefined);
});
