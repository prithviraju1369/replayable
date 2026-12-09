import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_BROWSERS, DEFAULT_GRID_BROWSERS, requireGridTargets, gridLabel, gridJobPayload, gridRunColumn, fetchPlan, fetchSession, markSession, LOCAL_ENGINES, requireEngines, enginesNeedCrossBrowser, engineRunColumn, isPrivateAddress, firstAddress, gridParallels, WEBKIT_LABEL, GRID_PRIVATE_ADDRESS_MESSAGE } from './browserstack.js';

test('catalogue: every target has an id, a BrowserStack browser name and says whether it speaks CDP', () => {
  for (const b of GRID_BROWSERS) {
    assert.ok(b.id && b.browser && b.os && b.osVersion, b.id);
    assert.equal(typeof b.cdp, 'boolean', b.id);
  }
  assert.ok(GRID_BROWSERS.filter(b => b.cdp).length >= 2, 'Chrome and Edge keep the network checks');
  assert.ok(GRID_BROWSERS.some(b => b.browser === 'playwright-webkit'), 'Safari engine is offered');
});

test('requireGridTargets: list, single, default and errors', () => {
  assert.equal(requireGridTargets(null), null);
  assert.deepEqual(requireGridTargets({}).map(b => b.id), ['edge-win11']);
  assert.deepEqual(requireGridTargets({ browser: 'webkit-mac' }).map(b => b.id), ['webkit-mac']);
  assert.deepEqual(requireGridTargets({ browsers: ['edge-win11', 'edge-win11', 'firefox-win11'] }).map(b => b.id), ['edge-win11', 'firefox-win11']);
  assert.throws(() => requireGridTargets({ browsers: [] }), /at least one/);
  assert.throws(() => requireGridTargets({ browsers: ['ie6'] }), err => err.status === 400 && /Unknown browser/.test(err.message));
});

test('labels and payloads', () => {
  const t = GRID_BROWSERS.find(b => b.id === 'firefox-win11');
  assert.equal(gridLabel(t), 'Firefox · Windows 11');
  assert.equal(gridLabel({ ...gridRunColumn(t), browserVersion: '131' }), 'Firefox 131 · Windows 11');
  const job = gridJobPayload(t, { username: 'u', accessKey: 'k', sessionName: 'Login', buildName: 'Proj / staging', projectName: 'Proj' });
  assert.equal(job.provider, 'browserstack');
  assert.equal(job.cdp, false);
  assert.equal(job.accessKey, 'k');
  const col = gridRunColumn(t);
  assert.equal(col.networkChecks, false);
  assert.ok(!('accessKey' in col) && !('username' in col), 'no credentials on the run row');
});

test('REST helpers: auth header, plan, session and status', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, init });
    if (url.endsWith('/plan.json')) return { ok: true, status: 200, json: async () => ({ automate_plan: 'Team', parallel_sessions_max_allowed: 2, parallel_sessions_running: 1, queued_sessions_max_allowed: 5 }) };
    if (init.method === 'PUT') return { ok: true, status: 200 };
    return { ok: true, status: 200, json: async () => ({ automation_session: { browser_url: 'https://automate.browserstack.com/s/abc', public_url: 'https://automate.browserstack.com/public/abc', video_url: 'https://v/abc.mp4', status: 'passed', duration: 42 } }) };
  };
  const plan = await fetchPlan('user', 'key', { fetchImpl });
  assert.deepEqual(plan, { plan: 'Team', parallelsMax: 2, parallelsRunning: 1, queuedMax: 5 });
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + Buffer.from('user:key').toString('base64'));
  const s = await fetchSession('user', 'key', 'abc', { fetchImpl });
  assert.equal(s.publicUrl, 'https://automate.browserstack.com/public/abc');
  assert.equal(s.durationSeconds, 42);
  assert.equal(await markSession('user', 'key', 'abc', { status: 'failed', reason: 'step 3' }, { fetchImpl }), true);
  assert.deepEqual(JSON.parse(calls[2].init.body), { status: 'failed', reason: 'step 3' });
  await assert.rejects(fetchPlan('u', 'bad', { fetchImpl: async () => ({ ok: false, status: 401 }) }), /rejected the username or access key/);
});

test('the Mac target is WebKit, never called Safari alone; runs stored under the old label are renamed too', () => {
  for (const b of GRID_BROWSERS) assert.ok(!/^Safari/.test(b.label), b.label);
  assert.equal(WEBKIT_LABEL, "WebKit (Safari's engine)");
  assert.equal(gridLabel(GRID_BROWSERS.find(b => b.id === 'webkit-mac')), "WebKit (Safari's engine) · OS X Sonoma");
  assert.equal(gridLabel({ provider: 'browserstack', id: 'webkit-mac', label: 'Safari (WebKit)', browser: 'playwright-webkit', browserVersion: 'latest', os: 'OS X', osVersion: 'Sonoma' }), "WebKit (Safari's engine) · OS X Sonoma");
});

test('the two Chrome targets are selectable but not suggested (same engine as the built-in Chromium)', () => {
  assert.deepEqual(GRID_BROWSERS.filter(b => !b.suggested).map(b => b.id).sort(), ['chrome-mac', 'chrome-win11']);
  assert.ok(DEFAULT_GRID_BROWSERS.every(id => GRID_BROWSERS.find(b => b.id === id).suggested));
  assert.deepEqual(requireGridTargets({ browsers: ['chrome-win11', 'chrome-mac'] }).map(b => b.id), ['chrome-win11', 'chrome-mac']);
  for (const b of GRID_BROWSERS) assert.ok(['chromium', 'firefox', 'webkit'].includes(b.engine), b.id);
  assert.equal(gridJobPayload(GRID_BROWSERS.find(b => b.id === 'webkit-mac'), { username: 'u', accessKey: 'k' }).engine, 'webkit');
});

test('built-in engines: list, validation, plan need, run column and label', () => {
  assert.deepEqual(LOCAL_ENGINES.map(e => e.id), ['chromium', 'firefox', 'webkit']);
  assert.deepEqual(LOCAL_ENGINES.filter(e => e.cdp).map(e => e.id), ['chromium'], 'only Chromium has network checks');
  assert.equal(requireEngines(undefined), null);
  assert.deepEqual(requireEngines(['Firefox', 'firefox', 'webkit']).map(e => e.id), ['firefox', 'webkit']);
  assert.throws(() => requireEngines([]), err => err.status === 400);
  assert.throws(() => requireEngines('firefox'), err => err.status === 400);
  assert.throws(() => requireEngines(['safari']), err => err.status === 400 && /Unknown engine/.test(err.message));
  assert.equal(enginesNeedCrossBrowser(null), false);
  assert.equal(enginesNeedCrossBrowser(requireEngines(['chromium'])), false, 'plain Chromium is the run every plan has');
  assert.equal(enginesNeedCrossBrowser(requireEngines(['firefox'])), true);
  assert.equal(enginesNeedCrossBrowser(requireEngines(['chromium', 'webkit'])), true);
  const col = engineRunColumn(LOCAL_ENGINES[2]);
  assert.deepEqual(col, { provider: 'local', id: 'webkit', engine: 'webkit', label: "WebKit (Safari's engine)", networkChecks: false });
  assert.equal(gridLabel(col), "WebKit (Safari's engine)");
  assert.equal(gridLabel({ ...engineRunColumn(LOCAL_ENGINES[1]), browserVersion: '146.0' }), 'Firefox 146.0');
});

test('a site on the customer\'s own network is recognised from the first address the test opens', () => {
  for (const url of ['http://localhost:3000/', 'https://app.localhost/x', 'http://127.0.0.1:8080', 'http://10.1.2.3/', 'http://172.16.0.9/', 'http://172.31.255.1/', 'http://192.168.1.20/login',
    'http://169.254.169.254/', 'http://[::1]:5000/', 'http://[fd12:3456::1]/', 'http://[fe80::1]/', 'https://staging.local/', 'https://api.corp.internal/v1', 'http://0.0.0.0:9000']) {
    assert.equal(isPrivateAddress(url), true, url);
  }
  for (const url of ['https://example.com', 'https://172.32.0.1/', 'https://11.0.0.1/', 'https://localhost.example.com/', 'https://internal.example.com', 'https://my.localdomain.com', 'not a url', '', null]) {
    assert.equal(isPrivateAddress(url), false, String(url));
  }
  assert.equal(firstAddress([{ action_type: 'wait', value: '1' }, { action_type: 'navigate', url: ' http://192.168.0.5/ ' }, { action_type: 'navigate', url: 'https://example.com' }]), 'http://192.168.0.5/');
  assert.equal(firstAddress([{ action_type: 'click', url: 'http://localhost' }, { action_type: 'navigate', url: '{{BASE_URL}}/x' }]), null);
  assert.match(GRID_PRIVATE_ADDRESS_MESSAGE, /^BrowserStack's browsers cannot reach a site on your own network\. Run it on this computer with Firefox or WebKit instead\.$/);
});

test('gridParallels: the stored plan\'s parallels, 1 when unknown', () => {
  assert.equal(gridParallels({ browserstack_plan: { parallelsMax: 5 } }), 5);
  assert.equal(gridParallels({ browserstack_plan: { parallelsMax: '2' } }), 2);
  for (const s of [null, {}, { browserstack_plan: null }, { browserstack_plan: { parallelsMax: null } }, { browserstack_plan: { parallelsMax: 0 } }, { browserstack_plan: { parallelsMax: 'many' } }]) assert.equal(gridParallels(s), 1);
});

test('a run tells whether BrowserStack refused or took the stored credentials', async () => {
  const { isGridCredentialRefusal, gridCredentialOutcome } = await import('./browserstack.js');
  // The runner's two sentences (runner/src/engine/grid.js).
  assert.equal(isGridCredentialRefusal('BrowserStack refused the saved key. Check the username and access key under Settings → BrowserStack.'), true);
  assert.equal(isGridCredentialRefusal('BrowserStack rejected the account credentials: 401 Unauthorized'), true);
  for (const other of ['Every parallel of your BrowserStack plan was busy. Run it again when a session is free.', 'The browser could not be started: timeout', '', null, undefined]) assert.equal(isGridCredentialRefusal(other), false, String(other));

  const bs = { provider: 'browserstack', id: 'edge-win11' };
  const refusal = 'BrowserStack refused the saved key. Check the username and access key under Settings → BrowserStack.';
  assert.equal(gridCredentialOutcome({ status: 'failed', grid: bs, failure_reason: refusal }), 'refused');
  assert.equal(gridCredentialOutcome({ status: 'running', grid: { ...bs, sessionId: 'abc' }, failure_reason: null }), 'accepted', 'a session opened');
  assert.equal(gridCredentialOutcome({ status: 'failed', grid: { ...bs, sessionId: 'abc' }, failure_reason: 'Step 3 failed' }), 'accepted', 'the test failed, the key worked');
  assert.equal(gridCredentialOutcome({ status: 'completed', grid: bs }), 'accepted');
  assert.equal(gridCredentialOutcome({ status: 'failed', grid: bs, failure_reason: 'Every parallel of your BrowserStack plan was busy.' }), null);
  assert.equal(gridCredentialOutcome({ status: 'running', grid: bs }), null);
  // Never from a run that is not on BrowserStack, whatever its reason says.
  assert.equal(gridCredentialOutcome({ status: 'failed', grid: { provider: 'local', engine: 'firefox' }, failure_reason: refusal }), null);
  assert.equal(gridCredentialOutcome({ status: 'failed', grid: null, failure_reason: refusal }), null);
  assert.equal(gridCredentialOutcome(null), null);
});
