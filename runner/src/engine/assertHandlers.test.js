import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertElementVisible } from './assertHandlers.js';

function makeMockPage({ text = 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)' } = {}) {
  const locator = {
    first: () => locator,
    isVisible: async () => true,
    textContent: async () => text,
  };
  return {
    locator: () => locator,
    waitForTimeout: async () => {},
  };
}

test('assertElementVisible: default mode (no input_type, or input_type="assert") — visibility alone is sufficient, value is never checked', async () => {
  const page = makeMockPage({ text: 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)' });
  const mismatched = {
    locator_value_1: '//h2/span[1]',
    value: 'Harry Potter e a Criança Amaldiçoada: Partes um e dois: roteiro definitivo e final',
  };
  const result = await assertElementVisible(page, mismatched);
  assert.equal(result.selectorUsed, '//h2/span[1]');

  const explicitAssert = { ...mismatched, input_type: 'assert' };
  const result2 = await assertElementVisible(page, explicitAssert);
  assert.equal(result2.selectorUsed, '//h2/span[1]');
});

test('assertElementVisible: input_type="validate" — fails when the matched element\'s text does not contain the recorded value', async () => {
  const page = makeMockPage({ text: 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)' });
  const action = {
    locator_value_1: '//h2/span[1]',
    value: 'Harry Potter e a Criança Amaldiçoada: Partes um e dois: roteiro definitivo e final',
    input_type: 'validate',
  };
  await assert.rejects(
    assertElementVisible(page, action),
    /It is shown, but it reads “Harry Potter and the Order of the Phoenix 5 \(Revised Ed\.\)”, which does not contain “Harry Potter e a Criança/
  );
});

test('assertElementVisible: input_type="validate" — passes when the matched element\'s text contains the recorded value', async () => {
  const page = makeMockPage({ text: 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)' });
  const action = {
    locator_value_1: '//h2/span[1]',
    value: 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)',
    input_type: 'validate',
  };
  const result = await assertElementVisible(page, action);
  assert.equal(result.selectorUsed, '//h2/span[1]');
});

test('assertElementVisible: input_type="validate" — case-insensitive, whitespace-normalized substring match', async () => {
  const page = makeMockPage({ text: '  Harry   Potter and the Order of the Phoenix 5 (Revised Ed.)  ' });
  const action = {
    locator_value_1: '//h2/span[1]',
    value: 'harry potter and the order of the phoenix 5',
    input_type: 'validate',
  };
  const result = await assertElementVisible(page, action);
  assert.equal(result.selectorUsed, '//h2/span[1]');
});

test('assertElementVisible: input_type="validate" but no recorded value — visibility alone is still sufficient (nothing to validate against)', async () => {
  const page = makeMockPage({ text: 'anything at all' });
  const action = { locator_value_1: '//h2/span[1]', input_type: 'validate' };
  const result = await assertElementVisible(page, action);
  assert.equal(result.selectorUsed, '//h2/span[1]');
});

test('assertElementVisible: input_type="validate" — on success, returns the actual matched text so the dashboard can show it (not just pass/fail)', async () => {
  const page = makeMockPage({ text: '  Harry Potter and the Order of the Phoenix 5 (Revised Ed.)  ' });
  const action = {
    locator_value_1: '//h2/span[1]',
    value: 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)',
    input_type: 'validate',
  };
  const result = await assertElementVisible(page, action);
  assert.equal(result.visualComparison.actualText, 'Harry Potter and the Order of the Phoenix 5 (Revised Ed.)');
});

test('assertElementVisible: default "assert" mode — no visualComparison, since nothing was compared', async () => {
  const page = makeMockPage({ text: 'anything' });
  const action = { locator_value_1: '//h2/span[1]', value: 'some recorded label' };
  const result = await assertElementVisible(page, action);
  assert.equal(result.visualComparison, undefined);
});

// --- stepWindowFor tests ---
import { stepWindowFor } from './assertHandlers.js';

test('stepWindowFor: empty timeline returns full window', () => {
  const win = stepWindowFor(5, []);
  assert.equal(win.startTs, 0);
  assert.equal(win.endTs, null);
});

test('stepWindowFor: no preceding step returns full window', () => {
  // assertionSequence=1, only step with seq=2 in timeline (after the assertion)
  const timeline = [{ sequence: 2, startTs: 500, endTs: 600 }];
  const win = stepWindowFor(1, timeline);
  assert.equal(win.startTs, 0);
  assert.equal(win.endTs, null);
});

test('stepWindowFor: uses startTs of most recent step before assertion', () => {
  const timeline = [
    { sequence: 1, startTs: 100, endTs: 200 },
    { sequence: 2, startTs: 200, endTs: 3200 }, // endTs inflated by navDone
    { sequence: 4, startTs: 3300, endTs: 3400 }, // seq 3 is the assertion
  ];
  const win = stepWindowFor(3, timeline);
  assert.equal(win.startTs, 200); // seq 2 startTs, NOT endTs 3200
  assert.equal(win.endTs, null);
});

test('stepWindowFor: ignores steps after assertion sequence', () => {
  const timeline = [
    { sequence: 1, startTs: 50, endTs: 100 },
    { sequence: 5, startTs: 200, endTs: 300 }, // seq 5 is after assertion at seq 3
  ];
  const win = stepWindowFor(3, timeline);
  assert.equal(win.startTs, 50); // seq 1, the only step before seq 3
});

test('stepWindowFor: picks highest sequence below assertion when multiple precede it', () => {
  const timeline = [
    { sequence: 3, startTs: 300, endTs: 400 },
    { sequence: 4, startTs: 400, endTs: 500 },
  ];
  // Assertion is at seq 5; prev step is seq 4
  const win = stepWindowFor(5, timeline);
  assert.equal(win.startTs, 400);
});

test('stepWindowFor: two assertions in a row find the same prev step', () => {
  const timeline = [{ sequence: 2, startTs: 200, endTs: 250 }];
  // seq 3 and seq 4 are both assertions
  const win3 = stepWindowFor(3, timeline);
  const win4 = stepWindowFor(4, timeline);
  assert.equal(win3.startTs, 200);
  assert.equal(win4.startTs, 200);
});

// --- assertNetworkNotCalled tests ---
import { assertNetworkNotCalled } from './assertHandlers.js';

function makeLog(entries = []) {
  const log = [...entries];
  log.drain = async () => {};
  return log;
}

const mockPage = {};

test('assertNetworkNotCalled: passes when no requests in window', async () => {
  const log = makeLog([]);
  const result = await assertNetworkNotCalled(mockPage, {
    sequence: 3,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST' }),
  }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] });
  assert.equal(result.selectorUsed, 'not-called:/api/login');
});

test('assertNetworkNotCalled: passes when matching request is before the window', async () => {
  const log = makeLog([
    { ts: 50, url: 'https://example.com/api/login', method: 'POST', status: 200 },
  ]);
  const result = await assertNetworkNotCalled(mockPage, {
    sequence: 3,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST' }),
  }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] });
  assert.equal(result.selectorUsed, 'not-called:/api/login');
});

test('assertNetworkNotCalled: fails when matching request is inside the window', async () => {
  const log = makeLog([
    { ts: 150, url: 'https://example.com/api/login', method: 'POST', status: 200 },
  ]);
  await assert.rejects(
    assertNetworkNotCalled(mockPage, {
      sequence: 3,
      value: JSON.stringify({ urlPattern: '/api/login', method: 'POST' }),
    }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] }),
    /was called/i
  );
});

test('assertNetworkNotCalled: URL pattern mismatch — passes even if request in window', async () => {
  const log = makeLog([
    { ts: 150, url: 'https://example.com/api/other', method: 'POST', status: 200 },
  ]);
  const result = await assertNetworkNotCalled(mockPage, {
    sequence: 3,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST' }),
  }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] });
  assert.equal(result.selectorUsed, 'not-called:/api/login');
});

test('assertNetworkNotCalled: method mismatch — passes even if URL matches', async () => {
  const log = makeLog([
    { ts: 150, url: 'https://example.com/api/login', method: 'GET', status: 200 },
  ]);
  const result = await assertNetworkNotCalled(mockPage, {
    sequence: 3,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST' }),
  }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] });
  assert.equal(result.selectorUsed, 'not-called:/api/login');
});

test('assertNetworkNotCalled: null method in spec matches any method', async () => {
  const log = makeLog([
    { ts: 150, url: 'https://example.com/api/login', method: 'GET', status: 200 },
  ]);
  await assert.rejects(
    assertNetworkNotCalled(mockPage, {
      sequence: 3,
      value: JSON.stringify({ urlPattern: '/api/login', method: null }),
    }, { networkLog: log, stepTimeline: [{ sequence: 2, startTs: 100, endTs: 200 }] }),
    /was called/i
  );
});

test('assertNetworkNotCalled: throws when action.value is missing', async () => {
  await assert.rejects(
    assertNetworkNotCalled(mockPage, { sequence: 3, value: null }, { networkLog: makeLog(), stepTimeline: [] }),
    /This check does not say what the page should send or receive/
  );
});

// --- assertNetworkRequest occurrence tests ---
import { assertNetworkRequest } from './assertHandlers.js';

function makeNetLog(entries) {
  const log = entries.map(e => ({
    url: e.url,
    method: e.method,
    ts: e.ts,
    status: e.status,
    responseBody: e.responseBody ?? null,
    requestBody: e.requestBody ?? null,
    requestHeaders: e.requestHeaders ?? {},
    responseHeaders: e.responseHeaders ?? {},
    error: e.error ?? null,
  }));
  log.drain = async () => {};
  return log;
}

const mkPage2 = {};

test('assertNetworkRequest: occurrence:1 selects the first call by timestamp', async () => {
  // Entries intentionally in reversed timestamp order so sort is required
  const log = makeNetLog([
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":2}' },
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":1}' },
  ]);
  const result = await assertNetworkRequest(mkPage2, {
    sequence: 5,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', occurrence: 1, checks: [{ field: 'responseBody', op: 'contains', value: '"n":1' }] }),
  }, { networkLog: log, stepTimeline: [] });
  assert.ok(result.selectorUsed.includes('/api/login'));
});

test('assertNetworkRequest: occurrence:2 selects the second call by timestamp', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":1}' },
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":2}' },
  ]);
  const result = await assertNetworkRequest(mkPage2, {
    sequence: 5,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', occurrence: 2, checks: [{ field: 'responseBody', op: 'contains', value: '"n":2' }] }),
  }, { networkLog: log, stepTimeline: [] });
  assert.ok(result.selectorUsed.includes('/api/login'));
});

test('assertNetworkRequest: occurrence:-1 selects the last call by timestamp', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":1}' },
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":2}' },
    { ts: 300, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"n":3}' },
  ]);
  const result = await assertNetworkRequest(mkPage2, {
    sequence: 5,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', occurrence: -1, checks: [{ field: 'responseBody', op: 'contains', value: '"n":3' }] }),
  }, { networkLog: log, stepTimeline: [] });
  assert.ok(result.selectorUsed.includes('/api/login'));
});

test('assertNetworkRequest: occurrence out of range throws descriptive error', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{}' },
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{}' },
  ]);
  await assert.rejects(
    assertNetworkRequest(mkPage2, {
      sequence: 5,
      value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', occurrence: 3, checks: [{ field: 'status', op: 'equals', value: '200' }] }),
    }, { networkLog: log, stepTimeline: [] }),
    /Expected occurrence 3.*only 2/i
  );
});

// What a check from code with "nth": "next" is (backend codeImport/compile.js): the n-th answered
// request since the run began. Nothing new in the engine: `occurrence` is what it always read.
test('assertNetworkRequest: a second cy.wait from code remembers the second answer, not the first', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://x.test/notifications', method: 'GET', status: 200, responseBody: '{"results":[1,2,3]}' },
    { ts: 150, url: 'https://x.test/users', method: 'GET', status: 200, responseBody: '{"results":[]}' },
    { ts: 200, url: 'https://x.test/notifications?page=1', method: 'GET', status: 200, responseBody: '{"results":[1,2,3,4,5]}' },
    { ts: 300, url: 'https://x.test/notifications', method: 'GET', status: null, responseBody: null },
  ]);
  const spec = (more) => ({ urlPattern: '/notifications*', glob: 'code', answered: true, method: 'GET', checks: [], since: 'start', expectedCalls: { op: 'gte', value: 2 }, remember: [{ name: 'COUNT', field: 'responseBody', path: '$.results.length' }], ...more });
  const kept = async (more) => (await assertNetworkRequest(mkPage2, { sequence: 9, value: JSON.stringify(spec(more)) }, { networkLog: log, stepTimeline: [{ sequence: 8, startTs: 250, endTs: 260, type: 'click' }] })).remembered.COUNT;
  assert.equal(await kept({ occurrence: 2 }), '5');
  assert.equal(await kept({}), '3', 'without it, the first answer: the fault the corpus showed (cy-ts-realworldapp notifications.spec.ts:40)');
  await assert.rejects(kept({ occurrence: 3, timeoutMs: 300 }), /only 2 call\(s\) matched/, 'one not answered yet is not taken');
});

test('assertNetworkRequest: occurrence:null (omitted) preserves first-passing behaviour', async () => {
  // First call 401; second 200. Without occurrence, first-passing finds the 200.
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 401, responseBody: '{}' },
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"ok":true}' },
  ]);
  const result = await assertNetworkRequest(mkPage2, {
    sequence: 5,
    value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', checks: [{ field: 'status', op: 'equals', value: '200' }] }),
  }, { networkLog: log, stepTimeline: [] });
  assert.ok(result.selectorUsed.includes('/api/login'));
});

test('assertNetworkRequest: occurrence:1 on wrong check fails even if occurrence:null would pass', async () => {
  // occurrence:1 pins to the 401 call → status 200 check fails
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/login', method: 'POST', status: 401, responseBody: '{}' },
    { ts: 200, url: 'https://example.com/api/login', method: 'POST', status: 200, responseBody: '{"ok":true}' },
  ]);
  await assert.rejects(
    assertNetworkRequest(mkPage2, {
      sequence: 5,
      value: JSON.stringify({ urlPattern: '/api/login', method: 'POST', occurrence: 1, checks: [{ field: 'status', op: 'equals', value: '200' }] }),
    }, { networkLog: log, stepTimeline: [] }),
    /Network assertion failed/i
  );
});

test('stepWindowFor: the fallback anchor skips assertion and check steps', () => {
  const timeline = [
    { sequence: 1, actionType: 'click', startTs: 1000, endTs: 1500 },
    { sequence: 2, actionType: 'assert-network-request', startTs: 1600, endTs: 1700 },
    { sequence: 3, actionType: 'assert-text-visible', startTs: 1800, endTs: 1900 },
  ];
  assert.equal(stepWindowFor(4, timeline, {}).startTs, 1000, 'anchored on the click, not the checks');
  assert.equal(stepWindowFor(4, timeline, { anchorStep: 2 }).startTs, 1000, 'an explicit anchor on a check walks back to the real trigger');
});

test('assertNetworkRequest: retries until the response arrives, then fails after the timeout', async () => {
  const log = [];
  log.drain = async () => {};
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 1, endTs: 2 }];
  const action = { sequence: 2, value: JSON.stringify({ urlPattern: '**/api/orders*', method: 'GET', checks: [{ field: 'status', op: 'equals', value: '200' }], timeoutMs: 400 }) };
  setTimeout(() => log.push({ ts: 5, url: 'https://x/api/orders?a=1', method: 'GET', status: 200, requestHeaders: {}, responseHeaders: {}, requestBody: null, responseBody: '{}' }), 120);
  const t0 = Date.now();
  const r = await assertNetworkRequest(null, action, { networkLog: log, stepTimeline: timeline, pollMs: 20 });
  assert.equal(r.visualComparison.passed, true);
  assert.ok(Date.now() - t0 >= 100, 'waited for the late request');
  const never = { sequence: 2, value: JSON.stringify({ urlPattern: '**/api/nothing', timeoutMs: 150 }) };
  const t1 = Date.now();
  await assert.rejects(() => assertNetworkRequest(null, never, { networkLog: log, stepTimeline: timeline, pollMs: 20 }), /no XHR\/fetch requests happened|none matched/);
  assert.ok(Date.now() - t1 >= 150 && Date.now() - t1 < 2000, 'gave up at the timeout');
});

test('assertNetworkNotCalled: a request arriving during the grace period is caught', async () => {
  const log = []; log.drain = async () => {};
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 1, endTs: 2 }];
  const action = { sequence: 2, value: JSON.stringify({ urlPattern: '**/api/track*', graceMs: 200 }) };
  setTimeout(() => log.push({ ts: 5, url: 'https://x/api/track?e=1', method: 'POST', status: 204 }), 60);
  await assert.rejects(() => assertNetworkNotCalled(null, action, { networkLog: log, stepTimeline: timeline }), /was NOT called, but it was called/);
  const quiet = []; quiet.drain = async () => {};
  const r = await assertNetworkNotCalled(null, action, { networkLog: quiet, stepTimeline: timeline, graceMs: 0 });
  assert.match(r.selectorUsed, /not-called/);
});

test('stepWindowFor: an anchor on a wait or a no-op navigate walks back to the click that caused the navigation', () => {
  const timeline = [
    { sequence: 6, actionType: 'click', startTs: 1000, endTs: 1400 },
    { sequence: 7, actionType: 'navigate', startTs: 1500, endTs: 1510, noop: true },
    { sequence: 8, actionType: 'navigate', startTs: 1520, endTs: 1530, noop: true },
    { sequence: 9, actionType: 'wait', startTs: 1540, endTs: 3540 },
  ];
  assert.equal(stepWindowFor(10, timeline, { anchorStep: 9 }).startTs, 1000, 'explicit anchor on the wait');
  assert.equal(stepWindowFor(10, timeline, {}).startTs, 1000, 'fallback');
  const real = [{ sequence: 1, actionType: 'navigate', startTs: 100, endTs: 900 }, { sequence: 2, actionType: 'wait', startTs: 950, endTs: 2950 }];
  assert.equal(stepWindowFor(3, real, { anchorStep: 2 }).startTs, 100, 'a real navigate is a trigger');
});

test('assertNetworkRequest: expectedCalls — too few retries until the timeout, too many fails at once', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/submit', method: 'POST', status: 200 },
    { ts: 150, url: 'https://example.com/api/submit', method: 'POST', status: 200 },
  ]);
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 50, endTs: 60 }];
  const started = Date.now();
  await assert.rejects(
    assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/submit*', expectedCalls: { op: 'equals', value: 1 } }) }, { networkLog: log, stepTimeline: timeline, pollMs: 10 }),
    /exactly 1 call\(s\).*saw 2/
  );
  assert.ok(Date.now() - started < 2000, 'did not wait out the 10 s timeout');
  const ok = await assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/submit*', expectedCalls: { op: 'equals', value: 2 }, checks: [{ field: 'status', op: 'equals', value: '200' }] }) }, { networkLog: log, stepTimeline: timeline, pollMs: 10 });
  assert.equal(ok.visualComparison.passed, true);
  await assert.rejects(
    assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/submit*', expectedCalls: { op: 'gte', value: 3 }, timeoutMs: 50 }) }, { networkLog: log, stepTimeline: timeline, pollMs: 10 }),
    /at least 3 call\(s\)/
  );
});

test('assertNetworkRequest: warn-only rules and other failing calls surface as warnings on a pass', async () => {
  const log = makeNetLog([
    { ts: 100, url: 'https://example.com/api/x', method: 'GET', status: 500, responseBody: '{}' },
    { ts: 120, url: 'https://example.com/api/x', method: 'GET', status: 200, responseBody: '{}' },
  ]);
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 50, endTs: 60 }];
  const r = await assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/x*', checks: [{ field: 'status', op: 'equals', value: '200' }, { field: 'duration', op: 'lt', value: '1', warnOnly: true }] }) }, { networkLog: log, stepTimeline: timeline, pollMs: 10 });
  assert.equal(r.warned, true);
  assert.equal(r.visualComparison.warnings.length, 2);
  assert.ok(r.visualComparison.warnings.some(w => /1 of 2 matching call\(s\) did not pass/.test(w)));
  assert.ok(r.visualComparison.warnings.some(w => /warn only/.test(w)));
  assert.equal(r.visualComparison.others.length, 1);
});

test('assertNetworkRequest / NotCalled: a redirected call is matched by its original or final URL', async () => {
  const log = makeNetLog([{ ts: 100, url: 'https://example.com/api/old', method: 'GET', status: 200 }]);
  log[0].finalUrl = 'https://example.com/api/new';
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 50, endTs: 60 }];
  const r = await assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/new*', checks: [{ field: 'status', op: 'equals', value: '200' }] }) }, { networkLog: log, stepTimeline: timeline, pollMs: 10 });
  assert.equal(r.visualComparison.matched[0].finalUrl, 'https://example.com/api/new');
  await assert.rejects(assertNetworkNotCalled(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/api/new*' }) }, { networkLog: log, stepTimeline: timeline, graceMs: 0 }), /was NOT called, but it was called/);
});

// ── Checks that came from code: since the start of the run, and code's address patterns ──
test('a check since the start looks at every request of the run, whatever step it is anchored to', async () => {
  const timeline = [{ sequence: 1, actionType: 'navigate', startTs: 100, endTs: 200 }, { sequence: 3, actionType: 'click', startTs: 1000, endTs: 1100 }];
  for (const more of [{}, { windowMode: 'strict' }, { windowMode: 'page-load' }]) assert.deepEqual(stepWindowFor(4, timeline, { anchorStep: 3, ...more, since: 'start' }), { startTs: 0, endTs: null });
  assert.equal(stepWindowFor(4, timeline, { anchorStep: 3 }).startTs, 1000, 'without it nothing changes');
  const call = (ts) => ({ ts, url: 'https://example.com/api/orders?page=1', method: 'GET', status: 200 });
  const log = makeNetLog([call(150)]);
  const context = { networkLog: log, stepTimeline: timeline, pollMs: 20, graceMs: 0 };
  const check = (spec) => assertNetworkRequest(mkPage2, { sequence: 4, value: JSON.stringify({ urlPattern: '/api/orders', anchorStep: 3, timeoutMs: 300, ...spec }) }, context);
  await assert.rejects(check({}), /no XHR\/fetch requests happened since step 3 \(click\)/);
  assert.equal((await check({ since: 'start' })).visualComparison.passed, true);
  await assert.rejects(check({ since: 'start', urlPattern: '/api/none' }), /saw 1 request\(s\) since the start of the run, none matched/);
  // At least so many, and the one that is still missing is waited for.
  const twice = { since: 'start', expectedCalls: { op: 'gte', value: 2 } };
  await assert.rejects(check(twice), /Expected at least 2 call\(s\) to network:\/api\/orders, saw 1/);
  setTimeout(() => log.push(call(1200)), 120);
  assert.equal((await check(twice)).visualComparison.passed, true);
  await assert.rejects(check({ expectedCalls: { op: 'gte', value: 2 } }), /at least 2 call\(s\).*saw 1/, 'since the click there is one');
  // Ten seconds of a check that came from code, whatever its own time.
  setTimeout(() => log.push(call(1300)), 700);
  await assert.rejects(check({ since: 'start', expectedCalls: { op: 'gte', value: 3 } }), /at least 3 call\(s\).*saw 2/);
  assert.equal((await assertNetworkRequest(mkPage2, { sequence: 4, code: { src: ['a.ts:1'] }, value: JSON.stringify({ urlPattern: '/api/orders', since: 'start', timeoutMs: 300, expectedCalls: { op: 'gte', value: 3 } }) }, context)).visualComparison.passed, true);
  // "Not called" as well.
  const not = (spec) => assertNetworkNotCalled(mkPage2, { sequence: 4, value: JSON.stringify({ urlPattern: '/api/orders', anchorStep: 3, ...spec }) }, { ...context, networkLog: makeNetLog([call(150)]) });
  await not({});
  await assert.rejects(not({ since: 'start' }), /was NOT called, but it was called/);
});

test('a pattern as code means it is read so by both network checks, and only when the check says so', async () => {
  const log = makeNetLog([{ ts: 100, url: 'https://example.com/transactions/public?page=1', method: 'GET', status: 200 }]);
  const context = { networkLog: log, stepTimeline: [{ sequence: 1, actionType: 'click', startTs: 50, endTs: 60 }], pollMs: 10, graceMs: 0 };
  const called = (spec) => assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ timeoutMs: 50, ...spec }) }, context).then(() => true, (err) => { assert.match(err.message, /none matched URL\/method/); return false; });
  const notCalled = (spec) => assertNetworkNotCalled(mkPage2, { sequence: 2, value: JSON.stringify(spec) }, context).then(() => true, (err) => { assert.match(err.message, /was NOT called, but it was called/); return false; });
  for (const [urlPattern, asEverywhere, asCode] of [['/transactions*', true, false], ['/transactions/*', true, true], ['/transactions/**', true, true], ['**/public', true, false], ['**/public*', true, true], ['https://example.com/*', true, false], ['https://example.com/**', true, true], ['transactions/pub', true, true], ['/transactions', true, false]]) {
    assert.deepEqual([await called({ urlPattern }), await called({ urlPattern, glob: 'code' })], [asEverywhere, asCode], urlPattern);
    assert.deepEqual([await notCalled({ urlPattern }), await notCalled({ urlPattern, glob: 'code' })], [!asEverywhere, !asCode], urlPattern);
  }
  // Where a redirect ended up is looked at too.
  log[0].finalUrl = 'https://example.com/transactions?page=1';
  assert.equal(await called({ urlPattern: '/transactions*', glob: 'code' }), true);
  assert.equal(await called({ urlPattern: '/transactions', glob: 'code' }), false, 'a query is part of the address');
});

// ── One meaning for "not visible", visible-only text, polled URL ─────────────────────────
import { JSDOM } from 'jsdom';
import { assertElementNotVisible, assertTextVisible, assertTextNotVisible, assertUrlContains, waitStableAbsence, ABSENCE_STABLE_MS, isTriggerStep } from './assertHandlers.js';
import { findVisibleTextInPage } from './textMatch.js';

// A jsdom document behind page.evaluate. jsdom has no layout: an element is visible unless
// it (or an ancestor) carries data-hidden; innerText is not implemented (textContent is used).
function domPage(html, url = 'https://x.test/') {
  const dom = new JSDOM(`<body>${html}</body>`, { url });
  const w = dom.window;
  w.Element.prototype.getBoundingClientRect = function () { const hidden = !!this.closest('[data-hidden]'); return { width: hidden ? 0 : 10, height: hidden ? 0 : 10, top: 0, left: 0, right: 10, bottom: 10 }; };
  const install = () => { global.document = w.document; global.XPathResult = w.XPathResult; global.Element = w.Element; global.getComputedStyle = w.getComputedStyle.bind(w); };
  return { dom, document: w.document, currentUrl: url, url() { return this.currentUrl; }, evaluate: async (fn, arg) => { install(); return fn(arg); }, waitForTimeout: async () => {} };
}

test('waitStableAbsence: absent for the whole window passes; a flicker or a thing that stays fails; a thrown probe restarts the window', async () => {
  assert.equal(ABSENCE_STABLE_MS, 500);
  const t0 = Date.now();
  assert.equal(await waitStableAbsence(async () => Date.now() - t0 < 300), true);
  assert.ok(Date.now() - t0 >= 800);
  let n = 0;
  assert.equal(await waitStableAbsence(async () => (n++ % 3) === 0, { timeoutMs: 1200 }), false);
  const t1 = Date.now();
  assert.equal(await waitStableAbsence(async () => true, { timeoutMs: 1000 }), false);
  assert.ok(Date.now() - t1 < 1000, 'stops once the window cannot complete in time');
  let calls = 0;
  assert.equal(await waitStableAbsence(async () => { if (++calls === 3) throw new Error('Execution context was destroyed'); return false; }, { stableMs: 300, timeoutMs: 2000 }), true);
  await assert.rejects(waitStableAbsence(async () => { throw Object.assign(new Error('bad'), { fatal: true }); }), /bad/);
});

test('assert-element-not-visible: a spinner that goes away passes, a banner that stays fails, through any selector of the chain', async () => {
  const page = domPage('<div id="spin">…</div><div id="banner">Sale</div>');
  setTimeout(() => page.document.getElementById('spin').remove(), 300);
  const t = Date.now();
  const r = await assertElementNotVisible(page, { locator_value_1: '#spin', locator_value_2: '//div[@id="spin"]' });
  assert.ok(Date.now() - t >= 800, 'not at the first instant it was absent');
  assert.deepEqual(r.locatorLog.attempts.map(a => a.outcome), ['not-found', 'not-found']);
  await assert.rejects(assertElementNotVisible(page, { locator_value_1: '#nope', locator_value_2: '#banner' }), (err) => {
    assert.match(err.message, /^It is shown on the page, but it should not be$/);
    assert.deepEqual(err.locatorLog.attempts.map(a => a.outcome), ['not-found', 'mismatch']);
    return true;
  });
  // present but hidden counts as not visible
  const hidden = domPage('<div id="spin" data-hidden>…</div>');
  assert.equal((await assertElementNotVisible(hidden, { locator_value_1: '#spin' })).locatorLog.attempts[0].outcome, 'hidden');
});

test('assert-element-not-visible: a chain where every selector is invalid is an error, not a pass', async () => {
  const page = domPage('<p>x</p>');
  await assert.rejects(assertElementNotVisible(page, { locator_value_1: '[[bad', locator_value_2: '//*[' }), /The test's ways to find this cannot be read, so it could not be checked that it is gone\. Record the step again\./);
  await assert.rejects(assertElementNotVisible(page, {}), /This step does not say what to look for on the page\. Record the step again\./);
});

test('text matcher: visible matches only, case and whitespace insensitive, split across inline elements', async () => {
  const page = domPage('<p data-hidden>Order confirmed</p><div><b>Order</b>\n   confirmed</div><input type="submit" value="Place order">');
  const has = (t) => page.evaluate(findVisibleTextInPage, t);
  assert.equal(await has('order  CONFIRMED'), true, 'the hidden first match does not hide the visible one');
  assert.equal(await has('place ORDER'), true);
  assert.equal(await has(''), false);
  const onlyHidden = domPage('<p data-hidden>Secret offer</p><p>Welcome</p>');
  assert.equal(await onlyHidden.evaluate(findVisibleTextInPage, 'Secret offer'), false);
});

test('assert-text-visible waits for the text; assert-text-not-visible ignores hidden copies and fails for visible ones', async () => {
  const page = domPage('<p data-hidden>Order confirmed</p><p id="late"></p>');
  await assertTextNotVisible(page, { value: 'Order confirmed' });
  setTimeout(() => { page.document.getElementById('late').textContent = 'Order confirmed'; }, 300);
  assert.deepEqual(await assertTextVisible(page, { value: 'order confirmed' }), { selectorUsed: 'text=order confirmed' });
  await assert.rejects(assertTextNotVisible(page, { value: 'Order confirmed' }), /The text “Order confirmed” is still on the page$/);
  await assert.rejects(assertTextVisible(page, {}), /This check has no text to look for/);
});

test('text checks: capitals count when a step that came from code says so, and only then', async () => {
  const page = domPage('<p>Order confirmed</p><div><b>Order</b> shipped</div><input type="submit" value="Place order">');
  const has = (text, matchCase) => page.evaluate(findVisibleTextInPage, matchCase ? { text, matchCase } : text);
  for (const text of ['Order  confirmed', 'Order shipped', 'Place order']) assert.deepEqual([await has(text), await has(text.toUpperCase()), await has(text, true), await has(text.toUpperCase(), true)], [true, true, true, false], text);
  await assertTextNotVisible(page, { value: 'order CONFIRMED', code: { matchCase: true } });
  await assert.rejects(assertTextNotVisible(page, { value: 'order CONFIRMED' }), /The text “order CONFIRMED” is still on the page$/);
  // What each check hands to the page.
  const asked = [];
  const ask = { evaluate: async (_fn, looked) => { asked.push(looked); return looked !== 'gone'; } };
  for (const code of [undefined, null, { matchCase: false }, { matchCase: true }]) await assertTextVisible(ask, { value: 'Paid', code });
  assert.deepEqual(asked, ['Paid', 'Paid', 'Paid', { text: 'Paid', matchCase: true }]);
});

test('assert-url-contains polls up to the assert timeout instead of looking once', async () => {
  const page = domPage('', 'https://x.test/login');
  setTimeout(() => { page.currentUrl = 'https://x.test/orders/1'; }, 300);
  await assertUrlContains(page, { value: '/orders/' });
  const t = Date.now();
  await assert.rejects(assertUrlContains(page, { value: '/never' }, { timeoutMs: 400 }), /The page address does not contain “\/never”: it is https:\/\/x\.test\/orders\/1$/);
  assert.ok(Date.now() - t >= 400);
});

test('a wait-for-url or dialog step is not what triggered a request', () => {
  assert.equal(isTriggerStep({ actionType: 'wait-for-url' }), false);
  assert.equal(isTriggerStep({ actionType: 'dialog' }), false);
  assert.equal(isTriggerStep({ actionType: 'press' }), true);
  const timeline = [{ sequence: 1, actionType: 'click', startTs: 100, endTs: 200 }, { sequence: 2, actionType: 'wait-for-url', startTs: 300, endTs: 900 }];
  assert.equal(stepWindowFor(3, timeline, {}).anchorSequence, 1);
});

test('a wait for an answer is over when there is one, or when none will come', async () => {
  const log = (over) => [{ ts: 10, url: 'https://x/api/save', method: 'POST', status: null, ...over }];
  const ask = (entries, spec = {}) => assertNetworkRequest(null, { sequence: 2, value: JSON.stringify({ urlPattern: '/api/save', glob: 'code', answered: true, timeoutMs: 50, ...spec }) }, { networkLog: entries, stepTimeline: [], pollMs: 10 });
  await assert.rejects(ask(log()), /none matched|saw/); assert.equal((await ask(log(), { answered: undefined })).visualComparison.passed, true, 'without it the request alone is enough');
  for (const over of [{ status: 201 }, { status: 500 }, { status: 0, error: 'net::ERR_FAILED' }]) assert.equal((await ask(log(over))).visualComparison.passed, true, JSON.stringify(over));
});

test('assertNetworkRequest: another message to the same address with other content is no warning', async () => {
  const log = makeNetLog(['Welcome', 'Results'].map((name, i) => ({ ts: 100 + i, url: 'https://example.com/v1/interact', method: 'POST', status: 200, requestBody: JSON.stringify({ name }), responseBody: '{}' })));
  const r = await assertNetworkRequest(mkPage2, { sequence: 2, value: JSON.stringify({ urlPattern: '*/v1/interact*', checks: [{ field: 'requestBody', path: '$.name', op: 'equals', value: 'Results' }] }) }, { networkLog: log, stepTimeline: [{ sequence: 1, actionType: 'click', startTs: 50, endTs: 60 }], pollMs: 10 });
  assert.ok(!r.warned);
});
