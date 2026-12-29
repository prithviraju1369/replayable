// "Run in this browser": a run created with execution 'browser' is not queued for a
// worker; the response carries the steps (variables resolved) for the extension to replay,
// and the extension reports results through the ordinary results/status endpoints.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const BASE = `http://localhost:${process.env.BACKEND_PORT || 5000}/api`;
const AUTH = { Authorization: `Bearer ${process.env.QA_CI_KEY}` };

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, { method, headers: { 'Content-Type': 'application/json', ...AUTH }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}

let projectId, sessionId, environmentId;

before(async () => {
  projectId = (await api('POST', '/projects', { name: `Browser run ${Date.now()}` })).data.project.id;
  const env = await api('POST', '/environments', { name: `staging-${Date.now()}` });
  environmentId = env.data.environment?.id;
  if (environmentId) await api('PUT', `/environments/${environmentId}/variables/BASE_URL`, { value: 'https://staging.shop.test', isSecret: false });
  const session = await api('POST', '/sessions', { projectId, title: 'checkout', metadata: { url: 'https://shop.test' } });
  sessionId = session.data.session.id;
  await api('PUT', `/sessions/${sessionId}/actions`, { actions: [
    { sequence: 1, actionType: 'navigate', url: '{{BASE_URL}}/cart', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
    { sequence: 2, actionType: 'click', url: '{{BASE_URL}}/cart', locatorType: 'css', locatorValues: ['#buy'], inputType: 'button', value: null, visualCheckData: null, capturedAt: Date.now() + 1 },
  ] });
  await api('PUT', `/sessions/${sessionId}/complete`, {});
});

after(async () => {
  await api('DELETE', `/projects/${projectId}`);
  if (environmentId) await api('DELETE', `/environments/${environmentId}`);
});

test('execution browser returns the steps instead of queueing a job, and resolves variables', async () => {
  const { status, data } = await api('POST', `/sessions/${sessionId}/run`, { execution: 'browser', triggeredBy: 'extension', ...(environmentId ? { environmentId } : {}) });
  assert.equal(status, 201);
  assert.equal(data.run.execution, 'browser');
  assert.equal(data.run.status, 'queued');
  assert.equal(data.job.runId, data.run.id);
  assert.equal(data.job.projectId, projectId);
  assert.equal(data.job.actions.length, 2);
  assert.equal(data.job.device, 'desktop');
  if (environmentId) assert.equal(data.job.actions[0].url, 'https://staging.shop.test/cart');
  const job = await api('GET', `/runs/${data.run.id}`);
  assert.equal(job.data.run.execution, 'browser');

  // The extension reports like a worker: step results, then the final status.
  const a = data.job.actions[0];
  await api('PUT', `/runs/${data.run.id}/status`, { status: 'running' });
  const r = await api('PUT', `/runs/${data.run.id}/results`, { result: { actionId: a.id, sequence: a.sequence, status: 'passed', selectorUsed: null, executionTimeMs: 12, screenshotStorage: 'device', screenshotUrl: 'data:image/jpeg;base64,/9j/4AAQ' } });
  assert.equal(r.status, 200);
  // Reporting "completed" with one of the two steps missing must not produce a passed run.
  const partial = await api('PUT', `/runs/${data.run.id}/status`, { status: 'completed' });
  assert.equal(partial.data.run.status, 'failed');
  assert.match(partial.data.run.failure_reason, /1 of 2 steps/);
  // A repeated post for the same step replaces its row instead of adding a second one.
  await api('PUT', `/runs/${data.run.id}/results`, { result: { actionId: a.id, sequence: a.sequence, status: 'passed', selectorUsed: null, executionTimeMs: 12, screenshotStorage: 'device', screenshotUrl: 'data:image/jpeg;base64,/9j/4AAQ' } });
  const results = await api('GET', `/runs/${data.run.id}/results`);
  assert.equal(results.data.results.length, 1);
  assert.equal(results.data.results[0].action_type, 'navigate');
  const b = data.job.actions[1];
  await api('PUT', `/runs/${data.run.id}/results`, { result: { actionId: b.id, sequence: b.sequence, status: 'passed', selectorUsed: '#buy', executionTimeMs: 5 } });
  const done = await api('PUT', `/runs/${data.run.id}/status`, { status: 'completed' });
  assert.equal(done.data.run.status, 'completed');
  assert.equal(done.data.run.expected_steps, 2);
  // A picture sent inline is stored as a file, not in the row (storageService.storeInlineScreenshot).
  assert.equal(results.data.results[0].screenshot_storage, 'runner');
  assert.equal(results.data.results[0].screenshot_url, null);
  assert.match(results.data.results[0].screenshot_path, new RegExp(`^${data.run.id}/step-\\d+\\.jpg$`));
  const list = await api('GET', `/runs?projectId=${projectId}`);
  assert.equal(list.data.runs.find(x => x.id === data.run.id).execution, 'browser');
});

// "Today" in a run in the person's own browser is the day where that browser is: the recorder says
// the browser's time zone in the request, and the environment's BROWSER_TIMEZONE (the zone of the
// browsers Replayable starts) does not move a person's own.
test('a run in the person\'s own browser makes up its days in the time zone the request says the browser is in', async () => {
  // Kiritimati (14 hours ahead of UTC) and Pago Pago (11 behind) never have the same day.
  const dayIn = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const env = (await api('POST', '/environments', { name: `far-west-${Date.now()}` })).data.environment.id;
  try {
    await api('PUT', `/environments/${env}/variables/BROWSER_TIMEZONE`, { value: 'Pacific/Pago_Pago', isSecret: false });
    const made = (await api('POST', '/sessions', { projectId, title: 'a booking for today', metadata: { url: 'https://shop.test' } })).data.session.id;
    await api('PUT', `/sessions/${made}/actions`, { actions: [
      { sequence: 1, actionType: 'navigate', url: 'https://shop.test/book', locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() },
      { sequence: 2, actionType: 'fill', url: 'https://shop.test/book', locatorType: 'css', locatorValues: ['#day'], inputType: 'text', value: '{{TODAY}}', visualCheckData: null, capturedAt: Date.now() + 1 },
    ] });
    await api('PUT', `/sessions/${made}/complete`, {});
    const start = (body) => api('POST', `/sessions/${made}/run`, { execution: 'browser', triggeredBy: 'extension', environmentId: env, ...body });
    const east = [dayIn('Pacific/Kiritimati')];
    const own = await start({ timezone: 'Pacific/Kiritimati' });
    east.push(dayIn('Pacific/Kiritimati'));
    assert.equal(own.status, 201, JSON.stringify(own.data));
    assert.ok(east.includes(own.data.job.actions[1].value), `${own.data.job.actions[1].value} is the day in Kiritimati (${east[0]})`);
    assert.deepEqual((await api('GET', `/runs/${own.data.run.id}`)).data.run.made, { shown: { TODAY: own.data.job.actions[1].value }, hidden: {} }, 'the run page says the same day');
    // A recorder that says no zone, or something that is none: the environment's, as before.
    for (const body of [{}, { timezone: 'not a zone' }, { timezone: { $ne: null } }]) {
      const west = [dayIn('Pacific/Pago_Pago')];
      const older = await start(body);
      west.push(dayIn('Pacific/Pago_Pago'));
      assert.equal(older.status, 201, JSON.stringify(older.data));
      assert.ok(west.includes(older.data.job.actions[1].value), `${older.data.job.actions[1].value} is the day in Pago Pago (${JSON.stringify(body)})`);
    }
  } finally { await api('DELETE', `/environments/${env}`); }
});

test('the run window is told which site this browser can forget first, and whether the test signs in there', async () => {
  const { data: { session } } = await api('POST', '/sessions', { projectId, title: 'sign in', metadata: { url: 'https://shop.test' } });
  const step = (sequence, more) => ({ sequence, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...more });
  await api('PUT', `/sessions/${session.id}/actions`, { actions: [
    step(1, { actionType: 'navigate', url: '{{BASE_URL}}/' }),
    step(2, { actionType: 'fill', url: '{{BASE_URL}}/sign-in', locatorType: 'css', locatorValues: ['#password'], inputType: 'password', value: '{{PASSWORD}}' }),
  ] });
  const signsIn = (await api('GET', `/sessions/${session.id}/browser-options?environmentId=${environmentId}`)).data;
  assert.deepEqual(signsIn.clean, { host: 'staging.shop.test', site: 'shop.test', origins: ['https://staging.shop.test'], advised: true }, 'the site of the chosen environment');
  const shops = (await api('GET', `/sessions/${sessionId}/browser-options?environmentId=${environmentId}`)).data;
  assert.equal(shops.clean.advised, false);
  // The mark of its steps: the same until a step changes.
  const again = (await api('GET', `/sessions/${sessionId}/browser-options?environmentId=${environmentId}`)).data;
  assert.equal(again.version, shops.version);
  assert.equal(typeof shops.othersEdit, 'boolean');
  const { data: { actions } } = await api('GET', `/sessions/${sessionId}`);
  assert.equal((await api('PUT', `/sessions/actions/${actions.at(-1).id}`, { locator_value_1: '#delete-account' })).status, 200);
  assert.notEqual((await api('GET', `/sessions/${sessionId}/browser-options?environmentId=${environmentId}`)).data.version, shops.version);
});
