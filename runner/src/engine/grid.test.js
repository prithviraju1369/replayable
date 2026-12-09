import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCapabilities, connectUrl, isParallelLimitError, isAuthError, connectGrid, parseSessionDetails, notCheckedMessage, GRID_ENDPOINT, isConnectTimeout, isRetryableConnectError, redactGridSecrets, startFailureReason, isMissingBrowserError, missingBrowserMessage } from './grid.js';

const grid = { provider: 'browserstack', browser: 'playwright-firefox', browserVersion: 'latest', os: 'Windows', osVersion: '11', username: 'u', accessKey: 'k', sessionName: 'Login · Firefox', buildName: 'Shop', projectName: 'Shop', cdp: false };

test('capabilities carry the target, the names and the credentials', () => {
  const caps = buildCapabilities(grid, { playwrightVersion: '1.62.1' });
  assert.equal(caps.browser, 'playwright-firefox');
  assert.equal(caps.browser_version, 'latest');
  assert.equal(caps.os, 'Windows');
  assert.equal(caps.os_version, '11');
  assert.equal(caps.name, 'Login · Firefox');
  assert.equal(caps['browserstack.username'], 'u');
  assert.equal(caps['browserstack.accessKey'], 'k');
  assert.equal(caps['client.playwrightVersion'], '1.62.1');
  assert.equal(caps['browserstack.local'], 'false');
});

test('connect URL is the Playwright endpoint with URL-encoded JSON caps', () => {
  const url = connectUrl(grid, { playwrightVersion: '1.62.1' });
  assert.ok(url.startsWith(`${GRID_ENDPOINT}?caps=`));
  const caps = JSON.parse(decodeURIComponent(url.split('caps=')[1]));
  assert.equal(caps.browser, 'playwright-firefox');
});

test('error classification', () => {
  assert.ok(isParallelLimitError(new Error('All parallel tests are currently in use, including the queued tests.')));
  assert.ok(isParallelLimitError(new Error('BROWSERSTACK_QUEUE_SIZE_EXCEEDED')));
  assert.ok(!isParallelLimitError(new Error('WebSocket error: getaddrinfo ENOTFOUND')));
  assert.ok(isAuthError(new Error('Unexpected server response: 401')));
  assert.ok(isAuthError(new Error('Invalid username or access key')));
  assert.ok(!isAuthError(new Error('parallel limit')));
});

test('connectGrid waits for a free parallel, gives up after the attempts, never retries bad credentials', async () => {
  let calls = 0; const waits = [];
  const browser = { fake: true };
  const connect = async () => { calls++; if (calls < 3) throw new Error('All parallel tests are currently in use'); return browser; };
  const got = await connectGrid(grid, { connect, attempts: 5, waitMs: 7, sleep: async ms => { waits.push(ms); }, log: { log() {} } });
  assert.equal(got, browser);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [7, 7]);

  calls = 0;
  await assert.rejects(connectGrid(grid, { connect: async () => { calls++; throw new Error('All parallel tests are currently in use'); }, attempts: 3, waitMs: 1, sleep: async () => {}, log: { log() {} } }), /stayed busy/);
  assert.equal(calls, 3);

  calls = 0;
  await assert.rejects(connectGrid(grid, { connect: async () => { calls++; throw new Error('Unexpected server response: 401'); }, attempts: 3, waitMs: 1, sleep: async () => {} }), /rejected the account credentials/);
  assert.equal(calls, 1);

  await assert.rejects(connectGrid({ ...grid, accessKey: '' }, { connect: async () => browser }), /credentials are missing/);
});

test('session details parse from the executor JSON string', () => {
  const d = parseSessionDetails(JSON.stringify({ hashed_id: 'abc', browser_url: 'https://automate.browserstack.com/s/abc', public_url: 'https://automate.browserstack.com/public/abc' }));
  assert.deepEqual(d, { sessionId: 'abc', sessionUrl: 'https://automate.browserstack.com/s/abc', publicUrl: 'https://automate.browserstack.com/public/abc', videoUrl: null });
  assert.equal(parseSessionDetails('not json'), null);
  assert.equal(parseSessionDetails(null), null);
});

test('not-checked message names the browser', () => {
  assert.match(notCheckedMessage({ label: 'Safari (WebKit)' }), /Safari \(WebKit\)/);
  assert.match(notCheckedMessage(null), /this browser/);
});

test('a connect that times out is a queued session on a small plan: waited out like a busy parallel', async () => {
  assert.equal(isConnectTimeout(new Error('browserType.connect: Timeout 120000ms exceeded.')), true);
  assert.equal(isRetryableConnectError(new Error('WebSocket connect timed out')), true);
  assert.equal(isRetryableConnectError(new Error('ECONNREFUSED')), false);
  let calls = 0;
  const browser = await connectGrid(grid, { connect: async () => { calls++; if (calls < 3) throw new Error('browserType.connect: Timeout 120000ms exceeded.'); return { ok: true }; }, sleep: async () => {}, log: { log() {} } });
  assert.deepEqual(browser, { ok: true });
  assert.equal(calls, 3);
  await assert.rejects(connectGrid(grid, { connect: async () => { throw new Error('Timeout 120000ms exceeded.'); }, attempts: 2, sleep: async () => {}, log: { log() {} } }), err => err.code === 'GRID_BUSY');
});

test('nothing built from a connect error keeps the access key or the capabilities', async () => {
  const secret = { ...grid, username: 'acme_user', accessKey: 'SECRETKEY123' };
  const leaky = () => new Error(`browserType.connect: WebSocket error: ${connectUrl(secret)} 500 Internal error, key SECRETKEY123 of acme_user\nCall log:\n  - more`);
  assert.equal(redactGridSecrets('wss://x?caps=%7B%22a%22%7D rest SECRETKEY123', secret), 'wss://x?caps=… rest …');
  await assert.rejects(connectGrid(secret, { connect: async () => { throw leaky(); }, attempts: 1, sleep: async () => {}, log: { log() {} } }), err => {
    assert.equal(err.code, 'GRID_CONNECT');
    assert.ok(!/SECRETKEY123|acme_user|browserstack\.accessKey/.test(err.message), err.message);
    assert.ok(!/Call log/.test(err.message));
    return true;
  });
  const reason = startFailureReason(leaky(), { grid: secret });
  assert.match(reason, /^The browser could not be started: /);
  assert.ok(!/SECRETKEY123|acme_user/.test(reason), reason);
});

test('startFailureReason: one sentence per cause', () => {
  assert.match(startFailureReason(Object.assign(new Error('x'), { code: 'GRID_AUTH' }), { grid }), /^BrowserStack refused the saved key/);
  assert.match(startFailureReason(new Error('401 Unauthorized'), { grid }), /^BrowserStack refused the saved key/);
  assert.match(startFailureReason(Object.assign(new Error('x'), { code: 'GRID_BUSY' }), { grid }), /^Every parallel of your BrowserStack plan was busy/);
  assert.match(startFailureReason(new Error('Timeout 120000ms exceeded'), { grid }), /^Every parallel/);
  assert.match(startFailureReason(new Error('browser version 3 is not supported'), { grid }), /^The browser could not be started: browser version 3 is not supported$/);
  const missing = new Error("browserType.launch: Executable doesn't exist at /x/firefox-1/firefox\n╔═══╗\n║ Looks like Playwright was just installed ║");
  assert.equal(isMissingBrowserError(missing), true);
  assert.match(startFailureReason(missing, { engine: 'firefox' }), /^Firefox is not installed on this computer\./);
  assert.match(startFailureReason(missing, { engine: 'webkit' }), /^WebKit is not installed on this computer\./);
  assert.equal(missingBrowserMessage('firefox'), 'Firefox is not installed on this computer');
  assert.match(startFailureReason(new Error('Failed to launch: no usable sandbox!\nmore'), { engine: 'chromium' }), /^The browser could not be started: Failed to launch: no usable sandbox!$/);
});

test('not-checked message names a built-in engine too', () => {
  assert.match(notCheckedMessage({ engine: 'webkit', label: 'WebKit' }), /this run used WebKit/);
});
