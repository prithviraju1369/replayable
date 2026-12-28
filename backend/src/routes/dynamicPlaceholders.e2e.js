// Dynamic placeholders (routes/dynamicPlaceholders.js), end to end against the real database and the
// app in this process: the API as the dashboard uses it, who may read and change them, and a run of a
// test that writes {{CHECK_IN}} gets the workspace's value, made once and kept with the run's values;
// a run of a test whose placeholder was deleted is refused before it starts.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { app } from '../app.js';
import { query, closePool } from '../db/connection.js';
import * as jobs from '../services/jobService.js';
import { formatDate, dayIn, addToDay } from '../lib/placeholderFormat.js';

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
  const { rows: orgs } = await query('SELECT DISTINCT org_id FROM memberships WHERE user_id = ANY($1)', [ids]);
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
async function person(name, into = null, role = 'member') {
  const email = `e2e-placeholders-${name}-${stamp}@example.test`; emails.push(email);
  const reg = await api('/auth/register', { method: 'POST', body: { email, password: 'a strong password', orgName: `${name} ${stamp}`, name } });
  assert.equal(reg.status, 201, reg.text);
  const { rows: [m] } = await query('SELECT m.org_id, u.id FROM memberships m JOIN users u ON u.id = m.user_id WHERE u.email = $1', [email]);
  if (!into) return { token: reg.data.token, orgId: m.org_id, userId: m.id };
  await query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [into.orgId, m.id, role]);
  const sw = await api('/auth/switch-org', { method: 'POST', token: reg.data.token, body: { orgId: into.orgId } });
  assert.equal(sw.status, 200, sw.text);
  return { token: sw.data.token, orgId: into.orgId, userId: m.id };
}
async function keyOf(owner, kind) {
  const made = await api('/orgs/current/api-keys', { method: 'POST', token: owner.token, body: { name: `${kind} ${stamp}`, kind } });
  assert.equal(made.status, 201, made.text);
  return made.data.token || made.data.key || made.data.apiKey?.token;
}

const owner = await person('owner');

const member = await person('member', owner, 'member');
const viewer = await person('viewer', owner, 'viewer');
const other = await person('other');
const pool = await jobs.registerWorker({ orgId: null, kind: 'hosted', name: `pool-${stamp}` }); pools.push(pool.id);

const CHECK_IN = { name: 'CHECK_IN', kind: 'date', config: { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D' }, description: 'The first night' };
// What CHECK_IN is now in New York (the run has no environment, so the browsers' default zone).
const expected = (amount = 0) => formatDate(addToDay(dayIn('America/New_York'), amount, 'day'), 'ddd, MMM D');

test('create, list, change, preview: the contract the page is built on', async () => {
  const made = await api('/dynamic-placeholders', { method: 'POST', token: member.token, body: CHECK_IN });
  assert.equal(made.status, 201, made.text);
  const p = made.data.placeholder;
  assert.deepEqual(Object.keys(p).sort(), ['config', 'createdAt', 'description', 'example', 'id', 'kind', 'name', 'updatedAt']);
  assert.deepEqual(p.config, { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D', timezone: null, language: 'en', then: null });
  assert.equal(p.example, expected());

  const listed = await api('/dynamic-placeholders', { token: viewer.token });
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(listed.data.placeholders.map(x => x.name), ['CHECK_IN']);
  assert.ok(listed.data.builtIn.some(b => b.name === 'TODAY' && /^\d{4}-\d{2}-\d{2}$/.test(b.example)));
  for (const name of ['TODAY_PLUS_n_DAYS', 'RANDOM_NUMBER_a_TO_b', 'RANDOM_LETTERS_n']) assert.ok(listed.data.builtIn.some(b => b.name === name && b.label && b.example && b.hint), name);
  assert.equal(listed.data.datePresets.length, 13);
  assert.ok(listed.data.datePresets.every(d => d.format && d.label && d.example));
  assert.ok(listed.data.datePresets.some(d => d.format === 'h:mm A' && /^\d{1,2}:\d{2} (AM|PM)$/.test(d.example)));
  // The lists the page's choices come from.
  assert.equal(listed.data.kinds.length, 28);
  assert.ok(listed.data.kinds.every(k => k.kind && ['dates', 'people', 'values', 'payments', 'text'].includes(k.group) && k.label));
  assert.deepEqual(listed.data.languages.map(l => l.code), ['en', 'de', 'fr', 'es', 'it', 'nl', 'pt', 'ja']);
  assert.deepEqual(listed.data.countries.map(c => c.code), ['US', 'GB', 'IN', 'DE', 'FR', 'CA', 'AU']);
  assert.deepEqual(listed.data.currencies.map(c => c.code), ['USD', 'EUR', 'GBP', 'INR', 'JPY', 'AUD', 'CAD']);
  assert.ok(listed.data.amountLanguages.some(l => l.code === 'en-IN'));

  assert.deepEqual(Object.fromEntries(Object.entries((await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: CHECK_IN })).data).filter(([k]) => k !== 'error')), { ok: false, code: 'NAME_TAKEN' });
  assert.equal((await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: CHECK_IN })).status, 409);
  const builtIn = await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: { ...CHECK_IN, name: 'TODAY' } });
  assert.equal(builtIn.status, 400);
  assert.equal(builtIn.data.code, 'INVALID');
  assert.match(builtIn.data.error, /TODAY is a value Replayable already makes/);
  const bad = await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: { name: 'ROOM', kind: 'random_number', config: { min: 9, max: 1 } } });
  assert.deepEqual([bad.status, bad.data.code], [400, 'INVALID']);

  const changed = await api(`/dynamic-placeholders/${p.id}`, { method: 'PUT', token: member.token, body: { config: { offset: { amount: 1, unit: 'day' }, format: 'ddd, MMM D' } } });
  assert.equal(changed.status, 200, changed.text);
  assert.equal(changed.data.placeholder.example, expected(1));
  assert.equal(changed.data.placeholder.description, 'The first night');
  const back = await api(`/dynamic-placeholders/${p.id}`, { method: 'PUT', token: owner.token, body: { config: CHECK_IN.config } });
  assert.equal(back.data.placeholder.example, expected());
  assert.equal((await api(`/dynamic-placeholders/${p.id}`, { method: 'PUT', token: owner.token, body: { kind: 'timestamp' } })).data.code, 'INVALID');

  const preview = await api('/dynamic-placeholders/preview', { method: 'POST', token: member.token, body: { kind: 'date', config: { offset: { amount: 1, unit: 'day' }, format: '[Out] ddd, MMM D' } } });
  assert.deepEqual(preview.data, { ok: true, example: `Out ${expected(1)}` });
  assert.equal((await api('/dynamic-placeholders/preview', { method: 'POST', token: member.token, body: { kind: 'date', config: { format: 'foo' } } })).status, 400);
  // Every new kind and option has a preview.
  const previewOf = async (kind, config) => { const r = await api('/dynamic-placeholders/preview', { method: 'POST', token: member.token, body: { kind, config } }); assert.equal(r.status, 200, `${kind} ${r.text}`); return r.data.example; };
  assert.match(await previewOf('date', { format: 'dddd HH:mm', language: 'de', then: 'round_up_15m', offset: { amount: 2, unit: 'working_day' } }), /^(Montag|Dienstag|Mittwoch|Donnerstag|Freitag) \d{2}:(00|15|30|45)$/);
  assert.match(await previewOf('phone', { country: 'GB' }), /^07700 900\d{3}$/);
  assert.match(await previewOf('uuid', {}), /^[0-9a-f-]{36}$/);
  assert.equal(await previewOf('amount', { min: 123456, max: 123456, currency: 'INR', language: 'en-IN' }), '₹1,23,456.00');
  assert.equal([...await previewOf('text', { mode: 'characters', count: 40, style: 'emoji' })].length, 40);
  assert.equal((await previewOf('password', { length: 20 })).length, 20);
  assert.equal(await previewOf('one_of', { values: ['only'] }), 'only');
  assert.equal(await previewOf('counter', { start: 7, padding: 3 }), '007');
  assert.equal(await previewOf('test_card', { brand: 'visa', outcome: 'declined' }), '4000 0000 0000 0002');
  assert.match(await previewOf('iban', { country: 'NL' }), /^NL\d{2} ABNA( \d{4}){2} \d{2}$/);
  assert.equal(await previewOf('template', { text: 'In {{CHECK_IN}}, {{NOT_YET}}' }), `In ${expected()}, {{NOT_YET}}`);
  const card = await api('/dynamic-placeholders/preview', { method: 'POST', token: member.token, body: { kind: 'test_card', config: { brand: 'amex', outcome: 'declined' } } });
  assert.deepEqual([card.status, card.data.code], [400, 'INVALID']);
  // Nothing was kept by a preview.
  assert.equal((await api('/dynamic-placeholders', { token: owner.token })).data.placeholders.length, 1);

  const { rows } = await query(`SELECT action FROM audit_events WHERE org_id = $1 AND action LIKE 'placeholder.%' ORDER BY created_at`, [owner.orgId]);
  assert.deepEqual(rows.map(r => r.action), ['placeholder.created', 'placeholder.changed', 'placeholder.changed']);
});

test('another workspace\'s id is not found; a viewer reads and changes nothing; keys as their kind allows', async () => {
  const { data: { placeholders: [p] } } = await api('/dynamic-placeholders', { token: owner.token });
  for (const [method, body] of [['PUT', { description: 'mine now' }], ['DELETE', undefined]]) {
    assert.equal((await api(`/dynamic-placeholders/${p.id}`, { method, token: other.token, body })).status, 404, method);
  }
  assert.deepEqual((await api('/dynamic-placeholders', { token: other.token })).data.placeholders, []);
  // The other workspace may have its own of the same name.
  assert.equal((await api('/dynamic-placeholders', { method: 'POST', token: other.token, body: CHECK_IN })).status, 201);

  for (const [method, path, body] of [['POST', '/dynamic-placeholders', { ...CHECK_IN, name: 'BY_VIEWER' }], ['PUT', `/dynamic-placeholders/${p.id}`, { description: 'x' }], ['DELETE', `/dynamic-placeholders/${p.id}`], ['POST', '/dynamic-placeholders/preview', { kind: 'timestamp', config: {} }]]) {
    const r = await api(path, { method, token: viewer.token, body });
    assert.deepEqual([r.status, r.data.code], [403, 'VIEW_ONLY'], `${method} ${path}`);
  }

  const worker = await keyOf(owner, 'worker');
  assert.equal((await api('/dynamic-placeholders', { token: worker })).status, 403);
  assert.equal((await api('/dynamic-placeholders', { method: 'POST', token: worker, body: { ...CHECK_IN, name: 'BY_WORKER' } })).status, 403);
  const ci = await keyOf(owner, 'ci');
  assert.equal((await api('/dynamic-placeholders', { token: ci })).status, 200);
  assert.equal((await api('/dynamic-placeholders', { method: 'POST', token: ci, body: { ...CHECK_IN, name: 'BY_CI' } })).status, 403);
  assert.equal((await api(`/dynamic-placeholders/${p.id}`, { method: 'DELETE', token: ci })).status, 403);
  const org = await keyOf(owner, 'org');
  const byKey = await api('/dynamic-placeholders', { method: 'POST', token: org, body: { name: 'BY_KEY', kind: 'unique_text', config: { length: 10 } } });
  assert.equal(byKey.status, 201, byKey.text);
  assert.match(byKey.data.placeholder.example, /^[a-z][a-z0-9]{9}$/);
  assert.deepEqual((await api(`/dynamic-placeholders/${byKey.data.placeholder.id}`, { method: 'DELETE', token: org })).data, { ok: true, usedBy: 0 });
});

const step = (sequence, actionType, value, locator = '#x') => ({ sequence, actionType, url: 'https://hotel.example.com/book', locatorType: 'css', locatorValues: [locator], inputType: 'text', value, visualCheckData: null, capturedAt: Date.now() + sequence });
async function newTest(token, projectId, title, actions) {
  const id = (await api('/sessions', { method: 'POST', token, body: { projectId, title, metadata: { url: 'https://hotel.example.com/' } } })).data.session.id;
  assert.equal((await api(`/sessions/${id}/actions`, { method: 'PUT', token, body: { actions } })).status, 200);
  await api(`/sessions/${id}/complete`, { method: 'PUT', token, body: {} });
  return id;
}
async function jobOf(runId) {
  let job = null;
  for (let i = 0; i < 100 && !job; i++) { job = await jobs.getJobForRun(runId); if (!job) await new Promise(r => setTimeout(r, 50)); }
  return job;
}

test('a run of a test that writes {{CHECK_IN}} gets the workspace\'s value, once, kept with the run', async () => {
  const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Hotel' } })).data.project.id;
  const book = [
    { sequence: 1, actionType: 'navigate', url: 'https://hotel.example.com/book', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
    step(2, 'fill', '{{CHECK_IN}}', '#check-in'),
    step(3, 'fill', '{{CHECK_IN}} - {{TOMORROW}}', '#dates'),
  ];
  const testId = await newTest(owner.token, projectId, 'Book a night', book);

  const queued = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(queued.status, 201, queued.text);
  const job = await jobOf(queued.data.run.id);
  assert.ok(job, 'queued');
  assert.equal(job.payload.variables.CHECK_IN, expected());
  const run = (await api(`/runs/${queued.data.run.id}`, { token: owner.token })).data.run;
  assert.deepEqual(run.made.shown, { CHECK_IN: expected(), TOMORROW: job.payload.variables.TOMORROW });

  // In the person's own browser: the steps are handed filled, the same value in both.
  const inBrowser = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { execution: 'browser', triggeredBy: 'extension', timezone: 'America/New_York' } });
  assert.equal(inBrowser.status, 201, inBrowser.text);
  const steps = inBrowser.data.job.actions;
  assert.equal(steps[1].value, expected());
  assert.ok(steps[2].value.startsWith(`${expected()} - `));
  assert.equal((await api(`/runs/${inBrowser.data.run.id}`, { token: owner.token })).data.run.made.shown.CHECK_IN, expected());

  // The environment's value of the same name wins.
  const env = (await api('/environments', { method: 'POST', token: owner.token, body: { name: `hotel-${stamp}` } })).data.environment;
  assert.equal((await api(`/environments/${env.id}/variables/CHECK_IN`, { method: 'PUT', token: owner.token, body: { value: 'Fri, Jan 1' } })).status, 200);
  const withEnv = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { environmentId: env.id } });
  assert.equal(withEnv.status, 201, withEnv.text);
  assert.equal((await jobOf(withEnv.data.run.id)).payload.variables.CHECK_IN, 'Fri, Jan 1');
});

test('a run with a time, a day rule, a name, a template, a counter and one of a list: each made once and kept with the run; the counter goes on', async () => {
  const make = async (body) => { const r = await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body }); assert.equal(r.status, 201, r.text); return r.data.placeholder; };
  await make({ name: 'SLOT', kind: 'date', config: { offset: { amount: 2, unit: 'hour' }, format: 'ddd h:mm A', then: 'round_up_30m', timezone: 'Asia/Kolkata' } });
  await make({ name: 'PAY_DAY', kind: 'date', config: { format: 'YYYY-MM-DD', then: 'end_of_month', timezone: 'UTC' } });
  await make({ name: 'GUEST', kind: 'full_name', config: { country: 'IN' } });
  await make({ name: 'ROOM_TYPE', kind: 'one_of', config: { values: ['Standard', 'Deluxe', 'Suite'] } });
  const counter = await make({ name: 'BOOKING_NO', kind: 'counter', config: { start: 41, step: 2, padding: 5 } });
  assert.equal(counter.example, '00041', 'the next number');
  const note = await make({ name: 'NOTE', kind: 'template', config: { text: '{{BOOKING_NO}}/{{GUEST}}/{{ROOM_TYPE}}/{{TODAY}}' } });
  assert.match(note.example, /^00041\/.+ .+\/(Standard|Deluxe|Suite)\/\d{4}-\d{2}-\d{2}$/);
  // A template that would use itself, directly or through another, is refused naming the names.
  const self = await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: { name: 'LOOP_A', kind: 'template', config: { text: '{{LOOP_A}}' } } });
  assert.deepEqual([self.status, self.data.code], [400, 'INVALID']);
  assert.match(self.data.error, /LOOP_A uses itself/);
  await make({ name: 'LOOP_B', kind: 'template', config: { text: '{{LOOP_C}}' } });
  const circle = await api('/dynamic-placeholders', { method: 'POST', token: owner.token, body: { name: 'LOOP_C', kind: 'template', config: { text: 'x {{LOOP_B}}' } } });
  assert.equal(circle.status, 400);
  assert.match(circle.data.error, /LOOP_C uses LOOP_B, LOOP_B uses LOOP_C|LOOP_B uses LOOP_C, LOOP_C uses LOOP_B/);

  const projectId = (await api('/projects', { method: 'POST', token: owner.token, body: { name: 'Hotel two' } })).data.project.id;
  const testId = await newTest(owner.token, projectId, 'Book a slot', [
    { sequence: 1, actionType: 'navigate', url: 'https://hotel.example.com/book', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
    step(2, 'fill', '{{SLOT}}', '#slot'),
    step(3, 'fill', '{{GUEST}}', '#guest'),
    step(4, 'fill', '{{NOTE}}', '#note'),
    step(5, 'fill', '{{PAY_DAY}} {{ROOM_TYPE}}', '#pay'),
  ]);
  const first = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(first.status, 201, first.text);
  const v = (await jobOf(first.data.run.id)).payload.variables;
  assert.match(v.SLOT, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}:(00|30) (AM|PM)$/);
  const lastDay = (() => { const n = new Date(); return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 0)).toISOString().slice(0, 10); })();
  assert.equal(v.PAY_DAY, lastDay);
  assert.match(v.GUEST, /^\S+ \S.*$/);
  assert.ok(['Standard', 'Deluxe', 'Suite'].includes(v.ROOM_TYPE));
  // The template holds the same values as the steps get, and the counter's first number.
  assert.match(v.NOTE, new RegExp(`^00041/${v.GUEST}/${v.ROOM_TYPE}/\\d{4}-\\d{2}-\\d{2}$`));
  const run = (await api(`/runs/${first.data.run.id}`, { token: owner.token })).data.run;
  for (const name of ['SLOT', 'PAY_DAY', 'GUEST', 'NOTE', 'ROOM_TYPE']) assert.equal(run.made.shown[name], v[name], name);

  // The next run takes the next number; the list shows the one after.
  const second = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(second.status, 201, second.text);
  assert.match((await jobOf(second.data.run.id)).payload.variables.NOTE, /^00043\//);
  const listed = (await api('/dynamic-placeholders', { token: owner.token })).data.placeholders;
  assert.equal(listed.find(p => p.name === 'BOOKING_NO').example, '00045');
  // A run that is refused takes no number: before it is prepared, and after (a browser run that would carry a secret or cannot do a step).
  const { rows: [{ n: runsBefore }] } = await query('SELECT count(*)::int AS n FROM runs WHERE session_id = $1', [testId]);
  const refused = await api(`/sessions/${testId}/run`, { method: 'POST', token: owner.token, body: { matrixId: '00000000-0000-4000-8000-000000000000', matrixIndex: 0, targets: [{ browser: 'chrome' }] } });
  assert.ok(refused.status >= 400, refused.text);
  assert.equal((await query('SELECT count(*)::int AS n FROM runs WHERE session_id = $1', [testId])).rows[0].n, runsBefore);
  assert.equal((await api('/dynamic-placeholders', { token: owner.token })).data.placeholders.find(x => x.name === 'BOOKING_NO').example, '00045');

  // A new start starts it again; a change of padding alone does not.
  assert.equal((await api(`/dynamic-placeholders/${counter.id}`, { method: 'PUT', token: owner.token, body: { config: { start: 41, step: 2, padding: 3 } } })).data.placeholder.example, '045');
  assert.equal((await api(`/dynamic-placeholders/${counter.id}`, { method: 'PUT', token: owner.token, body: { config: { start: 900, step: 2, padding: 3 } } })).data.placeholder.example, '900');
});

test('a deleted placeholder: the answer counts the tests that still write it, and their runs are refused before they start', async () => {
  const { data: { placeholders } } = await api('/dynamic-placeholders', { token: owner.token });
  const p = placeholders.find(x => x.name === 'CHECK_IN');
  const gone = await api(`/dynamic-placeholders/${p.id}`, { method: 'DELETE', token: member.token });
  assert.deepEqual(gone.data, { ok: true, usedBy: 1 });
  assert.equal((await api(`/dynamic-placeholders/${p.id}`, { method: 'DELETE', token: owner.token })).status, 404);
  const { rows: [t] } = await query(`SELECT s.id FROM sessions s JOIN projects pr ON pr.id = s.project_id WHERE pr.org_id = $1 AND s.title = 'Book a night'`, [owner.orgId]);
  const { rows: [{ n: before }] } = await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = $1', [t.id]);
  const refused = await api(`/sessions/${t.id}/run`, { method: 'POST', token: owner.token, body: {} });
  assert.equal(refused.status, 422, refused.text);
  assert.equal(refused.data.code, 'VARIABLES_UNRESOLVED');
  assert.match(refused.data.error, /CHECK_IN \(steps 2, 3\) has no value for this run/);
  const { rows: [{ n: afterwards }] } = await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = $1', [t.id]);
  assert.equal(afterwards, before, 'no run was made');
  const { rows } = await query(`SELECT details FROM audit_events WHERE org_id = $1 AND action = 'placeholder.deleted' AND target_name = 'CHECK_IN'`, [owner.orgId]);
  assert.deepEqual(rows.map(r => r.details), [{ usedBy: 1 }]);
});
