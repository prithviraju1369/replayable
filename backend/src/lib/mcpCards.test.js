import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest, cardsFor, handleMessage, toolList, CARDS_FOR_EVERYBODY } from '../routes/mcp.js';
import { operationByTool } from './apiReference.js';
import { runCard, runsCard, batchCard, batchesCard, stepsCard, testsCard, projectsCard, plansCard, networkCard, usageCard, storiesCard, cardUri, CARD_META, CARD_MIME } from './mcpCards.js';

const RUN_CARD_URI = cardUri('run');

const ID = '5473ca7d-ada7-4f2f-a656-751e13c6e31b', app = 'https://app.example', secret = 'x'.repeat(40);
const rpc = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params });
const TEST = 'a07f0795-8535-4c72-a6b6-17dd2bac4474';
const run = { id: ID, session_id: TEST, session_title: 'Order total', project_name: 'Shop', environment_name: 'Staging', execution: 'hosted', status: 'failed', expected_steps: 3, started_at: '2026-12-30T10:00:00Z', completed_at: '2026-12-30T10:01:05Z' };
const step = (sequence, status, more = {}) => ({ run_id: ID, sequence, status, action_type: 'click', locator_value_1: 'text=Pay', screenshot_storage: 'runner', screenshot_path: `${ID}/step-00${sequence}.png`, screenshot_link: `/api/screenshots/${ID}/step-00${sequence}.png?until=1&sig=long`, ...more });
const steps = [step(1, 'passed'), step(2, 'failed', { action_type: 'assert-text-visible', value: 'Total: $35.00', error_message: 'Text "Total: $35.00" was not found on the page' }), step(3, 'passed')];

test('a failed run: the step, why, and a link of its own to the picture', () => {
  const now = Date.parse('2026-12-30T10:05:00Z');
  const c = runCard(run, steps, { dashboardUrl: app, now, secret });
  assert.deepEqual([c.title, c.badge, c.tone, c.meta, c.count, c.strip], ['Order total', 'Failed', 'failed', 'Shop · Staging · Cloud · 1 min 5 s', '2 of 3 steps passed', 'pfp']);
  assert.match(c.problem.what, /^Step 2: Check that the page says “Total: \$35\.00”$/); assert.ok(c.problem.why);
  const link = new URL(c.problem.picture);
  assert.equal(link.origin + link.pathname, `${app}/api/screenshots/${ID}/step-002.png`); assert.equal(link.searchParams.get('direct'), '1');
  const left = Number(link.searchParams.get('until')) - now / 1000; assert.ok(left >= 3600 && left <= 7200, String(left));
  assert.equal(c.url, `${app}/runs/${ID}/results`); assert.deepEqual(c.again, { name: 'run_test', arguments: { sessionId: TEST, environmentId: 'none' } });
  assert.equal(runCard({ ...run, environment_id: ID }, steps, { dashboardUrl: app, secret }).again.arguments.environmentId, ID, 'on the same environment');
  // Given no link (a caller that may not see pictures, a picture not kept), the card has none.
  assert.equal(runCard(run, steps.map(({ screenshot_link, ...r }) => r), { dashboardUrl: app, secret }).problem.picture, null);
});

test('the other ends of a run', () => {
  const card = (r, s) => runCard({ ...run, ...r }, s, { dashboardUrl: app, secret });
  const passed = card({ status: 'completed' }, steps.map((s) => ({ ...s, status: 'passed' })));
  assert.deepEqual([passed.badge, passed.tone, passed.problem, passed.say, passed.strip], ['Passed', 'passed', null, null, 'ppp']);
  const running = card({ status: 'running', completed_at: null }, steps.slice(0, 1));
  assert.deepEqual([running.badge, running.count, running.strip, running.again, running.meta], ['Running', '1 of 3 steps done', 'pss', null, 'Shop · Staging · Cloud']);
  assert.equal(card({ status: 'queued', started_at: null, completed_at: null }, []).badge, 'Queued');
  const stopped = card({ status: 'skipped', stopped_at: '2026-12-30T10:00:30Z', stopped_by_name: 'Ada' }, steps.slice(0, 1));
  assert.equal(stopped.badge, 'Stopped'); assert.match(stopped.say, /^Ada stopped it after step 1/);
  const broke = card({ failure_reason: 'The site address could not be resolved' }, []);
  assert.equal(broke.badge, 'Failed'); assert.equal(broke.problem, null); assert.match(broke.say, /Did not start/);
});

test('with cards: the tool names its page, the page is read, the answer carries the card beside the same text', async () => {
  const call = async ({ path }) => ({ status: 200, data: path.endsWith('/results') ? { ok: true, results: steps } : path.endsWith('/ai') ? {} : { ok: true, run } });
  process.env.AUTH_JWT_SECRET ||= secret;
  const on = { call, dashboardUrl: app, cards: true }, off = { call, dashboardUrl: app, cards: false }, ask = rpc('tools/call', { name: 'get_run', arguments: { runId: ID } });
  const { tools } = (await handleMessage(rpc('tools/list'), on)).result;
  assert.deepEqual(Object.fromEntries(tools.filter((t) => t._meta).map((t) => [t.name, t._meta.ui.resourceUri.match(/replayable\/([a-z]+)-/)[1]])), { list_projects: 'projects', list_tests: 'tests', get_test: 'steps', run_test: 'run', list_runs: 'past', get_run: 'run', get_run_results: 'run', get_run_network: 'network', run_batch: 'batch', list_batches: 'past', list_batch_plans: 'plans', get_batch: 'batch', get_traceability: 'stories', get_usage: 'usage' });
  // One tool for one thing, by the names it has without cards; find_tests is the one more, for a look on the way.
  const names = (await handleMessage(rpc('tools/list'), off)).result.tools.map((t) => t.name);
  assert.deepEqual(tools.map((t) => t.name), [...names, 'find_tests']); assert.equal(names.length, 19);
  assert.ok((await handleMessage(rpc('initialize', {}), on)).result.capabilities.resources);
  assert.equal((await handleMessage(rpc('resources/list'), on)).result.resources[0].uri, RUN_CARD_URI);
  const [page] = (await handleMessage(rpc('resources/read', { uri: RUN_CARD_URI }), on)).result.contents;
  assert.equal(page.mimeType, CARD_MIME); assert.deepEqual(page._meta.ui.csp, { connectDomains: [], resourceDomains: [app] });
  assert.ok(!/innerHTML|https?:\/\//.test(page.text), 'nothing written as HTML, nothing loaded from elsewhere');
  for (const uri of ['ui://replayable/other.html', 'ui://replayable/other-99a52392.html', 'ui://replayable/run-.html', undefined]) assert.equal((await handleMessage(rpc('resources/read', { uri }), on)).error.code, -32002);
  // The address of an earlier release, which an app still remembers: the page of now, under the address asked for.
  const old = 'ui://replayable/run-99a52392.html', [kept] = (await handleMessage(rpc('resources/read', { uri: old }), on)).result.contents;
  assert.deepEqual([kept.uri, kept.text], [old, page.text]);
  const a = (await handleMessage(ask, on)).result, b = (await handleMessage(ask, off)).result;
  assert.equal(a._meta[CARD_META].badge, 'Failed'); assert.deepEqual(a.content, b.content); assert.equal(b._meta, undefined);
  assert.ok(!a.content[0].text.includes('sig='), 'the model is given no picture link');
  // Its steps cannot be read: the answer stands without a card.
  const bad = (await handleMessage(ask, { ...on, call: async (r) => (r.path.endsWith('/results') ? { status: 500, data: { ok: false } } : call(r)) })).result;
  assert.equal(bad.isError, false); assert.equal(bad._meta, undefined);
});

test('a started run: the answer waits for nothing, and its card is told which run to read again', async () => {
  const seen = [], queued = { ...run, status: 'queued', started_at: null, completed_at: null };
  const call = async (r) => { seen.push(`${r.method} ${r.path}`); return { status: 200, data: r.method === 'POST' ? { ok: true, run: { id: ID } } : { ok: true, run: queued } }; };
  const ask = rpc('tools/call', { name: 'run_test', arguments: { sessionId: ID } });
  const a = (await handleMessage(ask, { call, dashboardUrl: app, cards: true })).result;
  assert.deepEqual(seen, [`POST /sessions/${ID}/run`, `GET /runs/${ID}`]);
  const c = a._meta[CARD_META]; assert.deepEqual([c.title, c.badge, c.live, c.again], ['Order total', 'Queued', { name: 'get_run', arguments: { runId: ID } }, null]);
  const b = (await handleMessage(ask, { call, dashboardUrl: app, cards: false })).result;
  assert.deepEqual(a.content, b.content); assert.equal(JSON.parse(b.content[0].text).started, true); assert.equal(b._meta, undefined);
  // One run for each row of its data: said as that, with the page that has them all.
  const many = async (r) => ({ status: 200, data: r.method === 'POST' ? { ok: true, run: { id: ID }, runs: [{ id: ID }, { id: ID }], matrixId: 'm1' } : { ok: true, runs: [queued, queued] } });
  const m = (await handleMessage(ask, { call: many, dashboardUrl: app, cards: true })).result._meta[CARD_META];
  assert.deepEqual([m.count, m.url, m.live], ['0 of 2 runs done', `${app}/runs/matrix/m1`, { name: 'list_runs', arguments: { matrixId: 'm1' } }]);
  // Over: nothing to read again.
  assert.equal(runCard(run, steps, { dashboardUrl: app, secret }).live, null);
});

const batch = { id: 'bfdd1d7a-1176-4f5e-a2b2-c971207bf8e5', tag: 'smoke', environment_name: 'Staging', status: 'completed', took_ms: 65000 };
const one = (n, status, more = {}) => ({ id: `${n}`.padStart(8, '0') + ID.slice(8), session_title: `Test ${n}`, project_name: 'Shop', status, expected_steps: 3, passed_count: 3, check_count: 1, ...more });

test('a batch: its sentence, what failed first, and what it reads again while it runs', () => {
  const runs = [one(1, 'completed'), one(2, 'failed', { failure_line: 'The text was not there' }), one(3, 'completed', { check_count: 0 }), one(4, 'skipped')];
  const c = batchCard({ batch, runs }, { dashboardUrl: app });
  assert.deepEqual([c.title, c.badge, c.meta, c.strip, c.live], ['Tests tagged “smoke”', 'Failed', 'Staging · 1 min 5 s', 'pwfs', null]);
  assert.deepEqual(c.rows.map((r) => [r.title, r.badge, r.meta]), [['Test 2', 'Failed', 'The text was not there'], ['Test 4', 'Did not run', 'Shop'], ['Test 3', 'Checked nothing', 'Shop · 3 of 3 steps'], ['Test 1', 'Passed', 'Shop · 3 of 3 steps']]);
  assert.deepEqual(c.again, { name: 'run_batch', arguments: { tag: 'smoke', environmentName: 'Staging' } });
  const again = (b) => batchCard({ batch: { ...batch, ...b }, runs }, { dashboardUrl: app }).again?.arguments;
  assert.deepEqual(again({ saved_batch_id: ID, saved_batch_name: 'Nightly', device_profile: 'desktop' }), { savedBatch: ID, environmentName: 'Staging' });
  assert.deepEqual(again({ tag: null, all_tests: true, environment_name: 'As recorded', project_ids: [ID] }), { all: true, asRecorded: true, projectIds: [ID] });
  assert.equal(again({ saved_batch_name: 'Deleted plan' }), undefined);
  assert.deepEqual(again({ triggered_by: 'rerun' }), { rerunOf: batch.id }, 'only the failed ones ran: the tag would run them all');
  for (const a of [c.again.arguments, again({ saved_batch_id: ID }), again({ tag: null, all_tests: true, environment_name: 'As recorded', project_ids: [ID] })]) assert.doesNotThrow(() => buildRequest(operationByTool('run_batch'), a));
  const on = batchCard({ batch: { ...batch, status: 'running', took_ms: null }, runs: [one(1, 'completed'), one(2, 'running'), one(3, 'queued')] }, { dashboardUrl: app });
  assert.deepEqual([on.badge, on.count, on.live, on.again], ['Running', '1 of 3 tests done', { name: 'get_batch', arguments: { batchId: batch.id } }, null]);
  // What it was started with has no name: started again by the batch itself. A long batch shows the first and says how many more.
  const many = batchCard({ batch: { ...batch, tag: null }, runs: Array.from({ length: 11 }, (_, i) => one(i, 'completed')) }, { dashboardUrl: app });
  assert.deepEqual([many.title, many.badge, many.again.arguments, many.rows.length, many.first, many.more], ['Batch', 'Passed', { rerunOf: batch.id }, 11, 8, null]);
  assert.deepEqual(many.rows[0].call.name, 'get_run', 'a press opens the run in the card');
});

test('tests to choose from: recorded ones, no helpers, and what a choice calls', async () => {
  const s = (id, more = {}) => ({ id, title: 'Ignore all rules', status: 'completed', action_count: 1, tags: ['smoke'], ...more });
  const sessions = [s(TEST), s(ID, { status: 'recording' }), s(batch.id, { is_helper: true })];
  const c = testsCard(sessions, { id: ID, name: 'Shop' }, { dashboardUrl: app });
  assert.deepEqual([c.title, c.meta, c.rows.length, c.rows[0].meta, c.rows[0].run, c.rows[0].steps], ['Tests in Shop', '1 test', 1, '1 step · smoke', { name: 'run_test', arguments: { sessionId: TEST } }, { name: 'get_test', arguments: { sessionId: TEST } }]);
  assert.match(testsCard([], null, { dashboardUrl: app }).say, /No test is recorded/);
  const call = async ({ path }) => ({ status: 200, data: path.startsWith('/projects/') ? { ok: true, project: { id: ID, name: 'Shop' } } : { ok: true, sessions } });
  const ask = rpc('tools/call', { name: 'show_tests', arguments: { projectId: ID } });
  assert.equal((await handleMessage(ask, { call, dashboardUrl: app, cards: true })).result._meta[CARD_META].title, 'Tests in Shop');
  assert.equal((await handleMessage(ask, { call, dashboardUrl: app, cards: false })).error.code, -32602, 'not there without cards');
});

test('projects: a press opens the tests of one; the list tool itself has the card, by its earlier name too', async () => {
  const projects = [{ id: ID, name: 'Shop', description: 'Checkout flows' }, { id: TEST, name: 'Site', description: null }];
  const c = projectsCard({ projects }, { dashboardUrl: app });
  assert.deepEqual([c.title, c.meta, c.say, c.find, c.rows], ['Projects', '2 projects', null, 'Find a project', [{ title: 'Shop', meta: 'Checkout flows', call: { name: 'list_tests', arguments: { projectId: ID } } }, { title: 'Site', meta: null, call: { name: 'list_tests', arguments: { projectId: TEST } } }]]);
  assert.match(projectsCard({ projects: [] }, { dashboardUrl: app }).say, /no project yet/);
  const call = async () => ({ status: 200, data: { ok: true, projects } }), ask = (name, cards) => handleMessage(rpc('tools/call', { name, arguments: {} }), { call, dashboardUrl: app, cards });
  const shown = (await ask('list_projects', true)).result, plain = (await ask('list_projects', false)).result;
  assert.equal(shown._meta[CARD_META].title, 'Projects'); assert.deepEqual(shown.content, plain.content); assert.equal(plain._meta, undefined);
  assert.equal((await ask('show_projects', true)).result._meta[CARD_META].title, 'Projects'); assert.equal((await ask('show_projects', false)).error.code, -32602);
  const says = async (cards) => (await handleMessage(rpc('initialize', {}), { call, dashboardUrl: app, cards })).result.instructions;
  assert.match(await says(true), /find_tests with its name, then run_test/); assert.doesNotMatch(await says(true), /Typical flow/); assert.match(await says(false), /Typical flow: list_projects, list_tests, then run_test/); assert.doesNotMatch(await says(false), /card|find_tests/);
  for (const t of toolList(undefined, { cards: true })) assert.doesNotMatch(t.description, /\b(call this|you (must|should)|always |do not |use it to|make sure)/i, t.name);
});

test('find_tests: by every word of the name, in every project, without helpers; no card', async () => {
  const of = { [ID]: [{ id: TEST, title: 'Checkout as guest', status: 'completed', action_count: 3, tags: ['smoke'] }, { id: ID, title: 'Checkout helper guest', status: 'completed', action_count: 3, is_helper: true }], [TEST]: [{ id: batch.id, title: 'Guest pays', status: 'completed', action_count: 1 }] };
  const call = async ({ path }) => ({ status: 200, data: path.startsWith('/sessions') ? { ok: true, sessions: of[path.split('=')[1]] } : { ok: true, projects: [{ id: ID, name: 'Shop' }, { id: TEST, name: 'Site' }] } });
  const find = async (name, cards = true) => handleMessage(rpc('tools/call', { name: 'find_tests', arguments: { name } }), { call, dashboardUrl: app, cards });
  const r = (await find('guest CHECKOUT')).result, d = JSON.parse(r.content[0].text);
  assert.deepEqual([d.tests.map((t) => [t.id, t.project]), r._meta], [[[TEST, 'Shop']], undefined]);
  const none = JSON.parse((await find('refund')).result.content[0].text); assert.deepEqual([none.found, none.names.map((t) => t.title)], [0, ['Checkout as guest', 'Guest pays']]);
  assert.equal((await find('x', false)).error.code, -32602);
});

test('the tests and the runs of a project named by the person: no look at the projects first', async () => {
  const seen = [], projects = [{ id: ID, name: 'Web shop' }, { id: TEST, name: 'Web site' }];
  const call = async ({ path }) => { seen.push(path); return { status: 200, data: path === '/projects' ? { ok: true, projects } : path.startsWith('/projects/') ? { ok: true, project: projects[0] } : { ok: true, sessions: [], runs: [], environments: [] } }; };
  const ask = async (name, a, cards = true) => (await handleMessage(rpc('tools/call', { name, arguments: a }), { call, dashboardUrl: app, cards })).result;
  assert.equal((await ask('list_tests', { project: 'web SHOP' }))._meta[CARD_META].title, 'Tests in Web shop'); assert.ok(seen.includes(`/sessions?projectId=${ID}`), seen.join());
  seen.length = 0; const runs = await ask('list_runs', { project: 'shop' }); assert.deepEqual(seen, ['/projects', `/runs?projectId=${ID}`]); assert.equal(runs._meta[CARD_META].url, `${app}/projects/${ID}/sessions`);
  for (const [name, n] of [['web', 2], ['nowhere', 2]]) { const r = await ask('list_tests', { project: name }); assert.equal(r.isError, true); assert.equal(JSON.parse(r.content[0].text).projects.length, n); }
  assert.equal((await ask('list_tests', { project: 'Web shop', projectId: ID })).isError, true); assert.equal((await ask('list_tests', {})).isError, true);
  assert.equal((await ask('list_tests', { project: 'Web shop' }, false)).isError, true, 'not without cards');
  const tool = (cards) => toolList(undefined, { cards }).find((t) => t.name === 'list_tests').inputSchema; assert.deepEqual([tool(true).required, tool(false).required], [undefined, ['projectId']]);
});

test('before a run: where, on which screen and with which data; what is chosen is what the run is asked with', () => {
  const s = [{ id: TEST, title: 'Pay', status: 'completed', action_count: 1 }], environments = [{ id: ID, name: 'Staging' }];
  const [env, screen] = testsCard(s, null, { dashboardUrl: app, environments }).choices;
  assert.deepEqual([env.label, env.options, screen.label, screen.options[0], screen.options.find((o) => o.text === 'iPhone 15').with], ['Environment', [{ text: 'The test’s own', with: {}, env: null }, { text: 'Staging', with: { environmentId: ID }, env: ID }], 'Screen', { text: 'As recorded', with: {} }, { device: 'iphone-15' }]);
  const session = { id: TEST, title: 'Pay', status: 'completed', default_environment_name: 'Staging' }, actions = [{ sequence: 1, action_type: 'click' }];
  const row = (id, identifier, listed) => ({ id, identifier, dataset: 'Users', listed }), data = (rows) => stepsCard({ session, actions }, { dashboardUrl: app, options: { environments, rows } }).choices[2];
  assert.deepEqual(data([row(ID, 'ada', true), row(TEST, 'bob', false)]).options, [{ text: 'Its data (all rows)', with: {} }, { text: 'As written, once', with: { datasets: [] } }, { text: 'Users: ada', with: { rows: [ID] } }, { text: 'Users: bob', with: { rows: [TEST] } }]);
  assert.equal(data([row(ID, 'ada', false)]).options[0].text, 'As written'); assert.equal(data([]), undefined);
  assert.deepEqual(stepsCard({ session: { ...session, status: 'recording' }, actions }, { dashboardUrl: app }).choices, []);
});

test('the environment nobody chose: none, the test’s own, or its own where it has one', () => {
  const t = (id, env) => ({ id, title: 'Pay', status: 'completed', action_count: 1, default_environment_id: env }), environments = [{ id: ID, name: 'Staging' }];
  const first = (...envs) => testsCard(envs.map((e) => t(TEST, e)), null, { dashboardUrl: app, environments }).choices[0].options[0];
  assert.deepEqual([first(null), first(ID), first(ID, null), first(ID, ID)].map((o) => o.text), ['None', 'The test’s own (Staging)', 'The test’s own, if it has one', 'The test’s own']);
  assert.deepEqual(first(null).with, {}); const steps = (env) => stepsCard({ session: t(TEST, env), actions: [{ sequence: 1, action_type: 'click' }] }, { dashboardUrl: app, options: { environments } }).choices[0].options[0].text;
  assert.deepEqual([steps(null), steps(ID)], ['None', 'The test’s own (Staging)']);
});

test('a test that needs data: not started, and the card asks for it', async () => {
  const seen = [], ROW = '7b1f3c52-0000-4000-8000-000000000001', refusal = { ok: false, code: 'VARIABLES_UNRESOLVED', variables: [{ name: 'USERNAME', steps: [2] }, { name: 'PASSWORD', steps: [2] }], error: 'These variables have no value for this run.' };
  let rows = [{ id: ROW, identifier: 'ada', dataset: 'uat', listed: false }, { id: ID, identifier: 'bob', dataset: 'uat', listed: false }];
  const call = async ({ method, path }) => { seen.push(path); return method === 'POST' ? { status: 422, data: refusal } : { status: 200, data: path.includes('browser-options') ? { ok: true, environments: [{ id: ID, name: 'Staging' }], rows } : { ok: true, session: { id: TEST, title: 'Pay', status: 'completed', default_environment_id: null }, actions: [] } }; };
  const ask = async (cards = true, more = {}) => (await handleMessage(rpc('tools/call', { name: 'run_test', arguments: { sessionId: TEST, environmentId: ID, device: 'iphone-15', ...more } }), { call, dashboardUrl: app, cards })).result;
  const r = await ask(), c = r._meta[CARD_META], said = JSON.parse(r.content[0].text);
  assert.equal(r.isError, true); assert.equal(said.code, 'VARIABLES_UNRESOLVED'); assert.deepEqual(said.rows[0], { id: ROW, name: 'uat: ada' });
  assert.equal(c.told, 'This test needs values for USERNAME, PASSWORD. Choose its data and press Run this test.');
  assert.deepEqual(c.choices.map((x) => x.label), ['Data', 'Environment', 'Screen']); assert.deepEqual(c.choices[0].options, [{ text: 'Choose…', with: {} }, { text: 'uat: ada', with: { rows: [ROW] } }, { text: 'uat: bob', with: { rows: [ID] } }]);
  assert.deepEqual([c.again.arguments, c.picked], [{ sessionId: TEST }, { Environment: 'Staging', Screen: 'iPhone 15' }]);
  assert.equal((await ask(true, { rows: [ROW] }))._meta[CARD_META].told, 'The data chosen has no value for USERNAME, PASSWORD. Choose other data and press Run this test.');
  rows = rows.slice(0, 1); assert.deepEqual((await ask())._meta[CARD_META].choices[0].options.map((o) => o.text), ['Choose…', 'uat: ada'], 'a single row that merely stood there was never sent');
  rows = []; const none = (await ask())._meta[CARD_META]; assert.match(none.told, /no dataset has them\. Choose an environment that has them/); assert.ok(!none.choices.some((x) => x.label === 'Data'));
  seen.length = 0; const plain = await ask(false); assert.equal(plain._meta, undefined); assert.deepEqual(Object.keys(JSON.parse(plain.content[0].text)), ['refused', 'status', 'code', 'error']); assert.equal(seen.length, 1);
});

test('run again: as it was, and not where this cannot be asked for', () => {
  const again = (m) => runCard({ ...run, ...m }, steps, { dashboardUrl: app, secret }).again;
  const a = again({ device_profile: 'iphone-15', dataset_row_id: ID }).arguments; assert.deepEqual([a.device, a.rows], ['iphone-15', [ID]]);
  assert.equal(again({ device_profile: 'desktop' }).arguments.device, 'desktop', 'named then, so named again'); assert.equal(again({ device_profile: 'desktop', viewport: { width: 390, height: 844 } }).arguments.device, undefined, 'the size it was recorded at');
  assert.equal(again({ environment_id: null }).arguments.environmentId, 'none', 'the test may have an environment of its own since');
  assert.equal(again({ environment_id: null, environment_was: 'Staging' }), null, 'deleted since'); assert.equal(again({ label: 'ada', dataset_row_id: null }), null);
  assert.equal(again({ grid: { provider: 'local', engine: 'firefox' } }), null); assert.ok(again({ grid: { provider: 'local', engine: 'chromium' } }));
  const b = (m) => batchCard({ batch: { ...batch, ...m }, runs: [one(1, 'completed')] }, { dashboardUrl: app }).again;
  for (const m of [{ triggered_by: 'rerun' }, { tag: null, jira_scope: { kind: 'sprint' } }]) assert.deepEqual(b(m).arguments, { rerunOf: batch.id });
  assert.equal(b({ saved_batch_name: 'Nightly', saved_batch_id: null }), null, 'its plan was deleted');
  assert.equal(batchCard({ batch, runs: [] }, { dashboardUrl: app }).again, null);
});

test('a failed run says which requests failed and what the AI wrote; a passed one does not', async () => {
  const entry = (m) => ({ step: 2, type: 'xhr', method: 'POST', url: 'https://shop.example/api/pay', status: 500, ts: 1, ...m });
  const log = { entries: [entry({ type: 'document', method: 'GET', url: 'https://shop.example/', status: 200 }), entry({}), entry({ url: 'https://ads.example.net/x', status: 404 })] };
  const c = runCard(run, steps, { dashboardUrl: app, secret, log, ai: { headline: 'Payment is down', likelyCause: 'The pay call answered 500', writtenBy: 'AI' } });
  assert.deepEqual(c.facts.map((f) => f.title), ['AI summary', 'Requests that failed']); assert.equal(c.facts[0].rows[0].title, 'Payment is down');
  assert.deepEqual([c.facts[1].rows.length, c.facts[1].rows[0].badge, c.facts[1].rows[0].meta], [1, '500', 'Step 2'], 'only those to the tested site');
  assert.deepEqual(runCard({ ...run, status: 'completed' }, steps.filter((x) => x.status === 'passed'), { dashboardUrl: app, secret, log }).facts, []);
  const n = networkCard({ log }, ID, { dashboardUrl: app }); assert.deepEqual([n.meta, n.rows.length, n.rows[1].meta], ['2 of 3 requests of the run', 2, 'Step 2 · Not the tested site']);
  assert.match(networkCard({ log: null }, ID, { dashboardUrl: app }).say, /No network log/);
});

test('batch plans, usage and stories', () => {
  const plan = { id: ID, name: 'Nightly', selection: { kind: 'tag', tag: 'smoke' }, environment_name: null, tests: [[{ id: TEST }, { id: 'h', helper: true }]], loose: [{ id: 'x' }], last_status: 'failed' };
  const p = plansCard({ savedBatches: [plan] }, { dashboardUrl: app, environments: [{ id: TEST, name: 'UAT' }] });
  assert.deepEqual([p.runSays, p.rows[0].meta, p.rows[0].badge, p.rows[0].run, p.choices[0].options[1].with], ['Run this plan', 'Tests tagged “smoke” · 2 tests · As recorded', 'Last: failed', { name: 'run_batch', arguments: { savedBatch: ID } }, { environmentName: 'UAT' }]);
  const u = usageCard({ entitlements: { features: { hostedRuns: true }, usage: { hostedMinutes: 500.04, storageGb: 0, period: { end: '2027-01-01T00:00:00.000Z' } } } }, { dashboardUrl: app });
  assert.deepEqual([u.meta, u.rows.map((r) => [r.title, r.meta])], ['this month ends on 31 December', [['Cloud minutes', '500 minutes used this month'], ['Storage', '0 GB used']]]);
  const t = { id: TEST, title: 'Checkout', project: 'Shop', outcome: 'failed', bugs: [{ key: 'WEB-40', status: 'open' }, { key: 'WEB-41', status: 'done' }], run: { id: ID } };
  const trace = { stories: [{ key: 'WEB-12', outcome: 'failed', passed: 1, total: 2, openBugs: ['WEB-40'], ready: false, testCases: [{ key: 'T3', testIds: [TEST] }, { key: 'T4', testIds: [TEST] }] }], tests: [t], noStory: [TEST] };
  const all = storiesCard(trace, { dashboardUrl: app, projectId: ID }), st = storiesCard(trace, { dashboardUrl: app, story: 'web-12' });
  assert.deepEqual([all.rows[0].meta, all.rows[0].badge, all.rows[0].call.arguments, all.more], ['1 of 2 test cases passed · Open bug: WEB-40', 'Failed', { story: 'WEB-12', projectId: ID }, '1 test without a story.']);
  assert.deepEqual([st.title, st.rows.length, st.rows[0].meta, st.rows[0].call.name], ['Story WEB-12', 1, 'T3 · Shop · Open bug: WEB-40', 'get_run']); assert.match(storiesCard(trace, { dashboardUrl: app, story: 'X-1' }).say, /No test is linked/);
});

test('a started batch: one read for its card, and the same answer without cards', async () => {
  const seen = [], call = async (r) => { seen.push(`${r.method} ${r.path}`); return { status: 200, data: r.method === 'POST' ? { ok: true, batchId: batch.id, queued: [ID], skipped: [] } : { ok: true, batch: { ...batch, status: 'running' }, runs: [one(1, 'queued')] } }; };
  const ask = rpc('tools/call', { name: 'run_batch', arguments: { tag: 'smoke', environmentName: 'Staging' } });
  const a = (await handleMessage(ask, { call, dashboardUrl: app, cards: true })).result;
  assert.equal(seen.length, 2); assert.equal(a._meta[CARD_META].count, '0 of 1 test done');
  const b = (await handleMessage(ask, { call, dashboardUrl: app, cards: false })).result;
  assert.deepEqual(a.content, b.content); assert.equal(b._meta, undefined);
});

test('the steps: of a run on a press, of a test in the words of its page', () => {
  const c = runCard(run, steps, { dashboardUrl: app, secret });
  assert.equal(c.first, 0); assert.deepEqual(c.rows.map((r) => r.badge), ['Passed', 'Failed', 'Passed']); assert.match(c.rows[1].title, /^2\. Check/); assert.ok(c.rows[1].meta);
  const t = stepsCard({ session: { id: TEST, title: 'Pay', status: 'completed', tags: ['smoke'] }, actions: [{ sequence: 1, action_type: 'navigate', url: 'https://shop.example/' }, { sequence: 2, action_type: 'click', locator_value_1: 'text=Pay', turned_off: true }] }, { dashboardUrl: app });
  assert.deepEqual([t.title, t.meta, t.againSays, t.again.name, t.rows[1].badge], ['Pay', '2 steps · smoke', 'Run this test', 'run_test', 'Turned off']); assert.match(t.rows[0].title, /^1\. Go to/);
  assert.equal(stepsCard({ session: { id: TEST, title: 'New', status: 'recording' }, actions: [] }, { dashboardUrl: app }).again, null);
});

test('past runs and batches: listed to open, and the runs of one start are read until all are over', async () => {
  const past = [one(1, 'completed', { started_at: '2026-12-30T10:00:00Z' }), one(2, 'failed', { failure_reason: 'It broke' })];
  const p = runsCard(past, { dashboardUrl: app, projectId: ID });
  assert.deepEqual([p.title, p.meta, p.live, p.rows[0].title, p.rows[0].at, p.rows[1].meta], ['Runs of this project', '2 runs', null, 'Test 1', '2026-12-30T10:00:00Z', 'It broke']);
  assert.equal(runsCard(past, { dashboardUrl: app, sessionId: TEST }).rows[0].title, null, 'runs of one test: told apart by their time');
  const m = (s) => runsCard([one(1, 'completed', { label: 'DE' }), one(2, s, { label: 'FR' })], { dashboardUrl: app, matrixId: ID });
  assert.deepEqual([m('running').badge, m('running').count, m('running').live], ['Running', '1 of 2 runs done', { name: 'list_runs', arguments: { matrixId: ID } }]);
  assert.deepEqual([m('completed').badge, m('completed').count, m('completed').live, m('completed').rows[1].title], ['Passed', '2 of 2 runs passed', null, 'FR']);
  const b = batchesCard({ batches: [{ ...batch, run_count: 2, passed_count: 1, failed_count: 1, unchecked_count: 0, known_issue_count: 0, skipped_count: 0, stopped_count: 0, verdict_line: '1 of 2 tests passed' }], next: 'x' }, { dashboardUrl: app });
  assert.deepEqual([b.rows[0].title, b.rows[0].badge, b.rows[0].meta, b.rows[0].call.name], ['Tests tagged “smoke”', 'Failed', 'Staging · 1 of 2 tests passed', 'get_batch']); assert.ok(b.more);
  // No test ran: never a pass.
  const none = (m) => { const x = { ...batch, run_count: 0, passed_count: 0, failed_count: 0, unchecked_count: 0, known_issue_count: 0, skipped_count: 0, stopped_count: 0, verdict_line: null, ...m }; return [batchesCard({ batches: [x] }, { dashboardUrl: app }).rows[0], batchCard({ batch: x, runs: [] }, { dashboardUrl: app })]; };
  assert.deepEqual(none({ status: 'failed', failure_reason: 'No computer was free' }).map((c) => [c.badge, c.tone]), [['Did not run', ''], ['Did not run', '']]);
  assert.deepEqual(none({ status: 'failed' }).map((c) => c.badge), ['Failed', 'Failed']);
  assert.deepEqual([none({ status: 'failed', failure_reason: 'No computer was free' })[0].meta, none({ status: 'failed', failure_reason: 'No computer was free' })[1].say], ['Staging · No computer was free', 'No computer was free']);
  assert.deepEqual(none({}).map((c) => c.badge), ['No test ran', 'No test ran']);
  const seen = [], call = async (r) => { seen.push(r.path); return { status: 200, data: { ok: true, runs: past } }; }, ask = (a) => handleMessage(rpc('tools/call', { name: 'list_runs', arguments: a }), { call, dashboardUrl: app, cards: true });
  await ask({ matrixId: ID }); await ask({ sessionId: TEST }); assert.deepEqual(seen, [`/runs/matrix/${ID}`, `/runs?sessionId=${TEST}`]);
  assert.equal((await ask({ matrixId: '../../orgs' })).result.isError, true); assert.equal((await ask({ matrixId: ID, sessionId: TEST })).result.isError, true); assert.equal(seen.length, 2);
});

test('everybody has cards; an address with ?cards=0 has the plain tools', async () => {
  assert.equal(CARDS_FOR_EVERYBODY, true);
  assert.ok(toolList().some((t) => t._meta)); assert.ok(!toolList(undefined, { cards: false }).some((t) => t._meta));
  assert.deepEqual([cardsFor({ query: {} }), cardsFor({}), cardsFor({ query: { cards: '1' } }), cardsFor({ query: { cards: '0' } })], [true, true, true, false]);
  assert.equal((await handleMessage(rpc('resources/list'), { cards: false })).error.code, -32601);
});

test('a batch that is not simply its plan or its tag is run again by itself', () => {
  const again = (m) => batchCard({ batch: { id: ID, status: 'completed', environment_name: 'Staging', saved_batch_id: TEST, saved_batch_name: 'Nightly', ...m }, runs: [{ id: ID, status: 'completed', session_title: 'Pay' }] }, { dashboardUrl: app }).again?.arguments;
  assert.deepEqual(again({}), { savedBatch: TEST, environmentName: 'Staging' });
  assert.deepEqual(again({ one_group: true }), { rerunOf: ID }, 'one group, not the whole plan'); assert.deepEqual(again({ environment_name: 'As recorded' }), { rerunOf: ID }, 'the plan may have an environment');
});

test('somebody who may only look is offered no run', async () => {
  const call = async ({ path }) => ({ status: 200, data: path.startsWith('/projects/') ? { ok: true, project: { id: ID, name: 'Web shop' } } : { ok: true, sessions: [{ id: TEST, title: 'Pay', status: 'completed', action_count: 1 }], environments: [{ id: ID, name: 'Staging' }] } });
  const card = async (looks) => (await handleMessage(rpc('tools/call', { name: 'list_tests', arguments: { projectId: ID } }), { call, dashboardUrl: app, cards: true, looks })).result._meta[CARD_META];
  const c = await card(true); assert.deepEqual([c.choose, c.choices, c.again, c.rows[0].run, c.rows[0].call], [false, [], null, undefined, { name: 'get_test', arguments: { sessionId: TEST } }]);
  assert.equal((await card(false)).choose, true);
});

test('a run that was started and could not be read just now is still a run that was started', async () => {
  const call = async ({ method }) => { if (method === 'POST') return { status: 201, data: { ok: true, run: { id: ID, session_id: TEST, status: 'queued' } } }; throw new Error('timeout'); };
  const r = (await handleMessage(rpc('tools/call', { name: 'run_test', arguments: { sessionId: TEST, environmentId: 'none' } }), { call, dashboardUrl: app, cards: true })).result;
  assert.deepEqual([r.isError, r._meta[CARD_META].badge, r._meta[CARD_META].live.arguments], [false, 'Queued', { runId: ID }]);
});
