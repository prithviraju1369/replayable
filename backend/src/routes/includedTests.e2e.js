// A test that runs another test's steps (lib/includedTests.js), end to end against the
// real database and the app in this process: the job a worker gets is one flat list, the
// used test's recorded secret is in it, a brought step's result says where it came from,
// and a step that cannot be put in place refuses the run in words.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = [];

after(async () => {
  await new Promise(r => server.close(r));
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
async function workspace(name) {
  const email = `e2e-incl-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name: 'Owner' } });
  assert.equal(reg.status, 201, reg.text);
  const token = reg.data.token;
  const projectId = (await api('/projects', { method: 'POST', token, body: { name } })).data.project.id;
  const made = (await api('/orgs/current/api-keys', { method: 'POST', token, body: { name: 'PC', kind: 'worker' } })).data;
  const key = made.token || made.key || made.apiKey?.token;
  const pc = (await api('/workers/register', { method: 'POST', token: key, body: { name: `PC-${name}-${stamp}`, kind: 'desktop', hostname: 'pc', version: '1.1.28', capabilities: { engines: ['chromium'] } } })).data.worker;
  return { token, projectId, key, pcId: pc.id };
}
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: 'https://shop.example.com/', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const use = (sequence, sessionId, title) => step(sequence, 'run-test', { url: null, value: JSON.stringify({ sessionId, title }) });
async function newTest(ws, title, steps) {
  const s = await api('/sessions', { method: 'POST', token: ws.token, body: { projectId: ws.projectId, title, metadata: { url: 'https://shop.example.com/' } } });
  const id = s.data.session.id;
  const put = await api(`/sessions/${id}/actions`, { method: 'PUT', token: ws.token, body: { actions: steps } });
  assert.equal(put.status, 200, put.text);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: ws.token, body: {} });
  return id;
}
const A = await workspace('alpha');
const signIn = await newTest(A, 'Sign in', [
  step(1, 'navigate', { url: 'https://shop.example.com/login' }),
  step(2, 'fill', { locatorType: 'css', locatorValues: ['#password'], inputType: 'password', value: '{{PASSWORD}}', secretValue: 'hunter2-recorded' }),
  step(3, 'click', { locatorType: 'css', locatorValues: ['#submit'] }),
]);
const order = await newTest(A, 'Order a shirt', [
  step(1, 'navigate'),
  use(2, signIn, 'Sign in'),
  step(3, 'click', { locatorType: 'css', locatorValues: ['#buy'] }),
]);

test('the job a worker gets is one flat list: the used test\'s steps in the step\'s place, numbered 1..N, with its recorded secret', async () => {
  const started = await api(`/sessions/${order}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.equal(started.status, 201, started.text);
  const runId = started.data.run.id;
  const leased = await api(`/workers/${A.pcId}/lease`, { method: 'POST', token: A.key, body: {} });
  assert.equal(leased.status, 200, leased.text);
  const job = leased.data.job;
  assert.equal(job.run_id, runId);
  assert.deepEqual(job.payload.actions.map(a => `${a.sequence}:${a.action_type}${a.from_test ? `<${a.from_test.title}@${a.from_test.at}` : ''}`),
    ['1:navigate', '2:navigate<Sign in@2', '3:fill<Sign in@2', '4:click<Sign in@2', '5:click']);
  assert.equal(job.payload.actions.some(a => a.action_type === 'run-test'), false, 'no engine ever sees the step itself');
  assert.equal(job.payload.variables.PASSWORD, 'hunter2-recorded', 'what the used test\'s recording typed into its secret field is the run\'s');
  assert.equal(started.data.run.expected_steps ?? (await api(`/runs/${runId}`, { token: A.token })).data.run.expected_steps, 5);

  // A brought step's result says whose step it is.
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) };
  await api(`/runs/${runId}/status`, { method: 'PUT', token: A.key, headers: fence, body: { status: 'running' } });
  for (const a of job.payload.actions) {
    const put = await api(`/runs/${runId}/results`, { method: 'PUT', token: A.key, headers: fence, body: { result: { actionId: a.id, sequence: a.sequence, status: a.sequence === 4 ? 'failed' : 'passed', errorMessage: a.sequence === 4 ? 'Button “Sign in” was not found' : null } } });
    assert.equal(put.status, 200, put.text);
  }
  await api(`/runs/${runId}/status`, { method: 'PUT', token: A.key, headers: fence, body: { status: 'failed' } });
  await jobs.complete(job.id, A.pcId, { status: 'completed' });
  const results = (await api(`/runs/${runId}/results`, { token: A.token })).data.results;
  assert.deepEqual(results.map(r => [r.sequence, r.action_type, r.from_test?.title ?? null, r.from_test?.at ?? null]),
    [[1, 'navigate', null, null], [2, 'navigate', 'Sign in', 2], [3, 'fill', 'Sign in', 2], [4, 'click', 'Sign in', 2], [5, 'click', null, null]]);
  assert.equal(results[3].status, 'failed');
});

test('a step that is in a run several times is found by its number in the run: each round keeps its own label', async () => {
  const twice = await newTest(A, 'Twice', [step(1, 'navigate'), step(2, 'block-start', { url: null, value: JSON.stringify({ kind: 'repeat', times: 3 }) }), step(3, 'click', { locatorType: 'css', locatorValues: ['#add'] }), step(4, 'block-end', { url: null })]);
  const started = await api(`/sessions/${twice}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  const leased = await api(`/workers/${A.pcId}/lease`, { method: 'POST', token: A.key, body: { runId: started.data.run.id } });
  assert.equal(leased.status, 200, leased.text);
  const job = leased.data.job;
  const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) };
  assert.equal(new Set(job.payload.actions.slice(1).map(a => a.id)).size, 1, 'the three rounds are the same step of the test');
  await api(`/runs/${started.data.run.id}/status`, { method: 'PUT', token: A.key, headers: fence, body: { status: 'running' } });
  for (const a of job.payload.actions) await api(`/runs/${started.data.run.id}/results`, { method: 'PUT', token: A.key, headers: fence, body: { result: { actionId: a.id, sequence: a.sequence, status: 'passed' } } });
  await api(`/runs/${started.data.run.id}/status`, { method: 'PUT', token: A.key, headers: fence, body: { status: 'completed' } });
  await jobs.complete(job.id, A.pcId, { status: 'completed' });
  const results = (await api(`/runs/${started.data.run.id}/results`, { token: A.token })).data.results;
  assert.deepEqual(results.map(r => r.in_block?.n ?? null), [null, 1, 2, 3]);
});

test('a run in the person\'s own browser gets the same flat list', async () => {
  const started = await api(`/sessions/${order}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } });
  assert.equal(started.status, 201, started.text);
  assert.deepEqual(started.data.job.actions.map(a => a.action_type), ['navigate', 'navigate', 'fill', 'click', 'click']);
  assert.equal(started.data.job.actions[2].value, 'hunter2-recorded', 'with the used test\'s secret put in');
  // Its results are saved like any run's (there is no job to read a step from: the label comes with the result).
  const runId = started.data.run.id;
  for (const a of started.data.job.actions) {
    const put = await api(`/runs/${runId}/results`, { method: 'PUT', token: A.token, body: { result: { actionId: a.id, sequence: a.sequence, status: 'passed', ...(a.from_test ? { fromTest: a.from_test } : {}) } } });
    assert.equal(put.status, 200, put.text);
  }
  // A label that is not one is not kept.
  const junk = await api(`/runs/${runId}/results`, { method: 'PUT', token: A.token, body: { result: { actionId: started.data.job.actions[0].id, sequence: 1, status: 'passed', fromTest: { id: 'not-an-id', title: '<b>x</b>' } } } });
  assert.equal(junk.status, 200, junk.text);
  await api(`/runs/${runId}/status`, { method: 'PUT', token: A.token, body: { status: 'completed' } });
  const results = (await api(`/runs/${runId}/results`, { token: A.token })).data.results;
  assert.deepEqual(results.map(r => [r.sequence, r.action_type, r.from_test?.title ?? null]), [[1, 'navigate', null], [2, 'navigate', 'Sign in'], [3, 'fill', 'Sign in'], [4, 'click', 'Sign in'], [5, 'click', null]]);
});

test('refused in words: a test that uses itself, a test that is gone, and another workspace\'s test', async () => {
  const loop = await newTest(A, 'Loop', [step(1, 'navigate')]);
  await api(`/sessions/${loop}/actions`, { method: 'PUT', token: A.token, body: { actions: [step(1, 'navigate'), use(2, loop, 'Loop')] } });
  const self = await api(`/sessions/${loop}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.deepEqual([self.status, self.data.code], [422, 'INCLUDED_TEST_LOOP'], self.text);

  const B = await workspace('beta');
  const theirs = await newTest(B, 'Their secret flow', [step(1, 'navigate', { url: 'https://internal.beta.example/' }), step(2, 'fill', { locatorType: 'css', locatorValues: ['#p'], inputType: 'password', value: '{{PASSWORD}}', secretValue: 'beta-secret' })]);
  const spy = await newTest(A, 'Spy', [step(1, 'navigate'), use(2, theirs, 'Their secret flow')]);
  const stolen = await api(`/sessions/${spy}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } });
  assert.deepEqual([stolen.status, stolen.data.code], [422, 'INCLUDED_TEST_MISSING'], 'another workspace\'s test is one that does not exist');
  assert.equal(stolen.text.includes('beta-secret') || stolen.text.includes('internal.beta.example'), false, 'and nothing of it comes back');

  const gone = await newTest(A, 'Short lived', [step(1, 'navigate')]);
  const user = await newTest(A, 'Uses it', [step(1, 'navigate'), use(2, gone, 'Short lived')]);
  assert.equal((await api(`/sessions/${gone}`, { method: 'DELETE', token: A.token })).status, 200);
  const after = await api(`/sessions/${user}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.deepEqual([after.status, after.data.code], [422, 'INCLUDED_TEST_MISSING']);
  assert.equal(after.data.error, 'Step 2 runs the steps of “Short lived”, which no longer exists in this workspace. Choose another test on the step, or remove the step.');
});

test('making a test that uses another gives nobody the other\'s recorded secret: a browser run that would carry it is for its recorder, owners and admins', async () => {
  // A member of the same workspace makes their own test that runs the owner's "Sign in".
  const email = `e2e-incl-member-${stamp}@example.test`; emails.push(email);
  const invited = await api('/orgs/current/invitations', { method: 'POST', token: A.token, body: { email, role: 'member' } });
  assert.equal(invited.status, 201, invited.text);
  const inviteToken = invited.data.token || String(invited.data.acceptUrl || '').split('/').pop();
  assert.ok(inviteToken, invited.text);
  const joined = await api(`/auth/invitations/${inviteToken}/accept`, { method: 'POST', body: { password: 'a strong password', name: 'Member' } });
  assert.equal(joined.status < 300, true, joined.text);
  const member = { token: joined.data.token, projectId: A.projectId };
  const theirs = await newTest(member, 'Member uses sign in', [step(1, 'navigate'), use(2, signIn, 'Sign in')]);
  const asMember = await api(`/sessions/${theirs}/run`, { method: 'POST', token: member.token, body: { execution: 'browser' } });
  assert.deepEqual([asMember.status, asMember.data.code, asMember.data.reason], [403, 'SECRETS_BROWSER_RUN', 'recorded'], asMember.text);
  assert.equal(asMember.text.includes('hunter2-recorded'), false);
  // The owner (who recorded "Sign in") may; and on a worker the member's run is as any run: the value goes to the worker, never back.
  const asOwner = await api(`/sessions/${theirs}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } });
  assert.equal(asOwner.status, 201, asOwner.text);
  const onWorker = await api(`/sessions/${theirs}/run`, { method: 'POST', token: member.token, body: { execution: 'local' } });
  assert.equal(onWorker.status, 201, onWorker.text);
  assert.equal(onWorker.text.includes('hunter2-recorded'), false);
});

test('blocks are unrolled into the job: a repeat round by round, a condition in an "only if" block\'s place; a block that never ends refuses the run', async () => {
  const block = (sequence, spec, extra = {}) => step(sequence, 'block-start', { url: null, value: JSON.stringify(spec), ...extra });
  const end = (sequence) => step(sequence, 'block-end', { url: null });
  const looped = await newTest(A, 'Looped', [
    step(1, 'navigate'),
    block(2, { kind: 'repeat', times: 2 }),
    step(3, 'fill', { locatorType: 'css', locatorValues: ['#qty'], value: 'row {{REPEAT_NUMBER}}' }),
    use(4, signIn, 'Sign in'),
    end(5),
    block(6, { kind: 'if', when: 'shown' }, { locatorType: 'css', locatorValues: ['#banner'] }),
    step(7, 'click', { locatorType: 'css', locatorValues: ['#accept'] }),
    end(8),
  ]);
  const started = await api(`/sessions/${looped}/run`, { method: 'POST', token: A.token, body: { execution: 'browser' } });
  assert.equal(started.status, 201, started.text);
  const acts = started.data.job.actions;
  assert.deepEqual(acts.map(a => `${a.sequence}:${a.action_type}${a.in_block ? `#${a.in_block.n}/${a.in_block.of}` : ''}${a.when_keys ? `[${a.when_keys}]` : ''}${a.from_test ? '<' : ''}`),
    ['1:navigate', '2:fill#1/2', '3:navigate#1/2<', '4:fill#1/2<', '5:click#1/2<', '6:fill#2/2', '7:navigate#2/2<', '8:fill#2/2<', '9:click#2/2<', '10:condition', '11:click[c1]']);
  assert.deepEqual(acts.filter(a => a.action_type === 'fill' && !a.from_test).map(a => a.value), ['row 1', 'row 2']);
  assert.equal(acts[9].locator_value_1, '#banner');
  assert.equal((await api(`/runs/${started.data.run.id}`, { token: A.token })).data.run.expected_steps, 11);
  // A result keeps its round.
  const put = await api(`/runs/${started.data.run.id}/results`, { method: 'PUT', token: A.token, body: { result: { actionId: acts[1].id, sequence: 2, status: 'passed', inBlock: acts[1].in_block } } });
  assert.equal(put.status, 200, put.text);
  const row = (await api(`/runs/${started.data.run.id}/results`, { token: A.token })).data.results.find(r => r.sequence === 2);
  assert.deepEqual(row.in_block, { at: 2, kind: 'repeat', n: 1, of: 2 });
  // A run in the person's own browser has no job, so its unrolled steps are kept on the run:
  // a result says what really ran (a `condition`, the second round's own value), with no
  // label handed in, and nothing kept there has a secret in it.
  for (const a of [acts[5], acts[7], acts[9]]) assert.equal((await api(`/runs/${started.data.run.id}/results`, { method: 'PUT', token: A.token, body: { result: { actionId: a.id, sequence: a.sequence, status: 'passed' } } })).status, 200);
  const rows = (await api(`/runs/${started.data.run.id}/results`, { token: A.token })).data.results;
  const at = (n) => rows.find(r => r.sequence === n);
  assert.deepEqual([at(6).action_type, at(6).value, at(6).in_block], ['fill', 'row 2', { at: 2, kind: 'repeat', n: 2, of: 2 }], 'the second round, not the first, although both are the same step of the test');
  assert.deepEqual([at(10).action_type, JSON.parse(at(10).value).when], ['condition', 'shown'], 'the condition that ran, not the block\'s own step');
  assert.deepEqual([at(8).value, at(8).from_test.title], ['{{PASSWORD}}', 'Sign in'], 'a value is kept as its name');
  const kept = (await query('SELECT steps FROM runs WHERE id = $1', [started.data.run.id])).rows[0].steps;
  assert.equal(kept.length, 11);
  assert.equal(JSON.stringify(kept).includes('hunter2-recorded'), false);

  const open = await newTest(A, 'Never ends', [step(1, 'navigate'), block(2, { kind: 'repeat', times: 2 }), step(3, 'click', { locatorType: 'css', locatorValues: ['#a'] })]);
  const refused = await api(`/sessions/${open}/run`, { method: 'POST', token: A.token, body: { execution: 'local' } });
  assert.deepEqual([refused.status, refused.data.code, refused.data.error], [422, 'BLOCK_UNBALANCED', 'Step 2 starts a block that never ends. Add an "End of block" step after the last step it should hold.']);
});

test('a helper test: marked, listed with how many tests use it, and back to a test', async () => {
  const W = await workspace('helpers');
  const login = await newTest(W, 'Log in', [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#go'] })]);
  await newTest(W, 'Buys', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);
  await newTest(W, 'Returns', [use(1, login, 'Log in')]);
  assert.equal((await api(`/sessions/${login}`, { method: 'PATCH', token: W.token, body: { helper: 'yes' } })).status, 400);
  const made = await api(`/sessions/${login}`, { method: 'PATCH', token: W.token, body: { helper: true } });
  assert.equal(made.status, 200, made.text);
  assert.equal(made.data.session.is_helper, true);
  const list = (await api(`/sessions?projectId=${W.projectId}`, { token: W.token })).data.sessions;
  const row = list.find(s => s.id === login);
  assert.equal(row.is_helper, true);
  assert.equal(row.helper_used_by, 2);
  assert.equal(list.find(s => s.title === 'Buys').is_helper, false);
  assert.equal((await api(`/sessions/${login}`, { token: W.token })).data.session.is_helper, true);
  const back = await api(`/sessions/${login}`, { method: 'PATCH', token: W.token, body: { helper: false } });
  assert.equal(back.data.session.is_helper, false);
});

test('a batch of all tests runs a helper once, as the run its tests wait for, not as a test of its own', async () => {
  const W = await workspace('helperbatch');
  const login = await newTest(W, 'Log in', [step(1, 'navigate')]);
  await newTest(W, 'Buys', [use(1, login, 'Log in'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })]);
  await api(`/sessions/${login}`, { method: 'PATCH', token: W.token, body: { helper: true } });
  await api('/environments', { method: 'POST', token: W.token, body: { name: 'Shop' } });
  const b = await api('/runs/batch', { method: 'POST', token: W.token, body: { all: true, projectIds: [W.projectId], environmentName: 'Shop', execution: 'local' } });
  assert.equal(b.status, 201, b.text);
  const { rows } = await query('SELECT s.title, r.hand_on, r.handover_from IS NOT NULL AS waits FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY s.title', [b.data.batchId || b.data.batch?.id]);
  assert.deepEqual(rows.map(r => r.title), ['Buys', 'Log in']);
  await new Promise(r => setTimeout(r, 1500));
  const { rows: after } = await query('SELECT s.title, r.hand_on, r.handover_from IS NOT NULL AS waits FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY s.title', [b.data.batchId || b.data.batch?.id]);
  assert.deepEqual(after.map(r => [r.title, r.hand_on, r.waits]), [['Buys', false, true], ['Log in', true, false]]);
});
