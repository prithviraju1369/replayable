import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkStart, cleanCommand, command, deps, sealCommand, openCommand, inputAllowed, INPUT_BURST, INPUT_WINDOW_MS } from './agentCloudService.js';

const ok = { instruction: 'Buy a hat', targetUrl: 'https://shop.example/a', projectId: '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10' };

test('a cloud run needs an instruction, a web address and a project; values are named properly', () => {
  assert.deepEqual(checkStart({ ...ok, variables: { LOGIN_PASSWORD: 'x', EMPTY: '' } }), { instruction: 'Buy a hat', targetUrl: 'https://shop.example/a', projectId: ok.projectId, variables: { LOGIN_PASSWORD: 'x' } });
  for (const [patch, re] of [[{ instruction: '  ' }, /what to do/], [{ targetUrl: 'shop.example' }, /full web address/], [{ targetUrl: 'file:///etc/passwd' }, /http/], [{ targetUrl: 'javascript:alert(1)' }, /http/], [{ projectId: 'x' }, /project/], [{ variables: { 'my pass': 'x' } }, /cannot be used as a name/]]) {
    assert.throws(() => checkStart({ ...ok, ...patch }), e => e.code === 'BAD_INPUT' && re.test(e.message));
  }
  assert.equal(checkStart({ ...ok, instruction: 'x'.repeat(9000) }).instruction.length, 4000);
  assert.deepEqual(checkStart({ ...ok, variables: ['not', 'a', 'map'] }).variables, {});
});

test('the first five commands get through as before, cleaned', () => {
  assert.deepEqual(cleanCommand({ cmd: 'stop', extra: 1 }), { cmd: 'stop' });
  assert.deepEqual(cleanCommand({ cmd: 'note', text: '  hi  ' }), { cmd: 'note', text: 'hi' });
  assert.deepEqual(cleanCommand({ cmd: 'resume', note: '' }), { cmd: 'resume' });
  assert.deepEqual(cleanCommand({ cmd: 'confirm', exclude: ['a'.repeat(32), 'nope', 5] }), { cmd: 'confirm', exclude: ['a'.repeat(32)] });
  assert.throws(() => cleanCommand({ cmd: 'note', text: ' ' }), /empty/);
  for (const bad of [{ cmd: 'shell' }, {}, null]) assert.throws(() => cleanCommand(bad), /Unknown command/);
});

const ID = 'b'.repeat(32);
test('the newer commands are cleaned by the shared rule; anything malformed is refused', () => {
  assert.deepEqual(cleanCommand({ cmd: 'undo', extra: 1 }), { cmd: 'undo' });
  assert.deepEqual(cleanCommand({ cmd: 'reopen', item: 2, reason: '  the total is wrong ' }), { cmd: 'reopen', item: 2, reason: 'the total is wrong' });
  assert.deepEqual(cleanCommand({ cmd: 'rewind', to: ID, note: 'use the other button' }), { cmd: 'rewind', note: 'use the other button', to: ID });
  assert.deepEqual(cleanCommand({ cmd: 'continue' }), { cmd: 'continue' });
  assert.deepEqual(cleanCommand({ cmd: 'replay', exclude: [ID, 'x'] }), { cmd: 'replay', exclude: [ID] });
  assert.deepEqual(cleanCommand({ cmd: 'takeover' }), { cmd: 'takeover' });
  assert.deepEqual(cleanCommand({ cmd: 'handback', note: 'done' }), { cmd: 'handback', note: 'done' });
  assert.deepEqual(cleanCommand({ cmd: 'input', kind: 'click', x: 0.25, y: 1, show: true }), { cmd: 'input', kind: 'click', x: 0.25, y: 1, show: true });
  assert.deepEqual(cleanCommand({ cmd: 'input', kind: 'type', text: ' a b\n' }), { cmd: 'input', kind: 'type', text: ' a b' }, 'spaces kept, control characters not');
  assert.deepEqual(cleanCommand({ cmd: 'input', kind: 'key', key: 'Enter' }), { cmd: 'input', kind: 'key', key: 'Enter' });
  assert.deepEqual(cleanCommand({ cmd: 'input', kind: 'scroll', dy: 99999 }), { cmd: 'input', kind: 'scroll', dy: 5000 });
  for (const bad of [{ cmd: 'reopen' }, { cmd: 'reopen', item: 0 }, { cmd: 'reopen', item: 1.5 }, { cmd: 'rewind' }, { cmd: 'rewind', to: 'abc' },
    { cmd: 'input' }, { cmd: 'input', kind: 'click', x: 2, y: 0 }, { cmd: 'input', kind: 'click', x: '0.5', y: 0.5 }, { cmd: 'input', kind: 'type', text: '' },
    { cmd: 'input', kind: 'type', text: 'x'.repeat(501) }, { cmd: 'input', kind: 'key', key: 'Control+w' }, { cmd: 'input', kind: 'scroll', dy: 0 }, { cmd: 'input', kind: 'navigate', url: 'https://x' }]) {
    assert.throws(() => cleanCommand(bad), /Unknown command/, JSON.stringify(bad));
  }
});

test('typed text is stored sealed and opened only for the runner', () => {
  process.env.SECRET_ENCRYPTION_KEY ||= 'a'.repeat(64);
  const sealed = sealCommand({ cmd: 'input', kind: 'type', text: 'hunter2' });
  assert.ok(!JSON.stringify(sealed).includes('hunter2')); assert.equal(typeof sealed.sealed, 'string');
  assert.deepEqual(openCommand(sealed), { cmd: 'input', kind: 'type', text: 'hunter2' });
  assert.deepEqual(sealCommand({ cmd: 'undo' }), { cmd: 'undo' });
  assert.equal(openCommand({ cmd: 'input', kind: 'type', sealed: 'garbage' }), null, 'what cannot be opened is dropped');
});

test('input is limited to a burst per run', () => {
  const run = 'c'.repeat(8) + '-0000-0000-0000-' + '0'.repeat(12);
  for (let i = 0; i < INPUT_BURST; i++) assert.equal(inputAllowed(run, 1000 + i), true);
  assert.equal(inputAllowed(run, 1000 + INPUT_BURST), false);
  assert.equal(inputAllowed(run, 1000 + INPUT_WINDOW_MS + INPUT_BURST), true, 'the window moves on');
});

test('a command is accepted only where the run is in a state for it, with the refusal said', async () => {
  const runId = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c11', who = { orgId: 'o', userId: 'u' };
  const was = deps.query;
  let last = null, status = 'running';
  const inserted = [];
  deps.query = async (sql, params) => {
    if (/FROM agent_cloud_runs WHERE id = \$1 AND org_id/.test(sql)) return { rows: [{ id: runId, status }] };
    if (/FROM agent_cloud_events/.test(sql)) { assert.ok(params[1].includes('HITL_MID')); return { rows: last ? [last] : [] }; }
    if (/INSERT INTO agent_cloud_commands/.test(sql)) { inserted.push(JSON.parse(params[1])); return { rows: [] }; }
    throw new Error(`unexpected ${sql}`);
  };
  const refused = async (cmd, re) => assert.rejects(command(runId, who, cmd), e => e.code === 'NOT_NOW' && re.test(e.message));
  try {
    await refused({ cmd: 'undo' }, /not started working yet/);                     // no event yet
    last = { type: 'THINKING', payload: {} };
    await refused({ cmd: 'continue' }, /ready for review/);
    await refused({ cmd: 'replay' }, /ready for review/);
    await refused({ cmd: 'input', kind: 'click', x: 0.1, y: 0.1 }, /Take control/);
    await refused({ cmd: 'handback' }, /do not have control/);
    await command(runId, who, { cmd: 'undo' }); await command(runId, who, { cmd: 'takeover' });
    last = { type: 'HITL_MID', payload: { kind: 'takeover' } };
    await refused({ cmd: 'takeover' }, /already have control/);
    process.env.SECRET_ENCRYPTION_KEY ||= 'a'.repeat(64);
    await command(runId, who, { cmd: 'input', kind: 'type', text: 'hunter2' }); await command(runId, who, { cmd: 'handback' });
    last = { type: 'HITL_MID', payload: { kind: 'blocked' } };
    await command(runId, who, { cmd: 'input', kind: 'click', x: 0.5, y: 0.5, show: true });       // show-me during a pause
    last = { type: 'HITL_REVIEW', payload: {} };
    await command(runId, who, { cmd: 'replay' }); await command(runId, who, { cmd: 'continue', note: 'add a check' }); await command(runId, who, { cmd: 'rewind', to: ID });
    await refused({ cmd: 'takeover' }, /Continue it first/);
    await command(runId, who, { cmd: 'confirm' });                                  // the first five as before
    status = 'queued'; last = null;
    await refused({ cmd: 'undo' }, /not started/);
    assert.deepEqual(inserted.map(c => c.cmd), ['undo', 'takeover', 'input', 'handback', 'input', 'replay', 'continue', 'rewind', 'confirm']);
    assert.ok(!JSON.stringify(inserted).includes('hunter2'), 'typed text is never stored in the clear');
  } finally { deps.query = was; }
});
