import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleMessage as answer, buildRequest, toolList, PROTOCOL_VERSIONS } from './mcp.js';
import { MCP_OPERATIONS, OPERATIONS, operationByTool } from '../lib/apiReference.js';
import { buildOpenApi } from '../lib/openapi.js';
import { keyMayCall } from '../middleware/keyScope.js';

const ID = '5473ca7d-ada7-4f2f-a656-751e13c6e31b';
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

// The plain tools here; with cards: lib/mcpCards.test.js.
const handleMessage = (msg, ctx = {}) => answer(msg, { cards: false, ...ctx });

test('published operations: unique names, only reads and starting runs, examples present', () => {
  assert.equal(new Set(MCP_OPERATIONS.map((o) => o.tool)).size, MCP_OPERATIONS.length);
  assert.equal(new Set(OPERATIONS.map((o) => o.id)).size, OPERATIONS.length);
  for (const op of OPERATIONS) {
    assert.ok((op.tool ? ['GET', 'POST'] : ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']).includes(op.method), `${op.id}: ${op.method}`);
    assert.ok(op.example?.ok === true, `${op.id} has an example`);
    for (const name of op.path.match(/\{(\w+)\}/g) || []) assert.ok(op.params.some((p) => p.in === 'path' && `{${p.name}}` === name), `${op.id} declares ${name}`);
  }
  // The only operations that change anything start a run or a batch.
  assert.deepEqual(MCP_OPERATIONS.filter((o) => o.method === 'POST').map((o) => o.tool).sort(), ['run_batch', 'run_test']);
  // What a program with an organization key may change besides, and no assistant can: the links of a test,
  // its data list, and the workspace's dynamic placeholders (a ci key may read those).
  assert.deepEqual(OPERATIONS.filter((o) => !o.tool).map((o) => o.id).sort(), ['addTestBug', 'createDynamicPlaceholder', 'deleteDynamicPlaceholder', 'getTestData', 'listDynamicPlaceholders', 'previewDynamicPlaceholder', 'setTestData', 'setTestLinks', 'updateDynamicPlaceholder', 'updateTestBug']);
  for (const o of OPERATIONS.filter((x) => !x.tool && x.method !== 'GET')) { assert.deepEqual(o.keys, ['org'], o.id); assert.equal(keyMayCall('mcp', o.method, o.path.replace(/\{\w+\}/g, ID)), false, o.id); }
  for (const o of OPERATIONS.filter((x) => !x.tool && x.method === 'GET')) assert.deepEqual(o.keys, ['org', 'ci'], o.id);
});

test('a ci key may make every call the reference says it may, a worker key only its own', () => {
  for (const op of OPERATIONS) {
    const path = op.path.replace(/\{\w+\}/g, ID);
    for (const kind of ['ci', 'worker']) assert.equal(keyMayCall(kind, op.method, path), op.keys.includes(kind), `${kind} ${op.method} ${path}`);
  }
  assert.equal(keyMayCall('ci', 'POST', '/mcp'), true);
  assert.equal(keyMayCall('worker', 'POST', '/mcp'), false);
});

test('buildRequest places arguments in the path, the query and the body', () => {
  assert.deepEqual(buildRequest(operationByTool('list_tests'), { projectId: ID }), { method: 'GET', path: `/sessions?projectId=${ID}`, body: null });
  assert.deepEqual(buildRequest(operationByTool('run_test'), { sessionId: ID, execution: 'hosted' }), { method: 'POST', path: `/sessions/${ID}/run`, body: { execution: 'hosted' } });
  assert.deepEqual(buildRequest(operationByTool('run_batch'), { tag: 'smoke', environmentName: 'staging' }).body, { tag: 'smoke', environmentName: 'staging' });
});

test('buildRequest refuses what is not published', () => {
  const run = operationByTool('run_test');
  assert.throws(() => buildRequest(run, { sessionId: ID, execution: 'browser' }), /must be one of/);
  assert.throws(() => buildRequest(run, { sessionId: ID, basicAuth: { username: 'a' } }), /Unknown argument/);
  assert.throws(() => buildRequest(run, { sessionId: ID, grid: { browsers: ['x'] } }), /Unknown argument/);
  assert.throws(() => buildRequest(run, { sessionId: '../../orgs/current/api-keys' }), /must be an id/);
  assert.throws(() => buildRequest(run, {}), /"sessionId" is required/);
  assert.throws(() => buildRequest(run, { sessionId: ID, device: { id: 'x' } }), /must be a string/);
  assert.throws(() => buildRequest(operationByTool('list_runs'), {}), /exactly one of/);
  assert.throws(() => buildRequest(operationByTool('list_runs'), { sessionId: ID, projectId: ID }), /exactly one of/);
  assert.throws(() => buildRequest(operationByTool('run_batch'), { tag: 'a', environmentName: 'e', projectIds: 'x' }), /list of strings/);
  assert.throws(() => buildRequest(run, [ID]), /must be an object/);
});

test('initialize answers with a version the client knows, or the newest', async () => {
  const a = await handleMessage(rpc('initialize', { protocolVersion: '2024-11-05' }));
  assert.equal(a.result.protocolVersion, '2024-11-05');
  assert.equal(a.result.serverInfo.name, 'replayable');
  assert.ok(a.result.capabilities.tools);
  const b = await handleMessage(rpc('initialize', { protocolVersion: '1999-01-01' }));
  assert.equal(b.result.protocolVersion, PROTOCOL_VERSIONS[0]);
});

test('notifications get no answer; unknown methods and malformed messages get errors', async () => {
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  assert.equal((await handleMessage(rpc('resources/list'))).error.code, -32601);
  assert.equal((await handleMessage({ id: 1, method: 'ping' })).error.code, -32600);
  assert.deepEqual((await handleMessage(rpc('ping'))).result, {});
});

test('tools/list offers every operation with a closed schema', async () => {
  const { result } = await handleMessage(rpc('tools/list'));
  assert.equal(result.tools.length, MCP_OPERATIONS.length);
  for (const id of ['setTestLinks', 'addTestBug', 'updateTestBug']) assert.ok(!JSON.stringify(result.tools).includes(id));
  for (const t of result.tools) {
    assert.equal(t.inputSchema.type, 'object');
    assert.equal(t.inputSchema.additionalProperties, false);
    assert.equal(t.annotations.destructiveHint, false);
  }
  assert.deepEqual(toolList().find((t) => t.name === 'run_test').inputSchema.properties.execution.enum, ['auto', 'local', 'hosted']);
});

test('tools/call makes the request and returns the compact answer with a dashboard link', async () => {
  const seen = [];
  const call = async (request) => { seen.push(request); return { status: 200, data: { ok: true, run: { id: ID, session_id: ID, status: 'completed', device_profile: 'desktop', expected_steps: 2, result_count: 2, locator_log: 'internal' } } }; };
  const out = await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call, dashboardUrl: 'https://app.example' });
  // The run, then its results and its AI summary (read only) together.
  assert.deepEqual(seen, [{ method: 'GET', path: `/runs/${ID}`, body: null }, { method: 'GET', path: `/runs/${ID}/results`, body: null }, { method: 'GET', path: `/runs/${ID}/ai`, body: null }]);
  assert.equal(out.result.isError, false);
  const body = JSON.parse(out.result.content[0].text);
  assert.equal(body.finished, true);
  assert.equal(body.testPassed, true);
  assert.equal(body.run.url, `https://app.example/runs/${ID}/results`);
  assert.equal(JSON.stringify(body).includes('internal'), false);
});

test('get_run_results gives a verdict', async () => {
  const rows = [{ sequence: 1, status: 'passed', action_type: 'navigate' }, { sequence: 2, status: 'failed', action_type: 'assert-text', error_message: 'Text not found', action_snapshot: { big: true } }];
  const out = await handleMessage(rpc('tools/call', { name: 'get_run_results', arguments: { runId: ID } }), { call: async () => ({ status: 200, data: { ok: true, results: rows } }) });
  const body = JSON.parse(out.result.content[0].text);
  assert.equal(body.verdict, 'failed');
  assert.deepEqual(body.steps, { total: 2, passed: 1, failed: 1, warned: 0, skipped: 0 });
  assert.equal(body.results[1].error, 'Text not found');
  assert.equal('action_snapshot' in body.results[1], false);
});

test('a refusal of the API is a readable tool error, not a protocol error; bad arguments never reach the API', async () => {
  let calls = 0;
  const call = async () => { calls += 1; return { status: 409, data: { ok: false, code: 'NO_WORKER', error: 'No worker is registered' } }; };
  const refused = await handleMessage(rpc('tools/call', { name: 'run_test', arguments: { sessionId: ID } }), { call });
  assert.equal(refused.result.isError, true);
  assert.equal(JSON.parse(refused.result.content[0].text).code, 'NO_WORKER');
  const bad = await handleMessage(rpc('tools/call', { name: 'run_test', arguments: { sessionId: ID, execution: 'browser' } }), { call });
  assert.equal(bad.result.isError, true);
  assert.equal(calls, 1);
  assert.equal((await handleMessage(rpc('tools/call', { name: 'delete_project', arguments: {} }), { call })).error.code, -32602);
  const down = await handleMessage(rpc('tools/call', { name: 'whoami', arguments: {} }), { call: async () => { throw new Error('connect ECONNREFUSED'); } });
  assert.equal(down.result.isError, true);
});

test('the OpenAPI document lists every operation and no undeclared body field', () => {
  const doc = buildOpenApi({ serverUrl: 'https://x/api' });
  assert.equal(doc.openapi, '3.1.0');
  assert.equal(doc.servers[0].url, 'https://x/api');
  let n = 0;
  for (const methods of Object.values(doc.paths)) for (const op of Object.values(methods)) { n += 1; assert.ok(op.operationId && op.responses); }
  assert.equal(n, OPERATIONS.length);
  const run = doc.paths['/sessions/{sessionId}/run'].post;
  assert.deepEqual(Object.keys(run.requestBody.content['application/json'].schema.properties), ['execution', 'environmentId', 'device', 'datasets', 'rows']);
  assert.equal(doc.paths['/runs/batch'].post.requestBody.required, true);
});

const runRow = (status) => ({ ok: true, run: { id: ID, session_id: ID, status, expected_steps: 3, result_count: status === 'queued' ? 0 : 3 } });

test('run_test only acknowledges: one request, the run id, and "check later"', async () => {
  const seen = [];
  const call = async (request) => { seen.push(`${request.method} ${request.path}`); return { status: 201, data: runRow('queued') }; };
  const out = await handleMessage(rpc('tools/call', { name: 'run_test', arguments: { sessionId: ID } }), { call, dashboardUrl: 'https://app.example' });
  const body = JSON.parse(out.result.content[0].text);
  assert.deepEqual(seen, [`POST /sessions/${ID}/run`]);
  assert.equal(out.result.isError, false);
  assert.equal(body.started, true);
  assert.equal(body.runId, ID);
  assert.equal(body.run.status, 'queued');
  assert.equal(body.run.url, `https://app.example/runs/${ID}/results`);
  assert.match(body.next, /get_run/);
});

test('run_batch only acknowledges too', async () => {
  let calls = 0;
  const call = async () => { calls += 1; return { status: 201, data: { ok: true, batchId: ID, queued: [ID], skipped: [] } }; };
  const body = JSON.parse((await handleMessage(rpc('tools/call', { name: 'run_batch', arguments: { tag: 'smoke', environmentName: 'staging' } }), { call })).result.content[0].text);
  assert.equal(calls, 1);
  assert.equal(body.started, true);
  assert.equal(body.batchId, ID);
  assert.match(body.next, /get_batch/);
});

test('get_run never waits: a running run is one request; a finished one brings its verdict and failed steps', async () => {
  const seen = [];
  const running = async (request) => { seen.push(request.path); return { status: 200, data: runRow('running') }; };
  const still = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call: running })).result.content[0].text);
  assert.deepEqual(seen, [`/runs/${ID}`]);
  assert.equal(still.finished, false);
  assert.match(still.next, /Not finished yet/);
  const done = async (request) => (request.path.endsWith('/results')
    ? { status: 200, data: { ok: true, results: [{ sequence: 1, status: 'passed', action_type: 'navigate' }, { sequence: 2, status: 'failed', action_type: 'click', error_message: 'Element not found' }] } }
    : { status: 200, data: runRow('failed') });
  const body = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call: done })).result.content[0].text);
  assert.equal(body.testPassed, false);
  assert.equal(body.verdict, 'failed');
  assert.deepEqual(body.problemSteps.map((r) => r.step), [2]);
  assert.equal(body.problemSteps[0].error, 'Element not found');
  const noResults = async (request) => (request.path.endsWith('/results') ? { status: 500, data: null } : { status: 200, data: runRow('completed') });
  const kept = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call: noResults })).result.content[0].text);
  assert.equal(kept.testPassed, true);
  assert.match(kept.next, /get_run_results/);
});

test('get_run of a run that failed where no step failed: failed, with the reason (the step with a known fault passed)', async () => {
  const reason = 'Step 2 passed. If “a known fault of the site” is fixed, remove the known issue from step 2 (its menu).';
  const call = async (request) => (request.path.endsWith('/results')
    ? { status: 200, data: { ok: true, results: [{ sequence: 1, status: 'passed', action_type: 'navigate' }, { sequence: 2, status: 'passed', action_type: 'assert-element-has' }] } }
    : { status: 200, data: { ok: true, run: { ...runRow('failed').run, failure_reason: reason } } });
  const body = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call })).result.content[0].text);
  assert.deepEqual([body.testPassed, body.verdict, body.run.failureReason], [false, 'failed', reason]);
  assert.deepEqual(body.problemSteps, []);
});

test('get_run of a run that passed on a known fault: the verdict says "known fault" (a published value), and which step and why', async () => {
  const call = async (request) => (request.path.endsWith('/results')
    ? { status: 200, data: { ok: true, results: [{ sequence: 1, status: 'passed', action_type: 'navigate' }, { sequence: 2, status: 'failed', action_type: 'assert-element-has', error_message: 'Not sorted' }] } }
    : { status: 200, data: { ok: true, run: { ...runRow('completed').run, known_fault: { at: [2], why: 'Sorting does nothing for problem_user' } } } });
  const body = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call })).result.content[0].text);
  assert.deepEqual([body.verdict, body.run.knownFault], ['known fault', { steps: [2], why: 'Sorting does nothing for problem_user' }]);
  assert.deepEqual(body.problemSteps.map((r) => r.step), [2]);
  // Without one, a run with a failed step is failed, as before.
  const plain = async (request) => (request.path.endsWith('/results') ? (await call(request)) : { status: 200, data: runRow('failed') });
  assert.equal(JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call: plain })).result.content[0].text).verdict, 'failed');
});

test('get_run carries the AI summary of a finished run when there is one, and nothing when there is not', async () => {
  const withAi = (summary) => async (request) => (request.path.endsWith('/results') ? { status: 200, data: { ok: true, results: [{ sequence: 1, status: 'failed', action_type: 'click', error_message: 'x' }] } }
    : request.path.endsWith('/ai') ? (summary === 403 ? { status: 403, data: { ok: false } } : { status: 200, data: { ok: true, summary } })
    : { status: 200, data: runRow('failed') });
  const ask = async (call) => JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run', arguments: { runId: ID } }), { call })).result.content[0].text);
  const ready = await ask(withAi({ status: 'ready', outcome: 'failed', reused_from: null, summary: { headline: 'The site refused the sign-in call.', category: 'bot-protection', confidence: 'high', whatHappened: 'w', likelyCause: 'c', evidence: ['e'], nextSteps: ['n'], tested: [] } }));
  assert.equal(ready.aiSummary.headline, 'The site refused the sign-in call.');
  assert.equal(ready.aiSummary.cause, 'Blocked by bot protection');
  assert.deepEqual(ready.aiSummary.nextSteps, ['n']);
  assert.equal(ready.verdict, 'failed');
  const passed = await ask(withAi({ status: 'ready', outcome: 'passed', summary: { headline: 'Proves sign-in works.', tested: ['Signs in'], notes: ['The site refused 1 of its own calls'] } }));
  assert.deepEqual(passed.aiSummary.covers, ['Signs in']);
  assert.equal(passed.aiSummary.worthALook.length, 1);
  for (const none of [null, { status: 'queued' }, { status: 'skipped', reason: 'LLM_NOT_CONFIGURED' }, 403]) assert.equal('aiSummary' in (await ask(withAi(none))), false);
});

test('a declared boolean travels as a boolean in the body; anything else is refused', () => {
  const batch = operationByTool('run_batch');
  const base = { tag: 'smoke', environmentName: 'staging' };
  assert.deepEqual(buildRequest(batch, { ...base, aiAnalysis: true }).body, { ...base, aiAnalysis: true });
  assert.deepEqual(buildRequest(batch, { ...base, aiAnalysis: false }).body, { ...base, aiAnalysis: false }, 'false is a value, not "not given"');
  assert.deepEqual(buildRequest(batch, { ...base }).body, base);
  assert.deepEqual(buildRequest(batch, { ...base, aiAnalysis: null }).body, base);
  for (const bad of ['true', 'false', 1, 0, {}, [true], 'yes']) assert.throws(() => buildRequest(batch, { ...base, aiAnalysis: bad }), /"aiAnalysis" must be true or false/, JSON.stringify(bad));
  // A boolean where a string is declared is still refused, on every operation.
  assert.throws(() => buildRequest(batch, { ...base, tag: true }), /"tag" must be a string/);
  assert.throws(() => buildRequest(batch, { ...base, device: false }), /"device" must be a string/);
  assert.throws(() => buildRequest(batch, { ...base, projectIds: [true] }), /list of strings/);
  assert.throws(() => buildRequest(operationByTool('run_test'), { sessionId: ID, aiAnalysis: true }), /Unknown argument/);
  assert.throws(() => buildRequest(operationByTool('get_run'), { runId: true }), /must be a string/);
  // A boolean declared outside the body cannot be placed in a path or a query.
  const odd = { method: 'GET', path: '/x', params: [{ name: 'flag', in: 'query', schema: { type: 'boolean' } }] };
  assert.throws(() => buildRequest(odd, { flag: true }), /cannot be sent/);
  // The one-of rule is not confused by a boolean beside it.
  assert.throws(() => buildRequest(batch, { environmentName: 'staging', aiAnalysis: true }), /exactly one of/);
  assert.equal(toolList().find((t) => t.name === 'run_batch').inputSchema.properties.aiAnalysis.type, 'boolean');
});

test('run_batch takes every test (`all`) and no environment of its own (`asRecorded`), as the dashboard does', () => {
  const batch = operationByTool('run_batch');
  assert.deepEqual(buildRequest(batch, { all: true, asRecorded: true }).body, { all: true, asRecorded: true });
  assert.deepEqual(buildRequest(batch, { all: true, environmentName: 'staging', projectIds: [ID] }).body, { all: true, environmentName: 'staging', projectIds: [ID] });
  // `all: false` chooses nothing: beside a tag it is the tag alone, alone it is no selection.
  assert.deepEqual(buildRequest(batch, { tag: 'smoke', all: false, environmentName: 'staging' }).body, { tag: 'smoke', all: false, environmentName: 'staging' });
  assert.throws(() => buildRequest(batch, { all: false, environmentName: 'staging' }), /exactly one of: tag, story, all/);
  assert.throws(() => buildRequest(batch, { tag: 'smoke', all: true, environmentName: 'staging' }), /exactly one of/);
  for (const bad of ['true', 1, 'yes']) assert.throws(() => buildRequest(batch, { all: bad, asRecorded: true }), /"all" must be true or false/);
  const tool = toolList().find((t) => t.name === 'run_batch');
  assert.deepEqual([tool.inputSchema.properties.all.type, tool.inputSchema.properties.asRecorded.type], ['boolean', 'boolean']);
  // What was accepted before is accepted still: a tag and an environment by name.
  assert.deepEqual(buildRequest(batch, { tag: 'smoke', environmentName: 'staging' }).body, { tag: 'smoke', environmentName: 'staging' });
  assert.match(tool.description, /Takes exactly one of `tag`, `story`, `all` and `savedBatch`\.$/);
  // A saved batch by name, alone (2026-12-12).
  assert.deepEqual(buildRequest(batch, { savedBatch: 'Checkout flow' }).body, { savedBatch: 'Checkout flow' });
  assert.throws(() => buildRequest(batch, { savedBatch: 'Checkout flow', tag: 'smoke' }), /exactly one of/);
});

test('get_batch carries each run\'s AI headline and cause when a summary is ready, and nothing otherwise', async () => {
  const runs = [
    { id: ID, session_id: ID, status: 'failed', session_title: 'Sign in', ai_status: 'ready', ai_headline: 'The sign-in call was refused: wrong password.', ai_category: 'test-data' },
    { id: ID, session_id: ID, status: 'failed', session_title: 'Checkout', ai_status: 'queued', ai_headline: 'stale', ai_category: 'timing' },
    { id: ID, session_id: ID, status: 'completed', session_title: 'Search', ai_status: 'ready', ai_headline: 'Proves search works.', ai_category: null },
    { id: ID, session_id: ID, status: 'failed', session_title: 'Cart' },
  ];
  const call = async () => ({ status: 200, data: { ok: true, batch: { id: ID, tag: 'smoke', environment_name: 'staging', status: 'failed' }, runs, skipped: [] } });
  const body = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_batch', arguments: { batchId: ID } }), { call })).result.content[0].text);
  assert.equal(body.runs[0].aiHeadline, 'The sign-in call was refused: wrong password.');
  assert.equal(body.runs[0].aiCause, 'Test data or sign-in details');
  assert.equal('aiHeadline' in body.runs[1], false); assert.equal('aiCause' in body.runs[1], false);
  assert.equal(body.runs[2].aiHeadline, 'Proves search works.'); assert.equal('aiCause' in body.runs[2], false);
  assert.equal('aiHeadline' in body.runs[3], false);
});

test('get_run_network reads the run\'s network log once and answers with the problems only', async () => {
  const entry = (over) => ({ ts: 1, step: 2, type: 'fetch', method: 'GET', url: 'https://shop.test/api/x', status: 200, requestHeaders: { authorization: '[REDACTED]' }, responseHeaders: { server: 'nginx' }, responseBody: '{"ok":true}', ...over });
  const log = { version: 1, entries: [
    entry({ ts: 0, step: 1, type: 'document', url: 'https://shop.test/', responseBody: undefined }),
    entry({ url: 'https://shop.test/api/config' }),
    entry({ ts: 2, step: 3, type: 'fetch', method: 'POST', url: 'https://a.klaviyo.com/client/sessions/', status: 0, error: 'net::ERR_FAILED', responseHeaders: {}, responseBody: undefined }),
    entry({ ts: 3, step: 4, method: 'POST', url: 'https://shop.test/api/login', status: 401, responseBody: '{"error":"invalid_credentials"}' }),
    entry({ ts: 2, type: 'image', url: 'https://ads.test/p.gif', status: 0, error: 'net::ERR_FAILED', responseHeaders: {}, responseBody: undefined }),
  ] };
  const seen = [];
  const call = async (request) => { seen.push(request); return { status: 200, data: { ok: true, log } }; };
  const out = await handleMessage(rpc('tools/call', { name: 'get_run_network', arguments: { runId: ID } }), { call, dashboardUrl: 'https://app.example' });
  assert.deepEqual(seen, [{ method: 'GET', path: `/runs/${ID}/network-log`, body: null }]);
  const body = JSON.parse(out.result.content[0].text);
  assert.equal(body.saved, true); assert.equal(body.requests, 5); assert.equal(body.problemCount, 3); assert.equal(body.siteProblemCount, 1);
  // Whose server each went to: the tested site's own first, a marketing call that an
  // automated browser is refused last, although it was made earlier and is a "call" too.
  assert.deepEqual(body.problems[0], { step: 4, method: 'POST', address: 'https://shop.test/api/login', status: 401, kind: 'call', to: 'site', answeredBy: 'nginx', response: '{"error":"invalid_credentials"}' });
  assert.deepEqual(body.problems.map((p) => p.to), ['site', 'other', 'tracker']);
  assert.equal(body.problems[1].status, 'failed');
  assert.match(body.note, /the tested site's own first/);
  assert.match(body.note, /`tracker` an analytics, advertising or monitoring service/);
  const text = out.result.content[0].text;
  assert.equal(text.includes('api/config'), false, 'a request that succeeded is not listed');
  assert.equal(/requestHeaders|authorization/i.test(text), false, 'headers never travel');
  // At most 30, and a run without a log says so.
  const many = { entries: Array.from({ length: 70 }, (_, i) => entry({ ts: i, status: 500 })) };
  const capped = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run_network', arguments: { runId: ID } }), { call: async () => ({ status: 200, data: { ok: true, log: many } }) })).result.content[0].text);
  assert.equal(capped.problems.length, 30); assert.equal(capped.problemCount, 70);
  const none = JSON.parse((await handleMessage(rpc('tools/call', { name: 'get_run_network', arguments: { runId: ID } }), { call: async () => ({ status: 200, data: { ok: true, log: null } }) })).result.content[0].text);
  assert.equal(none.saved, false);
  // Read only, for the keys that may read; a worker key sends a log and never reads one.
  const tool = toolList().find((t) => t.name === 'get_run_network');
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(keyMayCall('ci', 'GET', `/runs/${ID}/network-log`), true);
  assert.equal(keyMayCall('mcp', 'GET', `/runs/${ID}/network-log`), true);
  assert.equal(keyMayCall('worker', 'GET', `/runs/${ID}/network-log`), false);
});

test('tool descriptions describe and never instruct (a directory requirement)', () => {
  // Phrases that tell the assistant what to do. A description states what a tool does.
  const instructing = /\b(call it|call this|you (must|should)|always |never call|do not |don't |tell the (person|user)|report that|read the (run|batch) until|check the result|use it to|make sure|remember to|before (calling|using)|ignore )/i;
  for (const t of toolList()) {
    assert.equal(instructing.test(t.description), false, `${t.name}: ${t.description}`);
    for (const [k, v] of Object.entries(t.inputSchema.properties)) assert.equal(instructing.test(v.description || ''), false, `${t.name}.${k}: ${v.description}`);
    assert.ok(t.name.length <= 64 && t.title && typeof t.annotations.readOnlyHint === 'boolean');
  }
});

test('list_batches takes the paging values: a whole number in range and the cursor, in the query', () => {
  const op = operationByTool('list_batches');
  assert.deepEqual(buildRequest(op, {}), { method: 'GET', path: '/runs/batch', body: null });
  assert.deepEqual(buildRequest(op, { limit: 20, before: 'MjAyNi0x' }), { method: 'GET', path: '/runs/batch?limit=20&before=MjAyNi0x', body: null });
  for (const bad of [0, 101, 2.5, '20', true]) assert.throws(() => buildRequest(op, { limit: bad }), /whole number from 1 to 100/, String(bad));
  assert.throws(() => buildRequest(op, { before: 5 }), /must be a string/);
  assert.throws(() => buildRequest(op, { page: 2 }), /Unknown argument/);
});
