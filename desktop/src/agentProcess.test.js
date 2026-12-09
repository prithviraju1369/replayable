import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { AgentProcess } from './agentProcess.js';

function harness() {
  const children = [], events = [];
  const spawnFn = (execPath, args, options) => {
    const child = new EventEmitter();
    child.execPath = execPath; child.args = args; child.options = options; child.written = [];
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdin = Object.assign(new EventEmitter(), { write: (s) => { child.written.push(s); }, end: () => { child.ended = true; child.emit('exit', 0); } });
    child.kill = () => child.emit('exit', null);
    children.push(child); return child;
  };
  const agent = new AgentProcess({ spawnFn, onEvent: (e) => events.push(e) });
  const say = (type, payload = {}) => children.at(-1).stdout.emit('data', `@@agent ${JSON.stringify({ type, payload })}\n`);
  return { agent, children, events, say };
}
const config = { apiUrl: 'https://app.example', token: 'SECRET-TOKEN', instruction: 'Buy a hat', targetUrl: 'https://shop.example', projectId: 'p1', variables: { LOGIN_PASSWORD: 'hunter2' } };

test('the run starts as the CLI agent, with the token and values on stdin only', () => {
  const h = harness();
  const r = h.agent.start(config, { execPath: '/app/electron', env: {}, browsersPath: '/browsers' });
  const c = h.children[0];
  assert.equal(r.ok, true); assert.equal(c.execPath, '/app/electron');
  assert.match(c.args[0], /cli[\\/]src[\\/]index\.js$/); assert.deepEqual(c.args.slice(1), ['agent']);
  assert.equal(c.options.env.ELECTRON_RUN_AS_NODE, '1'); assert.equal(c.options.env.PLAYWRIGHT_BROWSERS_PATH, '/browsers');
  assert.ok(!JSON.stringify([c.args, c.options.env]).includes('SECRET-TOKEN'));
  assert.deepEqual(JSON.parse(c.written[0]), config);
  assert.deepEqual(r.run.variableNames, ['LOGIN_PASSWORD']);
  assert.ok(!JSON.stringify(h.agent.snapshot()).includes('hunter2') && !JSON.stringify(h.agent.snapshot()).includes('SECRET-TOKEN'), 'what a page is shown holds neither');
  assert.equal(h.agent.start(config).ok, false, 'one run at a time');
});

test('a page that loads late gets the whole run: events in order, no pictures in the history, one picture per turn', () => {
  const h = harness(); h.agent.start(config);
  h.say('RUN_STARTED', { step_limit: 25 });
  h.say('SCREENSHOT', { data_url: 'data:image/jpeg;base64,AAAA', step: 1, url: 'https://shop.example' });
  h.say('THINKING', { step: 1, plan: 'click' });
  h.say('SCREENSHOT', { data_url: 'data:image/jpeg;base64,BBBB' });                     // the pre-action picture belongs to turn 1
  h.say('HITL_MID', { reason: 'captcha', kind: 'blocked', step: 2, screenshot: 'data:image/jpeg;base64,CCCC' });
  h.children[0].stdout.emit('data', 'noise from a library\n@@agent {broken\n');
  const snap = h.agent.snapshot().run;
  assert.deepEqual(snap.history.map(e => e.type), ['RUN_STARTED', 'THINKING', 'HITL_MID']);
  assert.ok(!JSON.stringify(snap.history).includes('data:image'));
  assert.equal(snap.lastShot.data_url, 'data:image/jpeg;base64,CCCC'); assert.equal(snap.active, true);
  assert.equal(h.agent.shot(1).data_url, 'data:image/jpeg;base64,BBBB');
  assert.deepEqual(h.events.map(e => e.seq), [1, 2, 3, 4, 5]);
  assert.equal(h.agent.shot(9), null);
});

test('an event split across two chunks is still one event', () => {
  const h = harness(); h.agent.start(config);
  const line = `@@agent ${JSON.stringify({ type: 'THINKING', payload: { step: 1 } })}\n`;
  h.children[0].stdout.emit('data', line.slice(0, 20)); h.children[0].stdout.emit('data', line.slice(20));
  assert.deepEqual(h.events.map(e => e.type), ['THINKING']);
});

test('commands reach the child; unknown ones and commands without a run do not', () => {
  const h = harness();
  assert.equal(h.agent.command({ cmd: 'stop' }).ok, false);
  h.agent.start(config);
  const id = 'a'.repeat(32);
  assert.equal(h.agent.command({ cmd: 'confirm', exclude: [id, 'not-an-id'] }).ok, true);
  assert.equal(h.agent.command({ cmd: 'format-disk' }).ok, false);
  assert.deepEqual(JSON.parse(h.children[0].written[1]), { cmd: 'confirm', exclude: [id] }, 'sent cleaned by the shared rule');
});

test('the newer commands reach the child where the run is in a state that takes them, and are refused at once otherwise', () => {
  const h = harness(); h.agent.start(config);
  const say = (type, payload = {}) => h.children[0].stdout.emit('data', `@@agent ${JSON.stringify({ type, payload })}\n`);
  say('RUN_STARTED'); say('THINKING', { step: 1 });
  const r = h.agent.command({ cmd: 'continue' });
  assert.equal(r.ok, false); assert.equal(r.code, 'NOT_NOW'); assert.match(r.error, /ready for review/);
  assert.equal(h.agent.command({ cmd: 'undo' }).ok, true);
  assert.equal(h.agent.command({ cmd: 'input', kind: 'click', x: 0.5, y: 0.5 }).ok, false, 'not in control');
  say('HITL_MID', { kind: 'blocked', reason: 'which city?' });
  assert.equal(h.agent.command({ cmd: 'input', kind: 'click', x: 0.5, y: 0.5, show: true }).ok, true, 'show-me during a pause');
  say('HITL_REVIEW', { summary: {} });
  assert.equal(h.agent.command({ cmd: 'replay', exclude: [] }).ok, true);
  assert.equal(h.agent.command({ cmd: 'continue', note: 'also add a check' }).ok, true);
  assert.equal(h.agent.command({ cmd: 'rewind', to: 'nope' }).ok, false, 'a rewind needs a step id');
  const sent = h.children[0].written.slice(1).map(l => JSON.parse(l).cmd);
  assert.deepEqual(sent, ['undo', 'input', 'replay', 'continue']);
});

test('a child that dies without an ending is an error the page sees; a clean ending is not', () => {
  const h = harness(); h.agent.start(config);
  h.children[0].stderr.emit('data', 'Error: browser not installed\n');
  h.children[0].emit('exit', 1);
  assert.equal(h.events.at(-1).type, 'ERROR'); assert.match(h.events.at(-1).payload.message, /unexpectedly \(code 1\)\. Error: browser not installed/);
  assert.equal(h.agent.active, false); assert.equal(h.agent.snapshot().run.ended, 'ERROR');
  assert.equal(h.agent.clear().ok, true); assert.equal(h.agent.snapshot().run, null);

  h.agent.start(config); h.say('COMMITTED', { session_id: 's' }); h.children[1].emit('exit', 0);
  assert.deepEqual(h.events.slice(-2).map(e => e.type), ['COMMITTED', 'CLOSED']);
});

test('quitting the app closes stdin, which ends the run without saving', async () => {
  const h = harness(); h.agent.start(config);
  await h.agent.kill();
  assert.equal(h.children[0].ended, true); assert.equal(h.agent.active, false);
});

test('an agent that dies with its test still open has the recording closed; one that reached review does not need it', () => {
  const orphans = []; const children = [];
  const spawnFn = () => { const c = new EventEmitter(); c.stdout = new EventEmitter(); c.stderr = new EventEmitter(); c.stdin = Object.assign(new EventEmitter(), { write() {}, end() {} }); c.kill = () => {}; children.push(c); return c; };
  const agent = new AgentProcess({ spawnFn, onOrphan: (id) => orphans.push(id) });
  const say = (type, payload = {}) => children.at(-1).stdout.emit('data', `@@agent ${JSON.stringify({ type, payload })}\n`);
  agent.start(config); say('SESSION', { session_id: 'sess-1' }); say('THINKING', { step: 1 }); children[0].emit('exit', 1);
  assert.deepEqual(orphans, ['sess-1']);
  agent.clear(); agent.start(config); say('SESSION', { session_id: 'sess-2' }); say('HITL_REVIEW', { summary: {} }); children[1].emit('exit', 1);
  assert.deepEqual(orphans, ['sess-1'], 'the run had already closed that recording');
});

test('a pause and the review are worth a notification, nothing else is', async () => {
  const { attentionFor } = await import('./agentProcess.js');
  assert.match(attentionFor({ type: 'HITL_MID', payload: { reason: 'A captcha\n is in the way' } }), /needs you: A captcha is in the way$/);
  assert.match(attentionFor({ type: 'HITL_MID', payload: {} }), /needs you\.$/);
  assert.match(attentionFor({ type: 'HITL_REVIEW', payload: {} }), /Review the steps/);
  for (const type of ['THINKING', 'STEP_DONE', 'RESUMED', 'COMMITTED', 'ERROR']) assert.equal(attentionFor({ type, payload: {} }), null);
});

test('the live view is an address in the run\'s history, never pictures through this process', () => {
  const h = harness(); h.agent.start(config);
  h.say('LIVE', { url: 'http://127.0.0.1:50123/live/' + 'ab'.repeat(24) });
  h.say('RUN_STARTED', { step_limit: 25 });
  h.say('STATUS', { state: 'thinking', step: 1 });
  const snap = h.agent.snapshot().run;
  assert.deepEqual(snap.history.map(e => e.type), ['LIVE', 'RUN_STARTED', 'STATUS'], 'a page that loads late learns where the stream is and what the agent is doing');
  assert.match(snap.history[0].payload.url, /^http:\/\/127\.0\.0\.1:\d+\/live\/[0-9a-f]{48}$/);
  assert.equal(snap.lastShot, null, 'no picture came with any of it');
  assert.deepEqual(h.events.map(e => e.type), ['LIVE', 'RUN_STARTED', 'STATUS']);
});
