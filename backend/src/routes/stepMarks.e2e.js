// The marks of the app-side build that live in the database, end to end against the real database and
// the app in this process (corpus/app-side-2026-12-05/APP-SIDE.md): "Fail a step when the page…" on a
// test (feature 9), a known fault on a step and how a run of it is judged (feature 5), and typing over
// what a field holds (10a). Each is saved through its route, travels with the run's job, and a test
// without it is sent and judged as before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import * as runService from '../services/runService.js';

const server = http.createServer(app);
await new Promise(r => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const stamp = Date.now().toString(36);
const emails = []; const pools = [];

after(async () => {
  await new Promise(r => server.close(r));
  if (pools.length) await query('DELETE FROM workers WHERE id = ANY($1)', [pools]);
  const { rows } = await query('SELECT id FROM users WHERE email = ANY($1)', [emails]);
  const ids = rows.map(r => r.id);
  const { rows: orgs } = await query('SELECT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
  await query('DELETE FROM environments WHERE org_id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.org_id)]);
  await query('DELETE FROM users WHERE id = ANY($1)', [ids]);
  await closePool();
});

async function api(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${base}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = {}; try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, text };
}
const email = `e2e-marks-${stamp}@example.test`; emails.push(email);
const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `Marks ${stamp}`, name: 'Owner' } });
assert.equal(reg.status, 201, reg.text);
const owner = { token: reg.data.token, org: reg.data.org };

const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` }); pools.push(pool.id);
const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Marks' } })).data.project.id;

const URL_ = 'https://shop.example.com/inventory';
const open = { sequence: 1, actionType: 'navigate', url: URL_, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() };
const step = (sequence, actionType, selector, more = {}) => ({ sequence, actionType, url: URL_, locatorType: 'css', locatorValues: [selector], inputType: more.inputType || null, value: more.value ?? null, visualCheckData: null, capturedAt: Date.now() + sequence, ...(more.typed ? { typed: true } : {}) });
async function newTest(title, actions) {
  const id = (await api('/sessions', { method: 'POST', token: owner.token, body: { projectId, title, metadata: { url: URL_ } } })).data.session.id;
  assert.equal((await api(`/sessions/${id}/actions`, { method: 'PUT', token: owner.token, body: { actions } })).status, 200);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token: owner.token, body: {} });
  return id;
}
const stepsOf = async (id) => (await api(`/sessions/${id}`, { token: owner.token })).data.actions;
async function jobOf(runId) {
  let job = null;
  for (let i = 0; i < 100 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  assert.ok(job, 'the run is queued');
  return job;
}
async function startRun(id) {
  const started = await api(`/sessions/${id}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(started.status, 201, started.text);
  return started.data.run.id;
}

test('"Fail a step when the page…": ticked and unticked box by box, sent with the job only when ticked, ticked for the project once', async () => {
  const a = await newTest('Fails on an error page', [open, step(2, 'click', '#sort')]);
  const b = await newTest('Nothing ticked', [open, step(2, 'click', '#sort')]);
  const patch = (body) => api(`/sessions/${a}`, { method: 'PATCH', token: owner.token, body });
  assert.deepEqual((await patch({ fail_when: { errorPage: true } })).data.session.fail_when, { errorPage: true });
  assert.deepEqual((await patch({ fail_when: { question: true } })).data.session.fail_when, { errorPage: true, question: true }, 'a box named changes; the others stay');
  assert.deepEqual((await patch({ fail_when: { errorPage: false } })).data.session.fail_when, { question: true });
  assert.equal((await patch({ fail_when: { everything: true } })).status, 400);
  assert.equal((await patch({ fail_when: { question: 'yes' } })).status, 400);

  // The job carries the test's own setting; a test with nothing ticked is sent as before.
  assert.deepEqual((await jobOf(await startRun(a))).payload.failWhen, { question: true });
  assert.equal('failWhen' in (await jobOf(await startRun(b))).payload, false);

  // The one-time "Tick for all": how many others there are, then the box on every test of the project.
  const counts = await api(`/sessions/${a}/fail-when/project`, { token: owner.token });
  assert.equal(counts.status, 200, counts.text);
  assert.equal(counts.data.others, 1);
  assert.equal(counts.data.ticked.question, 0);
  const ticked = await api(`/sessions/${a}/fail-when/project`, { method: 'POST', token: owner.token, body: { key: 'question' } });
  assert.equal(ticked.status, 200, ticked.text);
  assert.equal(ticked.data.tests, 2);
  assert.deepEqual((await api(`/sessions/${b}`, { token: owner.token })).data.session.fail_when, { question: true });
  assert.equal((await api(`/sessions/${a}/fail-when/project`, { method: 'POST', token: owner.token, body: { key: 'nope' } })).status, 400);

  assert.equal((await patch({ fail_when: null })).data.session.fail_when, null, 'null unticks all three');
});

test('a known fault: saved on a step, kept with the run it is sent out with, judged amber or red, removed from all its steps', async () => {
  const id = await newTest('Sort Z to A', [open, step(2, 'click', '#sort'), step(3, 'click', '#cart')]);
  const [, sort, cart] = await stepsOf(id);
  const why = 'Sorting does nothing for problem_user (BUG-123)';
  const mark = await api(`/sessions/actions/${sort.id}`, { method: 'PUT', token: owner.token, body: { known_fault: { why } } });
  assert.equal(mark.status, 200, mark.text);
  assert.equal(mark.data.action.known_fault.why, why);
  const short = await api(`/sessions/actions/${cart.id}`, { method: 'PUT', token: owner.token, body: { known_fault: { why: 'bug' } } });
  assert.equal(short.status, 400, 'a fault of a few letters says nothing');
  assert.match(short.data.error, /at least \d+ characters/);

  // Each run is judged by the marks it was sent out with: a run's results as a worker would report them.
  const judged = async (statuses, said) => {
    const runId = await startRun(id);
    await jobOf(runId);
    assert.deepEqual((await query('SELECT expected_failure FROM runs WHERE id = $1', [runId])).rows[0].expected_failure, [{ at: [2], why }]);
    for (const [i, status] of statuses.entries()) await runService.addRunResult(runId, { sequence: i + 1, status, errorMessage: status === 'failed' ? 'It did not hold' : null });
    await runService.updateRunStatus(runId, said);
    return (await api(`/runs/${runId}`, { token: owner.token })).data.run;
  };
  const amber = await judged(['passed', 'failed', 'passed'], 'failed');
  assert.equal(amber.status, 'completed', 'only the marked step failed: the known fault');
  assert.deepEqual(amber.known_fault, { at: [2], why });
  const fixed = await judged(['passed', 'passed', 'passed'], 'completed');
  assert.equal(fixed.status, 'failed', 'the marked step passed: red, so the team hears it is fixed');
  assert.match(fixed.failure_reason, /^Step 2 passed\. If “Sorting does nothing for problem_user \(BUG-123\)” is fixed, remove the known issue from step 2/);
  assert.equal(fixed.known_fault, undefined);
  const other = await judged(['failed', 'failed', 'passed'], 'failed');
  assert.equal(other.status, 'failed', 'a step without the mark failed: red, as any run');
  assert.equal(other.known_fault, undefined);
  const warned = await judged(['passed', 'warned', 'passed'], 'completed');
  assert.equal(warned.status, 'failed', 'a warning is no failure: the fault did not show');

  // "This is fixed: remove the known fault (from all 2 steps)".
  assert.equal((await api(`/sessions/actions/${cart.id}`, { method: 'PUT', token: owner.token, body: { known_fault: { why } } })).status, 200);
  const removed = await api(`/sessions/actions/${sort.id}/remove-known-fault`, { method: 'POST', token: owner.token, body: { all: true } });
  assert.equal(removed.status, 200, removed.text);
  assert.deepEqual(removed.data.removed.sort(), [sort.id, cart.id].sort());
  assert.ok((await stepsOf(id)).every(s => s.known_fault == null));
  const plain = await startRun(id);
  await jobOf(plain);
  assert.equal((await query('SELECT expected_failure FROM runs WHERE id = $1', [plain])).rows[0].expected_failure, null, 'a run of a test without one keeps none and is judged as before');
});

test('a known fault and steps the test itself left out: a block that did not hold, an optional step that was not shown', async () => {
  const id = await newTest('Sort, then the banner', [open, step(2, 'click', '#sort'), step(3, 'click', '#banner'), step(4, 'click', '#cart')]);
  const [, sort, banner, cart] = await stepsOf(id);
  const why = 'Sorting does nothing for problem_user (BUG-123)';
  for (const s of [sort, banner, cart]) assert.equal((await api(`/sessions/actions/${s.id}`, { method: 'PUT', token: owner.token, body: { known_fault: { why } } })).status, 200);
  assert.equal((await api(`/sessions/actions/${cart.id}`, { method: 'PUT', token: owner.token, body: { only_if_shown: true } })).status, 200);
  const judged = async (results) => {
    const runId = await startRun(id);
    await jobOf(runId);
    for (const [i, r] of results.entries()) await runService.addRunResult(runId, { sequence: i + 1, ...r });
    await runService.updateRunStatus(runId, results.some(r => r.status === 'failed') ? 'failed' : 'completed');
    return (await api(`/runs/${runId}`, { token: owner.token })).data.run;
  };
  const ok = { status: 'passed' };
  const blockSkip = { status: 'skipped', errorMessage: 'Not run this time: the condition of its block did not hold', visualComparison: { kind: 'block', skipped: true } };
  // The day the fault is fixed, and the banner's block did not hold: red "passed", as the code's own runner says.
  const fixed = await judged([ok, ok, blockSkip, ok]);
  assert.equal(fixed.status, 'failed');
  assert.match(fixed.failure_reason, /^Steps 2 and 4 passed\. If “Sorting does nothing for problem_user \(BUG-123\)” is fixed, remove the known issue from them/);
  // An optional step that was not shown, said by the engine or by the step's own sentence: left out too.
  assert.match((await judged([ok, ok, ok, { status: 'skipped', errorMessage: 'Not shown, so this step was left out', visualComparison: null }])).failure_reason, /^Steps 2 and 3 passed\./);
  assert.match((await judged([ok, ok, { status: 'skipped', visualComparison: { notShown: { skipped: true } } }, ok])).failure_reason, /^Steps 2 and 4 passed\./);
  // A step that was skipped for any other reason was not checked: nothing is known about the fault.
  const guarded = await judged([ok, ok, { status: 'skipped', errorMessage: 'Not run: the step before it failed', visualComparison: { kind: 'guard', skipped: true, step: 2 } }, ok]);
  assert.equal(guarded.status, 'failed');
  assert.match(guarded.failure_reason, /^Step 3 was not checked in this run, so nothing is known about the known issue/);
  assert.match((await judged([ok, ok, { status: 'skipped', errorMessage: 'Not shown, so this step was left out' }, ok])).failure_reason, /^Step 3 was not checked/, 'step 3 is not optional: its sentence alone says nothing');
  // While the fault is there the run is amber, block or no block.
  const amber = await judged([ok, { status: 'failed', errorMessage: 'It did not hold' }, blockSkip, ok]);
  assert.equal(amber.status, 'completed');
  assert.deepEqual(amber.known_fault, { at: [2], why });
});

test('a copy of a test is as steady as the test: tried again as often, beside "Fail a step when the page…"', async () => {
  const id = await newTest('Flaky checkout', [open, step(2, 'click', '#cart')]);
  assert.equal((await api(`/sessions/${id}`, { method: 'PATCH', token: owner.token, body: { retries: 2, fail_when: { errorPage: true } } })).status, 200);
  const settingsOf = async (ids) => (await query('SELECT retries, fail_when FROM sessions WHERE id = ANY($1)', [ids])).rows;
  const both = { retries: 2, fail_when: { errorPage: true } };

  // The copies a person makes for each row of a dataset.
  const dataset = (await api('/datasets', { method: 'POST', token: owner.token, body: { name: `Buyers ${stamp}` } })).data.dataset;
  for (const identifier of ['anna', 'ben']) assert.equal((await api(`/datasets/${dataset.id}/rows`, { method: 'POST', token: owner.token, body: { identifier, values: {} } })).status, 201);
  const copies = await api(`/datasets/${dataset.id}/generate`, { method: 'POST', token: owner.token, body: { templateSessionId: id } });
  assert.equal(copies.data.count, 2, copies.text);
  assert.deepEqual(await settingsOf(copies.data.sessions.map(s => s.id)), [both, both]);

  // Its steps copied into a new test.
  const [, cart] = await stepsOf(id);
  const copied = await api(`/sessions/${id}/copy-steps`, { method: 'POST', token: owner.token, body: { actionIds: [cart.id], target: { mode: 'new', projectId, title: 'Checkout, copied' } } });
  assert.equal(copied.status, 201, copied.text);
  assert.deepEqual(await settingsOf([copied.data.session.id]), [both]);

  // Exported, and the file imported again.
  const out = await api('/export', { method: 'POST', token: owner.token, body: { sessionIds: [id] } });
  assert.equal(out.status, 200, out.text);
  const inFile = [...(out.data.bundle.projects || []).flatMap(p => p.sessions), ...(out.data.bundle.standaloneSessions || [])].find(t => t.sourceId === id);
  assert.equal(inFile.retries, 2);
  assert.deepEqual(inFile.failWhen, { errorPage: true });
  const back = await api('/import', { method: 'POST', token: owner.token, body: out.data.bundle });
  assert.equal(back.status, 200, back.text);
  const { rows: imported } = await query(`SELECT s.retries, s.fail_when FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND s.title = 'Flaky checkout' AND s.id <> $2`, [owner.org.id, id]);
  assert.deepEqual(imported, [both]);

  // A test that is not tried again: its copies are not either, and its file says nothing of it.
  const plain = await newTest('Steady checkout', [open, step(2, 'click', '#cart')]);
  const plainOut = await api('/export', { method: 'POST', token: owner.token, body: { sessionIds: [plain] } });
  const plainInFile = [...(plainOut.data.bundle.projects || []).flatMap(p => p.sessions), ...(plainOut.data.bundle.standaloneSessions || [])].find(t => t.sourceId === plain);
  assert.equal('retries' in plainInFile, false);
  const [, plainCart] = await stepsOf(plain);
  const plainCopy = await api(`/sessions/${plain}/copy-steps`, { method: 'POST', token: owner.token, body: { actionIds: [plainCart.id], target: { mode: 'new', projectId, title: 'Steady, copied' } } });
  assert.deepEqual(await settingsOf([plainCopy.data.session.id]), [{ retries: 0, fail_when: null }]);
});

test('typing over what a field holds: only a typed fill takes it, and the run\'s job step carries it', async () => {
  const id = await newTest('Change the name', [open, step(2, 'fill', '#name', { value: 'Janet', inputType: 'text', typed: true }), step(3, 'fill', '#q', { value: 'shoes', inputType: 'text' })]);
  const [, typed, plain] = await stepsOf(id);
  assert.equal(typed.typed, true);
  assert.equal(typed.typed_over, false, 'a step of today empties the field first');
  const over = await api(`/sessions/actions/${typed.id}`, { method: 'PUT', token: owner.token, body: { typed_over: true } });
  assert.equal(over.status, 200, over.text);
  assert.equal(over.data.action.typed_over, true);
  assert.equal((await api(`/sessions/actions/${plain.id}`, { method: 'PUT', token: owner.token, body: { typed_over: true } })).data.action.typed_over, false, 'a fill entered in one go is never typed over');
  const steps = (await jobOf(await startRun(id))).payload.actions;
  assert.equal(steps[1].typed_over, true);
  assert.notEqual(steps[2].typed_over, true);
  // "Enter the text in one go" takes the mark away with the typing.
  assert.equal((await api(`/sessions/actions/${typed.id}`, { method: 'PUT', token: owner.token, body: { typed: false } })).data.action.typed_over, false);
});

// A step brought over from code that types over the field says so in the code's own words
// (code.how.existing; its typed_over stays false), and the engine obeys them. The test page's switch
// once changed nothing on such a step: the word stayed, and the step went on typing over the field.
test('typing over on a step from code: "Empty the field before typing" and "Enter the text in one go" take the code\'s word away too', async () => {
  const id = await newTest('Change the name, from code', [open, ...[2, 3, 4, 5, 6].map(n => step(n, 'fill', `#f${n}`, { value: 'Maria', typed: true }))]);
  const [, a, b, c, d, recorded] = await stepsOf(id);
  // As the import writes it (lib/codeImport/compile.js): typed, the word in `code.how`, the mark false.
  const said = (css, how) => ({ locator: { css }, key: 'k', shown: `locator("${css}")`, src: ['tests/name.spec.ts:7'], how });
  const put = (step, code) => query('UPDATE actions SET code = $2, locator_value_1 = NULL WHERE id = $1', [step.id, JSON.stringify(code)]);
  await put(a, said('#name', { existing: 'typedOver' }));
  await put(b, said('#born', { existing: 'typedOver', dateKeys: true }));
  await put(c, said('#city', { existing: 'typedOver' }));
  await put(d, said('.row input', { existing: 'typedOver' }));
  const change = async (step, body) => { const r = await api(`/sessions/actions/${step.id}`, { method: 'PUT', token: owner.token, body }); assert.equal(r.status, 200, r.text); return r.data.action; };

  // "Empty the field before typing": the word goes, everything else the code said stays.
  const emptied = await change(a, { typed_over: false });
  assert.deepEqual(emptied.code, { locator: { css: '#name' }, key: 'k', shown: 'locator("#name")', src: ['tests/name.spec.ts:7'] });
  assert.deepEqual([emptied.typed, emptied.typed_over], [true, false]);
  // The keys of a date into a date field are another word of the code: kept.
  assert.deepEqual((await change(b, { typed_over: false })).code.how, { dateKeys: true });
  // "Enter the text in one go" takes it away as it takes the mark away, so "Type it key by key" afterwards empties the field first.
  const oneGo = await change(c, { typed: false });
  assert.deepEqual([oneGo.typed, oneGo.code.how], [false, undefined]);
  assert.deepEqual((await change(c, { typed: true })).code.how, undefined);
  // Together with "which one" of several (the same change of the step's code), nothing is lost of either.
  const second = await change(d, { which: 2, typed_over: false });
  assert.deepEqual([second.code.locator, second.code.how], [{ css: '.row input', nth: 2 }, undefined]);
  // Any other change leaves the word alone, and so does turning the mark ON.
  await put(a, said('#name', { existing: 'typedOver' }));
  assert.deepEqual((await change(a, { value: 'Janet' })).code.how, { existing: 'typedOver' });
  assert.deepEqual((await change(a, { typed_over: true })).code.how, { existing: 'typedOver' });
  // A recorded step has no code, before and after.
  assert.deepEqual([(await change(recorded, { typed_over: true })).code, (await change(recorded, { typed_over: false })).code], [null, null]);

  // What a run is sent: the step that was told to empty the field first no longer says "over" in any way.
  await change(a, { typed_over: false });
  const steps = (await jobOf(await startRun(id))).payload.actions;
  assert.deepEqual([steps[1].typed, steps[1].typed_over === true, steps[1].code?.how?.existing], [true, false, undefined]);
});

test('"Turn this step off": kept on the step, carried by the run\'s job, by a copy and by the file, needs the app that knows it, and comes off again', async () => {
  const id = await newTest('Checkout, one step off', [open, step(2, 'click', '#cart'), step(3, 'click', '#pay')]);
  const [, cart, pay] = await stepsOf(id);
  assert.equal(cart.turned_off, false, 'a step of today runs as before');
  const off = await api(`/sessions/actions/${cart.id}`, { method: 'PUT', token: owner.token, body: { turned_off: true } });
  assert.equal(off.status, 200, off.text);
  assert.equal(off.data.action.turned_off, true);
  assert.equal((await stepsOf(id))[1].turned_off, true);
  const job = await jobOf(await startRun(id));
  assert.deepEqual(job.payload.actions.map(a => a.turned_off === true), [false, true, false]);
  assert.equal(job.payload.minApp, '1.1.41', 'an app from before would run the step');
  // A copy of the step and the test's file keep it.
  const copy = await api(`/sessions/${id}/copy-steps`, { method: 'POST', token: owner.token, body: { actionIds: [cart.id, pay.id], target: { mode: 'new', projectId, title: 'One step off, copied' } } });
  assert.deepEqual((await stepsOf(copy.data.session.id)).map(a => a.turned_off), [true, false]);
  const out = await api('/export', { method: 'POST', token: owner.token, body: { sessionIds: [id] } });
  const inFile = [...(out.data.bundle.projects || []).flatMap(p => p.sessions), ...(out.data.bundle.standaloneSessions || [])].find(t => t.sourceId === id);
  assert.deepEqual(inFile.actions.map(a => a.turnedOff === true), [false, true, false]);
  // Switched on again.
  assert.equal((await api(`/sessions/actions/${cart.id}`, { method: 'PUT', token: owner.token, body: { turned_off: false } })).data.action.turned_off, false);
  assert.equal((await jobOf(await startRun(id))).payload.minApp ?? null, null);
});

test('of what kind a step\'s thing is: saved, sent with the run, tied to the recorded one and untied, exported and imported', async () => {
  const of = "//button[@aria-label='Open details for The Lindenhof']";
  const byKind = { of, selectors: ["//button[starts-with(@aria-label, 'Open details for ')]"], where: [{ at: 1, fromEnd: 0, lists: 1 }], up: 3, names: ['The Lindenhof'], name: 'The Lindenhof', reads: { from: 'aria-label', start: 'Open details for ', end: '' }, nameAt: [0, 0] };
  const id = await newTest('Opens a hotel', [open, { ...step(2, 'click', of, {}), locatorType: 'xpath', byKind: { ...byKind, evil: '<script>' } }, step(3, 'click', '#cart')]);
  const [, hotel, cart] = await stepsOf(id);
  assert.deepEqual(hotel.by_kind, byKind, 'what no engine reads is not kept');
  assert.equal(cart.by_kind, null);

  const sent = async () => (await jobOf(await startRun(id))).payload.actions.find(a => a.locator_value_1 === of).by_kind;
  assert.deepEqual(await sent(), byKind);
  const tie = async (step_, on) => { const r = await api(`/sessions/actions/${step_.id}`, { method: 'PUT', token: owner.token, body: { only_this_one: on } }); assert.equal(r.status, 200, r.text); return r.data.action.by_kind; };
  assert.deepEqual(await tie(hotel, true), { ...byKind, only: true });
  assert.equal((await sent()).only, true, 'the run is told');
  assert.deepEqual(await tie(hotel, false), byKind);
  assert.equal(await tie(cart, true), null, 'a step without a kind has nothing to tie');
  // Pointed at something else: the old thing's kind goes, unless the step is tied to one item (it then takes only what it is pointed at).
  const point = async (at) => (await api(`/sessions/actions/${hotel.id}`, { method: 'PUT', token: owner.token, body: { locator_value_1: at } })).data.action.by_kind;
  assert.deepEqual(await point(of), byKind, 'saved again with the same selector: it stays');
  await tie(hotel, true); assert.equal((await point('#other')).only, true);
  await tie(hotel, false); assert.equal(await point('#third'), null);
  await query('UPDATE actions SET locator_value_1 = $2, by_kind = $3 WHERE id = $1', [hotel.id, of, JSON.stringify(byKind)]);

  const out = await api('/export', { method: 'POST', token: owner.token, body: { projectIds: [projectId] } });
  assert.equal(out.status, 200, out.text);
  const steps = out.data.bundle.projects[0].sessions.find(x => x.title === 'Opens a hotel').actions;
  assert.deepEqual(steps.find(a => a.byKind).byKind, byKind);
  const back = await api('/import', { method: 'POST', token: owner.token, body: out.data.bundle });
  assert.equal(back.status, 200, back.text);
  const { rows } = await query(`SELECT a.by_kind FROM actions a JOIN sessions s ON s.id = a.session_id WHERE s.title LIKE 'Opens a hotel%' AND s.id <> $1 AND a.by_kind IS NOT NULL`, [id]);
  assert.ok(rows.length >= 1 && rows.every(r => JSON.stringify(Object.keys(r.by_kind).sort()) === JSON.stringify(Object.keys(byKind).sort())), 'the imported test has it as well');
});

test('"Use only selector 1": the run is sent that one alone, the step keeps the others, and copies carry it', async () => {
  const of = "//a[@class='name']//div";
  const byKind = { of, selectors: ['//h2//div'], where: [{ at: 0, fromEnd: 0, lists: 1 }], up: 0, names: ['The Lindenhof'], name: 'The Lindenhof' };
  const id = await newTest('Sticks to one', [open, { ...step(2, 'click', of, {}), locatorType: 'xpath', locatorValues: [of, '#second', '/html/body/p[1]'], byKind }]);
  const [, name] = await stepsOf(id);
  assert.equal(name.first_selector_only, false, 'a step of today runs as before');
  const sent = async (test_) => (await jobOf(await startRun(test_))).payload.actions.find(a => a.locator_value_1 === of);
  assert.equal((await sent(id)).locator_value_2, '#second');
  const put = async (on) => { const r = await api(`/sessions/actions/${name.id}`, { method: 'PUT', token: owner.token, body: { first_selector_only: on } }); assert.equal(r.status, 200, r.text); return r.data.action; };
  const now = await put(true);
  assert.deepEqual([now.first_selector_only, now.locator_value_2, now.by_kind.of], [true, '#second', of], 'nothing is lost');
  const alone = await sent(id);
  assert.deepEqual([alone.first_selector_only, alone.locator_value_2, alone.locator_value_3, alone.by_kind], [true, null, null, null]);

  const copy = await api(`/sessions/${id}/copy-steps`, { method: 'POST', token: owner.token, body: { actionIds: [name.id], target: { mode: 'new', projectId, title: 'Sticks as well' } } });
  assert.equal((await stepsOf(copy.data.session.id))[0].first_selector_only, true, 'a copy of the step');
  const out = await api('/export', { method: 'POST', token: owner.token, body: { projectIds: [projectId] } });
  assert.equal(out.data.bundle.projects[0].sessions.find(x => x.title === 'Sticks to one').actions[1].firstSelectorOnly, true);
  assert.equal((await api('/import', { method: 'POST', token: owner.token, body: out.data.bundle })).status, 200);
  const { rows } = await query("SELECT a.first_selector_only FROM actions a JOIN sessions s ON s.id = a.session_id WHERE s.title LIKE 'Sticks to one%' AND s.id <> $1 AND a.locator_value_1 = $2", [id, of]);
  assert.ok(rows.length >= 1 && rows.every(r => r.first_selector_only === true), 'the imported test');

  await put(false);
  assert.deepEqual([(await sent(id)).locator_value_2, (await sent(id)).by_kind.of], ['#second', of], 'off again: everything is tried');
});

test('a remembered value renamed on the test page: the later steps that use it follow, in this test only', async () => {
  const { rows: [{ id }] } = await query(`INSERT INTO sessions (title, project_id, status) VALUES ('Renamed', $1, 'completed') RETURNING id`, [projectId]);
  const put = (seq, type, value) => query('INSERT INTO actions (session_id, sequence, action_type, value) VALUES ($1, $2, $3, $4) RETURNING id', [id, seq, type, value]).then(r => r.rows[0].id);
  const kept = await put(1, 'remember', JSON.stringify({ name: 'HEIGHT', from: 'size', size: 'height' }));
  const text = await put(2, 'assert-text-visible', 'It is {{HEIGHT}} high');
  const plain = await put(3, 'assert-text-visible', 'HEIGHT');
  const value = JSON.stringify({ name: 'POPH', from: 'size', size: 'height' });
  const saved = await api(`/sessions/actions/${kept}`, { method: 'PUT', token: owner.token, body: { value, renameUses: true } });
  assert.equal(saved.status, 200, saved.text);
  assert.deepEqual([saved.data.alsoChanged, saved.data.action.value], [[text], value]);
  const { rows } = await query('SELECT id, value FROM actions WHERE session_id = $1 ORDER BY sequence', [id]);
  assert.deepEqual(rows.map(r => r.value), [value, 'It is {{POPH}} high', 'HEIGHT']);
  const refused = await api(`/sessions/actions/${plain}`, { method: 'PUT', token: owner.token, body: { value, renameUses: true } });
  assert.equal(refused.status, 400, refused.text);
});
