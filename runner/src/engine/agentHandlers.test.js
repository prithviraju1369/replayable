import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleStorageSnapshot, assertCookie, assertStorage, handleSwitchTab, handleCloseTab } from './agentHandlers.js';

function spec(obj) { return { value: JSON.stringify(obj) }; }

function makeContext(cookies = [], pages = []) {
  return {
    cookies: async () => cookies,
    pages: () => pages,
    waitForEvent: async () => null,
  };
}

function makePage(name, store = {}) {
  const page = {
    name,
    brought: false,
    closed: false,
    bringToFront: async () => { page.brought = true; },
    waitForLoadState: async () => {},
    close: async () => { page.closed = true; },
    evaluate: async (fn, [scope, key]) => (store[scope] ?? {})[key] ?? null,
  };
  return page;
}

test('storage-snapshot: passes without touching the page', async () => {
  assert.deepEqual(await handleStorageSnapshot(), { selectorUsed: null });
});

test('assert-cookie: present with matching value passes; wrong value or missing fails', async () => {
  const ctx = makeContext([{ name: 'session', value: 'abc', domain: 'x.test' }]);
  await assertCookie({}, spec({ name: 'session', exists: true }), { context: ctx });
  await assertCookie({}, spec({ name: 'session', exists: true, expectedValue: 'abc' }), { context: ctx });
  await assert.rejects(assertCookie({}, spec({ name: 'session', expectedValue: 'zzz' }), { context: ctx }), (e) => /does not hold the value the step expects/.test(e.message) && !/abc|zzz/.test(e.message));
  await assert.rejects(assertCookie({}, spec({ name: 'nope' }), { context: ctx }), /The cookie “nope” is not set$/);
});

test('assert-cookie: recorded as absent → fails only if the cookie now exists', async () => {
  await assertCookie({}, spec({ name: 'gone', exists: false }), { context: makeContext([]) });
  await assert.rejects(
    assertCookie({}, spec({ name: 'gone', exists: false }), { context: makeContext([{ name: 'gone', value: '1' }]) }),
    /The cookie “gone” is set, but it should not be$/
  );
});

test('assert-cookie: unreadable spec is a clear error', async () => {
  await assert.rejects(assertCookie({}, { value: '{not json' }, { context: makeContext() }), /The settings of this step cannot be read/);
});

test('assert-storage: localStorage and sessionStorage, exists / expectedValue / absent', async () => {
  const page = makePage('p', { localStorage: { token: 't1' }, sessionStorage: { flag: 'on' } });
  await assertStorage(page, spec({ scope: 'localStorage', key: 'token' }));
  await assertStorage(page, spec({ scope: 'localStorage', key: 'token', expectedValue: 't1' }));
  await assertStorage(page, spec({ scope: 'sessionStorage', key: 'flag', expectedValue: 'on' }));
  await assertStorage(page, spec({ scope: 'localStorage', key: 'missing', exists: false }));
  await assert.rejects(assertStorage(page, spec({ scope: 'localStorage', key: 'missing' })), /The stored value “missing” \(localStorage\) is not set$/);
  await assert.rejects(assertStorage(page, spec({ scope: 'localStorage', key: 'token', expectedValue: 'xyz' })), (e) => /does not hold the value the step expects/.test(e.message) && !/t1|xyz/.test(e.message));
  await assert.rejects(assertStorage(page, spec({ scope: 'localStorage', key: 'token', exists: false })), /The stored value “token” \(localStorage\) is set, but it should not be$/);
});

test('switch-tab: brings the target page to front and hands it back as the active page', async () => {
  const p0 = makePage('p0'); const p1 = makePage('p1');
  const result = await handleSwitchTab(p0, spec({ from_tab_index: 0, to_tab_index: 1, tab_index: 1 }), { context: makeContext([], [p0, p1]) });
  assert.equal(result.page, p1);
  assert.equal(p1.brought, true);
  assert.equal(result.selectorUsed, null);
});

test('switch-tab: waits once for a late-opening tab, then errors if it never appears', async () => {
  const p0 = makePage('p0'); const p1 = makePage('p1');
  let waited = false;
  const ctx = { cookies: async () => [], pages: () => (waited ? [p0, p1] : [p0]), waitForEvent: async () => { waited = true; return p1; } };
  const result = await handleSwitchTab(p0, spec({ tab_index: 1 }), { context: ctx });
  assert.equal(result.page, p1);
  await assert.rejects(handleSwitchTab(p0, spec({ tab_index: 5 }), { context: makeContext([], [p0]) }), /There is no tab number 6 to switch to \(open tabs: 1\)$/);
});

test('close-tab: closes the indexed tab and returns a still-open page', async () => {
  const p0 = makePage('p0'); const p1 = makePage('p1');
  const live = [p0, p1];
  const ctx = { cookies: async () => [], pages: () => live.filter(p => !p.closed), waitForEvent: async () => null };
  const result = await handleCloseTab(p1, spec({ tab_index: 1 }), { context: ctx });
  assert.equal(p1.closed, true);
  assert.equal(result.page, p0);
  await assert.rejects(handleCloseTab(p0, spec({ tab_index: 0 }), { context: ctx }), /last open tab/);
});

// ── Tabs named by opening order (`tab_ordinal`), as the Chrome extension records them ──
function makeTab(name) {
  const page = makePage(name);
  page.isClosed = () => page.closed;
  return page;
}

test('switch-tab by ordinal: the tab that opened n-th, whatever closed since', async () => {
  const [t0, t1, t2] = [makeTab('t0'), makeTab('t1'), makeTab('t2')];
  t1.closed = true; // context.pages() is now [t0, t2]: the live index of t2 is 1, its ordinal 2
  const ctx = { context: makeContext([], [t0, t2]), tabs: [t0, t1, t2] };
  const result = await handleSwitchTab(t0, spec({ to_tab_index: 1, tab_ordinal: 2 }), ctx);
  assert.equal(result.page, t2);
  assert.equal(t2.brought, true);
});

test('switch-tab by ordinal: waits for a tab that is still opening; a closed or never-opened tab is a clear failure', async () => {
  const [t0, t1] = [makeTab('t0'), makeTab('t1')];
  const tabs = [t0];
  setTimeout(() => tabs.push(t1), 150);
  assert.equal((await handleSwitchTab(t0, spec({ to_tab_index: 1, tab_ordinal: 1 }), { context: makeContext([], [t0]), tabs })).page, t1);
  t1.closed = true;
  await assert.rejects(handleSwitchTab(t0, spec({ to_tab_index: 1, tab_ordinal: 1 }), { context: makeContext([], [t0]), tabs }), /Tab 2 of this test has been closed/);
});

test('switch-tab of a step that came from code waits longer: it comes sooner after the click that opens the tab', async () => {
  const late = (code) => {
    const [t0, t1] = [makeTab('t0'), makeTab('t1')]; const tabs = [t0];
    setTimeout(() => tabs.push(t1), 5800);
    return handleSwitchTab(t0, { ...spec({ tab_ordinal: 1 }), ...(code ? { code } : {}) }, { context: makeContext([], [t0]), tabs }).then(r => r.page === t1, err => err.message.slice(0, 41));
  };
  assert.deepEqual(await Promise.all([late({ src: ['a.ts:1'] }), late(null)]), [true, 'Tab 2 of this test never opened (tabs ope']);
});

test('close-tab by ordinal with if_open: closes an open tab, passes for one that closed itself, continues in the opener', async () => {
  const [t0, t1] = [makeTab('t0'), makeTab('t1')];
  const tabs = [t0, t1];
  const first = await handleCloseTab(t1, spec({ tab_index: 1, tab_ordinal: 1, if_open: true }), { context: makeContext([], tabs), tabs });
  assert.equal(t1.closed, true);
  assert.equal(first.page, t0);
  assert.equal(t0.brought, true);
  // Again: it is already gone (a popup that closed itself at replay), which is what was recorded.
  const again = await handleCloseTab(t0, spec({ tab_index: 1, tab_ordinal: 1, if_open: true }), { context: makeContext([], [t0]), tabs });
  assert.equal(again.page, t0);
  await assert.rejects(handleCloseTab(t0, spec({ tab_index: 1, tab_ordinal: 1 }), { context: makeContext([], [t0]), tabs }), /already closed/);
  await assert.rejects(handleCloseTab(t0, spec({ tab_index: 0, tab_ordinal: 0, if_open: true }), { context: makeContext([], [t0]), tabs }), /last open tab/);
  await assert.rejects(handleCloseTab(t0, spec({ tab_index: 3, tab_ordinal: 3, if_open: true }), { context: makeContext([], [t0]), tabs }), /Tab 4 of this test never opened/);
});

test('a step without tab_ordinal (the agent\'s) still uses the live index', async () => {
  const [t0, t1, t2] = [makeTab('t0'), makeTab('t1'), makeTab('t2')];
  const result = await handleSwitchTab(t0, spec({ to_tab_index: 1 }), { context: makeContext([], [t0, t2]), tabs: [t0, t1, t2] });
  assert.equal(result.page, t2);
});
