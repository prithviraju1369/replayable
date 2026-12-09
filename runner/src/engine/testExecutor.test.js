import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-executor-test-${process.pid}`);
const { executeJob, slotUsage, navigationSettleFor, watchNavigationStart, jobEngine, launchOptionsFor, stepDelayOf, pauseAfterStep, MAX_STEP_DELAY_MS, stepLimitMs, STEP_LIMIT_MS, hungMessage, afterHungMessage } = await import('./testExecutor.js');

// A browser good enough for `wait`, `dialog` and `fill` steps: no network capture (the
// page has no CDP), no real screenshots. Like a real one, it says `disconnected` when it is
// closed. `fill`: what typing does; `closeHangs`: a browser that never answers its close.
function fakeBrowser({ fill = null, closeHangs = false } = {}) {
  const state = { closed: 0, pages: 0 };
  const gone = [];
  const page = {
    on() {}, off() {}, url: () => 'about:blank', isClosed: () => false, mainFrame: () => ({}),
    context: () => context,
    waitForTimeout: (ms) => new Promise(r => setTimeout(r, Math.min(ms, 5))),
    waitForLoadState: async () => {}, waitForNavigation: async () => null,
    screenshot: async () => {}, title: async () => '', evaluate: async () => { throw new Error('the fake page cannot evaluate'); }, content: async () => '',
    addInitScript: async () => {}, exposeFunction: async () => {}, route: async () => {},
    locator: () => { const l = { first: () => l, count: async () => 1, isVisible: async () => true, fill: fill || (async () => { state.filled = true; }), innerText: async () => '' }; return l; },
  };
  const context = { newPage: async () => { state.pages++; return page; }, pages: () => [page], on() {}, newCDPSession: async () => { throw new Error('no CDP in the fake'); } };
  const browser = {
    newContext: async () => context,
    on: (event, fn) => { if (event === 'disconnected') gone.push(fn); },
    close: async () => { state.closed++; gone.forEach(fn => fn()); if (closeHangs) await new Promise(() => {}); },
  };
  return { browser, page, state, launchBrowser: async () => browser };
}
const waits = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i + 1}`, sequence: i + 1, action_type: 'wait', value: '1' }));
const collector = (over = {}) => {
  const seen = [];
  return { seen, reporter: { stepResult: async (_r, res) => { seen.push(`${res.sequence}:${res.status}`); await over.stepResult?.(res); }, runStatus: async (_r, s) => { seen.push(s); await over.runStatus?.(s); } } };
};

test('a reporter that throws on the first status does not leak the slot (later jobs used to hang)', async () => {
  const reporter = { stepResult: async () => {}, runStatus: async (_r, s) => { if (s === 'running') throw new Error('backend down'); } };
  for (let i = 0; i < 5; i++) {
    const f = fakeBrowser();
    await assert.rejects(executeJob({ runId: `leak-${i}`, actions: waits(1) }, { reporter, launchBrowser: f.launchBrowser }), /backend down/);
    assert.equal(f.state.pages, 0, 'no browser work after the failed status');
  }
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
  const f = fakeBrowser(); const c = collector();
  assert.deepEqual(await executeJob({ runId: 'after-leak', actions: waits(2) }, { reporter: c.reporter, launchBrowser: f.launchBrowser }), { failed: false });
  assert.deepEqual(c.seen, ['running', '1:passed', '2:passed', 'completed']);
});

test('STALE_ATTEMPT from a step report stops at once: browser closed, nothing further reported, code kept', async () => {
  const f = fakeBrowser();
  const c = collector({ stepResult: async (res) => { if (res.sequence === 2) throw Object.assign(new Error('stale'), { code: 'STALE_ATTEMPT' }); } });
  await assert.rejects(executeJob({ runId: 'stale-step', actions: waits(4) }, { reporter: c.reporter, launchBrowser: f.launchBrowser }), (err) => err.code === 'STALE_ATTEMPT');
  assert.deepEqual(c.seen, ['running', '1:passed', '2:passed'], 'no step 3, no failed status');
  assert.equal(f.state.closed, 1); assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('STALE_ATTEMPT from the first or the final status is rethrown without a "failed" report', async () => {
  for (const at of ['running', 'completed']) {
    const f = fakeBrowser();
    const c = collector({ runStatus: async (s) => { if (s === at) throw Object.assign(new Error('stale'), { code: 'STALE_ATTEMPT' }); } });
    await assert.rejects(executeJob({ runId: `stale-${at}`, actions: waits(1) }, { reporter: c.reporter, launchBrowser: f.launchBrowser }), (err) => err.code === 'STALE_ATTEMPT');
    assert.ok(!c.seen.includes('failed'), c.seen.join());
    assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
  }
});

test('an aborted signal stops between steps with code STALE_ATTEMPT and reports nothing more', async () => {
  const f = fakeBrowser(); const ac = new AbortController();
  const c = collector({ stepResult: async (res) => { if (res.sequence === 2) ac.abort(); } });
  await assert.rejects(executeJob({ runId: 'aborted', actions: waits(5) }, { reporter: c.reporter, signal: ac.signal, launchBrowser: f.launchBrowser }), (err) => err.code === 'STALE_ATTEMPT');
  assert.deepEqual(c.seen, ['running', '1:passed', '2:passed']);
  assert.equal(f.state.closed, 1);
  // already aborted: nothing is reported or launched
  const g = fakeBrowser(); const d = collector(); const done = new AbortController(); done.abort();
  await assert.rejects(executeJob({ runId: 'aborted-early', actions: waits(1) }, { reporter: d.reporter, signal: done.signal, launchBrowser: g.launchBrowser }), (err) => err.code === 'STALE_ATTEMPT');
  assert.deepEqual(d.seen, []); assert.equal(g.state.pages, 0); assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('a reporter failure that is not stale fails the run as before, still closing the browser and freeing the slot', async () => {
  const f = fakeBrowser();
  const c = collector({ stepResult: async (res) => { if (res.sequence === 1) throw new Error('500 after retries'); }, runStatus: async (s) => { if (s === 'failed') throw new Error('still down'); } });
  await assert.rejects(executeJob({ runId: 'report-fail', actions: waits(3) }, { reporter: c.reporter, launchBrowser: f.launchBrowser }), /500 after retries/);
  assert.deepEqual(c.seen, ['running', '1:passed', 'failed']);
  assert.equal(f.state.closed, 1); assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('every step yields exactly one result: an undefined variable fails its step unexecuted, a dialog step without a dialog fails', async () => {
  const f = fakeBrowser(); const results = [];
  const reporter = { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {} };
  const actions = [
    { id: 'a1', sequence: 1, action_type: 'fill', locator_value_1: '#pw', value: '{{PASSWORD}}' },
    { id: 'a2', sequence: 2, action_type: 'wait', value: '1' },
    { id: 'a3', sequence: 3, action_type: 'teleport' },
    { id: 'a4', sequence: 4, action_type: 'fill', locator_value_1: '#user', value: '{{USER}}' },
  ];
  const out = await executeJob({ runId: 'vars', actions, variables: { USER: 'ada' } }, { reporter, launchBrowser: f.launchBrowser });
  assert.equal(out.failed, true);
  assert.deepEqual(results.map(r => `${r.sequence}:${r.status}`), ['1:failed', '2:passed', '3:failed', '4:passed']);
  assert.equal(results[0].errorMessage, 'Variable {{PASSWORD}} is not defined for this run');
  assert.equal(results[2].errorMessage, 'Unknown action type: teleport');
  assert.equal(f.state.filled, true, 'only the defined one was typed');
});

// ── replay speed (job.stepDelayMs) ────────────────────────────────────────────────────
test('stepDelayOf: bounded to 0..5000, never on BrowserStack, never when the caller forbids it', () => {
  assert.equal(MAX_STEP_DELAY_MS, 5000);
  for (const none of [undefined, null, 0, -5, 'abc', NaN, {}]) assert.equal(stepDelayOf({ stepDelayMs: none }), 0);
  assert.equal(stepDelayOf({}), 0); assert.equal(stepDelayOf(null), 0);
  assert.equal(stepDelayOf({ stepDelayMs: 1000 }), 1000); assert.equal(stepDelayOf({ stepDelayMs: '750' }), 750);
  assert.equal(stepDelayOf({ stepDelayMs: 60000 }), 5000, 'a tampered job cannot hold a worker for a minute a step');
  assert.equal(stepDelayOf({ stepDelayMs: 1000, grid: { provider: 'browserstack' } }), 0);
  assert.equal(stepDelayOf({ stepDelayMs: 1000 }, { allowStepDelay: false }), 0, 'the hosted pool');
});

test('pauseAfterStep: none after the last step, none before a network check', () => {
  const actions = [{ action_type: 'click' }, { action_type: 'assert-network-request' }, { action_type: 'assert-network-not-called' }, { action_type: 'fill' }, { action_type: 'assert-text-visible' }];
  assert.deepEqual(actions.map((_a, i) => pauseAfterStep(actions, i, 1000)), [0, 0, 1000, 1000, 0]);
  assert.deepEqual(actions.map((_a, i) => pauseAfterStep(actions, i, 0)), [0, 0, 0, 0, 0]);
});

test('a slow run pauses after each step but the last, and no step\'s reported time includes the pause', async () => {
  const run = async (job, options = {}) => {
    const f = fakeBrowser(); const results = [];
    const reporter = { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {} };
    const t0 = Date.now();
    const out = await executeJob({ runId: `speed-${Math.random()}`, actions: waits(4), ...job }, { reporter, launchBrowser: f.launchBrowser, ...options });
    return { wall: Date.now() - t0, results, out };
  };
  const normal = await run({});
  const slow = await run({ stepDelayMs: 200 });
  assert.deepEqual(slow.results.map(r => `${r.sequence}:${r.status}`), ['1:passed', '2:passed', '3:passed', '4:passed']);
  assert.ok(slow.wall >= normal.wall + 550, `three pauses of 200 ms: normal ${normal.wall} ms, slow ${slow.wall} ms`);
  assert.ok(slow.wall < normal.wall + 800 + 300, `no pause after the last step: normal ${normal.wall} ms, slow ${slow.wall} ms`);
  const reported = (r) => r.results.reduce((sum, x) => sum + x.executionTimeMs, 0);
  assert.ok(reported(slow) < reported(normal) + 150, `reported time is the steps' own: normal ${reported(normal)} ms, slow ${reported(slow)} ms`);
  for (const r of slow.results) assert.ok(r.executionTimeMs < 200, `step ${r.sequence} reported ${r.executionTimeMs} ms`);
  const hosted = await run({ stepDelayMs: 200 }, { allowStepDelay: false });
  assert.ok(hosted.wall < normal.wall + 300, `the hosted pool ignores it: ${hosted.wall} ms`);
});

test('a lost lease ends the pause at once', async () => {
  const f = fakeBrowser(); const ac = new AbortController(); const c = collector();
  setTimeout(() => ac.abort(), 150);
  const t0 = Date.now();
  await assert.rejects(executeJob({ runId: 'speed-abort', actions: waits(3), stepDelayMs: 5000 }, { reporter: c.reporter, signal: ac.signal, launchBrowser: f.launchBrowser }), (err) => err.code === 'STALE_ATTEMPT');
  assert.ok(Date.now() - t0 < 2500, `stopped after ${Date.now() - t0} ms, not after the 5 s pause`);
  assert.deepEqual(c.seen, ['running', '1:passed']);
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('navigationSettleFor: click and Enter wait for a late navigation, dblclick/check/other keys only watch briefly', () => {
  const s = (action_type, value) => navigationSettleFor({ action_type, value });
  assert.equal(s('click'), 'full'); assert.equal(s('press', 'Enter'), 'full'); assert.equal(s('press', 'Shift+Enter'), 'full'); assert.equal(s('press', 'Meta+Enter'), 'full');
  assert.equal(s('press', 'ArrowDown'), 'light'); assert.equal(s('dblclick'), 'light'); assert.equal(s('check', 'true'), 'light');
  assert.equal(s('hover'), null); assert.equal(s('wait-for-url', '/x'), null); assert.equal(s('fill', 'x'), null);
  // A step that came from code goes on soon, also once its selectors are learned; without code nothing changes.
  const c = (action_type, value, code = { src: ['a.ts:1'] }) => navigationSettleFor({ action_type, value, code });
  assert.deepEqual([c('click'), c('press', 'Enter'), c('press', 'Control+Enter'), c('click', null, { locator: { css: '#a' }, learned: ['#a'] }), c('press', 'ArrowDown'), c('dblclick'), c('fill', 'x')], ['light', 'light', 'light', 'light', 'light', 'light', null]);
  assert.deepEqual([c('click', null, null), c('click', null, 'x'), c('press', 'Enter', null)], ['full', 'full', 'full']);
});

test('a navigation that began is waited for until the new page is there, after a step that came from code', async () => {
  const main = {}, request = (frame = main, nav = true) => ({ isNavigationRequest: () => nav, frame: () => frame });
  const nav = request(), answer = (status) => ({ request: () => nav, status: () => status });
  // Each event as [after how many ms, its name, what it is about]; before 0: the step's own doing, over by then.
  const settled = async (arrive, ...events) => {
    const loads = []; const page = Object.assign(new EventEmitter(), { mainFrame: () => main, waitForLoadState: async (s) => { loads.push(s); } });
    const watch = watchNavigationStart(page, { arrive });
    for (const [ms, name, about] of events) if (ms < 0) page.emit(name, about); else setTimeout(() => page.emit(name, about), ms);
    const t = Date.now(); await watch.settle(); const ms = Date.now() - t;
    assert.equal(page.eventNames().length, 0, 'nobody listens any more');
    return `${ms < 450 ? 'at once' : ms < 1100 ? 'a moment' : ms < 4000 ? 'arrived' : 'too long'}${loads.length ? `, then ${loads}` : ''}`;
  };
  const cases = {
    'nothing happens': [[], 'a moment', 'a moment'],
    'asked for in that moment, long in coming': [[[100, 'request', nav], [1500, 'framenavigated', main]], 'arrived, then domcontentloaded', 'at once, then domcontentloaded'],
    'by way of another address': [[[50, 'request', request()], [300, 'request', nav], [1500, 'framenavigated', main]], 'arrived, then domcontentloaded', 'at once, then domcontentloaded'],
    'there already when the step was done': [[[-1, 'request', nav], [-1, 'framenavigated', main]], 'a moment, then domcontentloaded', 'at once, then domcontentloaded'],
    'the step before\'s was there, its own comes': [[[-1, 'framenavigated', main], [300, 'request', nav], [1500, 'framenavigated', main]], 'arrived, then domcontentloaded', 'at once, then domcontentloaded'],
    'an answer without a page': [[[100, 'request', nav], [200, 'response', answer(204)]], 'a moment, then domcontentloaded', 'at once, then domcontentloaded'],
    'a page as the answer': [[[100, 'request', nav], [200, 'response', answer(200)], [1500, 'framenavigated', main]], 'arrived, then domcontentloaded', 'at once, then domcontentloaded'],
    'an error': [[[100, 'request', nav], [250, 'requestfailed', nav]], 'a moment, then domcontentloaded', 'at once, then domcontentloaded'],
    'a file': [[[100, 'request', nav], [250, 'download']], 'a moment, then domcontentloaded', 'at once, then domcontentloaded'],
    'the tab closes': [[[100, 'request', nav], [250, 'close']], 'a moment, then domcontentloaded', 'at once, then domcontentloaded'],
    'a frame, a picture': [[[100, 'request', request({})], [150, 'request', request(main, false)], [200, 'framenavigated', {}]], 'a moment', 'a moment'],
  };
  const seen = await Promise.all(Object.entries(cases).map(async ([name, [events]]) => [name, await settled(true, ...events), await settled(false, ...events)]));
  assert.deepEqual(seen, Object.entries(cases).map(([name, [, code, recorded]]) => [name, code, recorded]));
  // In a run: for a step that came from code, and for no other.
  const took = async (code) => {
    const f = fakeBrowser(); const events = new EventEmitter(); const c = statusCollector();
    const page = await (await f.browser.newContext()).newPage();
    Object.assign(page, { on: events.on.bind(events), off: events.off.bind(events), mainFrame: () => main, keyboard: { press: async () => { setTimeout(() => events.emit('request', nav), 100); setTimeout(() => events.emit('framenavigated', main), 1500); } } });
    await executeJob({ runId: 'arrive', actions: [{ id: 'a', sequence: 1, action_type: 'press', value: 'ArrowDown', code }] }, { reporter: c.reporter, launchBrowser: f.launchBrowser, networkCapture: false, slot: false });
    return c.results[0].executionTimeMs >= 1400;
  };
  assert.deepEqual(await Promise.all([took({ src: ['a.ts:1'] }), took(null)]), [true, false]);
});

test('a step that came from code and had the page replaced under it is done again on the page that came, unless it had done something', async () => {
  const gone = 'page.evaluate: Execution context was destroyed, most likely because of a navigation', early = 'keyboard.press: Protocol error (DOM.scrollIntoViewIfNeeded): Cannot find context with specified id\nCall log:';
  // A page whose first answers are these failures: how the step ended, and how often it was tried.
  const run = async (action_type, failures, code = { src: ['a.ts:1'] }) => {
    const f = fakeBrowser(); const c = statusCollector(); let tried = 0;
    const page = await (await f.browser.newContext()).newPage();
    const answer = async () => { const said = failures[tried++]; if (said) throw new Error(said); };
    page.evaluate = (fn) => (/scrollTo/.test(String(fn)) ? answer() : Promise.resolve('')); page.keyboard = { press: answer };
    await executeJob({ runId: 'again', actions: [{ id: 'a', sequence: 1, action_type, value: action_type === 'press' ? 'a' : '{"x":0,"y":9}', code }] }, { reporter: c.reporter, launchBrowser: f.launchBrowser, networkCapture: false, slot: false });
    return [c.results[0].status, tried];
  };
  assert.deepEqual(await Promise.all([run('scroll', [gone]), run('scroll', [gone, gone]), run('scroll', [gone, gone, gone]), run('scroll', [gone], null), run('scroll', ['page.evaluate: something else']), run('scroll', ['It should say “Execution context was destroyed”'])]),
    [['passed', 2], ['passed', 3], ['failed', 3], ['failed', 1], ['failed', 1], ['failed', 1]]);
  // A key is pressed once: again only when the first try had not come so far.
  assert.deepEqual(await Promise.all([run('press', ['keyboard.press: Execution context was destroyed']), run('press', [early]), run('press', ['frame.waitForTimeout: Frame was detached']), run('press', [early], null)]), [['failed', 1], ['passed', 2], ['passed', 2], ['failed', 1]]);
});

test('a guard that failed: no later step is run, each is reported as skipped with the reason, and the run failed', async () => {
  const run = async (actions, job = {}) => {
    const f = fakeBrowser(); const c = statusCollector(); let shots = 0;
    const page = f.browser.newContext; f.browser.newContext = async () => { const context = await page(); const p = await context.newPage(); p.screenshot = async () => { shots++; }; return context; };
    const out = await executeJob({ runId: `guard-${Math.random().toString(36).slice(2)}`, actions: actions.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a })), ...job }, { reporter: c.reporter, launchBrowser: f.launchBrowser });
    return { out, results: c.results, last: c.statuses.at(-1).s, shape: c.results.map(r => r.status), shots };
  };
  const ok = { action_type: 'wait', value: '1' }, bad = { action_type: 'teleport' }, guard = { code: { guard: true } };
  const r = await run([ok, { ...bad, ...guard }, ok, bad, { ...ok, ...guard }]);
  assert.equal(r.out.failed, true); assert.equal(r.last, 'failed');
  assert.deepEqual(r.shape, ['passed', 'failed', 'skipped', 'skipped', 'skipped']);
  assert.equal(r.results[1].errorMessage, 'Unknown action type: teleport');
  assert.deepEqual(r.results[2], { actionId: 's3', sequence: 3, status: 'skipped', screenshotPath: null, errorMessage: 'Not run: step 2 before it guards the rest of the test, and it failed.', selectorUsed: null, visualComparison: { kind: 'guard', skipped: true, step: 2 }, executionTimeMs: 0 });
  assert.deepEqual(r.results.slice(2).map(x => [x.sequence, x.errorMessage]), [3, 4, 5].map(n => [n, 'Not run: step 2 before it guards the rest of the test, and it failed.']));
  assert.equal(r.shots, 2, 'no picture of a step that was not run');
  // A guard that passes changes nothing, nor one that only warns, nor a failing step that is none.
  assert.deepEqual((await run([{ ...ok, ...guard }, ok, bad, ok])).shape, ['passed', 'passed', 'failed', 'passed']);
  assert.deepEqual((await run([{ ...bad, ...guard, warn_only: true }, ok])).shape, ['warned', 'passed']);
  assert.deepEqual((await run([{ ...bad, code: { guard: 'yes' } }, { ...bad, code: { src: ['a.ts:1'] } }, ok])).shape, ['failed', 'failed', 'passed']);
  // Not run itself: nothing to guard with. A later try of the test begins anew.
  assert.deepEqual((await run([{ ...bad, ...guard, when_keys: ['c1'] }, ok])).shape, ['skipped', 'passed']);
  assert.deepEqual((await run([ok, ok])).shape, ['passed', 'passed']);
  // "Slow" replay does not pause after it.
  const t = Date.now();
  await run([{ ...bad, ...guard }, ok, ok], { stepDelayMs: 3000 });
  assert.ok(Date.now() - t < 2500, `${Date.now() - t} ms`);
});

// ── a step that does not end (stepLimitMs) ────────────────────────────────────────────
const never = () => new Promise(() => {});
const runOf = async (actions, { browser = fakeBrowser(), ...options } = {}) => {
  const c = statusCollector(); const closedWhen = [];
  const reporter = { ...c.reporter, stepResult: async (r, res) => { closedWhen.push(browser.state.closed); await c.reporter.stepResult(r, res); } };
  const t = Date.now();
  const out = await executeJob({ runId: `limit-${Math.random().toString(36).slice(2)}`, actions: actions.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a })) }, { reporter, launchBrowser: browser.launchBrowser, ...options });
  return { out, ms: Date.now() - t, results: c.results, shape: c.results.map(r => `${r.sequence}:${r.status}`), last: c.statuses.at(-1).s, state: browser.state, closedWhen };
};
const typing = { action_type: 'fill', locator_value_1: '#user', value: 'ada' }, pause = { action_type: 'wait', value: '1' };

test('a step that does not end is failed at its limit, the browser is closed once, the steps after it are not tried, and the place is freed', async () => {
  for (const warnOnly of [false, true]) {
    const r = await runOf([{ ...typing, warn_only: warnOnly }, pause, pause], { browser: fakeBrowser({ fill: never }), limitOf: () => 300 });
    assert.deepEqual(r.shape, ['1:failed', '2:skipped', '3:skipped'], `warn-only ${warnOnly}: the rest cannot run, also after a step that only warns`);
    assert.equal(r.last, 'failed'); assert.equal(r.out.failed, true);
    assert.deepEqual(r.results[0], { actionId: 's1', sequence: 1, status: 'failed', screenshotPath: null, errorMessage: 'This step did not end within 1 second, so it was stopped and the browser was closed.', selectorUsed: null, locatorLog: null, visualComparison: null, executionTimeMs: r.results[0].executionTimeMs });
    assert.ok(r.results[0].executionTimeMs >= 290 && r.ms < 2000, `stopped at the limit: ${r.results[0].executionTimeMs} ms`);
    // The browser says `disconnected` when it closes: the steps after it are still "not tried", never "failed".
    for (const later of r.results.slice(1)) assert.deepEqual(later, { actionId: `s${later.sequence}`, sequence: later.sequence, status: 'skipped', screenshotPath: null, errorMessage: 'Not run: step 1 did not end, so the browser was closed.', selectorUsed: null, visualComparison: { kind: 'guard', skipped: true, step: 1, hung: true }, executionTimeMs: 0 });
    assert.equal(r.state.closed, 1, 'closed once'); assert.deepEqual(r.closedWhen, [1, 1, 1], 'closed at the limit, before the step is reported');
    assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
  }
  // The limit is in the sentence as it was.
  assert.equal(hungMessage(STEP_LIMIT_MS), 'This step did not end within 10 minutes, so it was stopped and the browser was closed.');
  assert.equal(hungMessage(1320000), 'This step did not end within 22 minutes, so it was stopped and the browser was closed.');
  assert.equal(afterHungMessage(7), 'Not run: step 7 did not end, so the browser was closed.');
});

test('a step that ends after its limit adds no second result; one that ends in time is reported as it always was', async () => {
  const late = fakeBrowser({ fill: () => new Promise(r => setTimeout(r, 400)) });
  const r = await runOf([typing, pause], { browser: late, limitOf: () => 150 });
  await new Promise(res => setTimeout(res, 600));
  assert.deepEqual(r.shape, ['1:failed', '2:skipped'], 'one result for each step');
  // A step well within its limit: the very result of a run without one.
  const quick = fakeBrowser({ fill: () => new Promise(res => setTimeout(res, 20)) });
  const within = await runOf([typing, pause], { browser: quick, limitOf: () => 200 });
  const usual = await runOf([typing, pause], { browser: fakeBrowser({ fill: () => new Promise(res => setTimeout(res, 20)) }) });
  // Field for field, apart from the times it took and the run's own folder.
  const shown = (x) => x.results.map(({ executionTimeMs, screenshotPath, locatorLog, ...rest }) => ({ ...rest, picture: String(screenshotPath).split('/').pop(), locatorLog: locatorLog && { ...locatorLog, durationMs: typeof locatorLog.durationMs } }));
  assert.deepEqual(shown(within), shown(usual));
  assert.deepEqual(shown(within).map(x => [x.status, x.picture, x.errorMessage]), [['passed', 'step-001.png', undefined], ['passed', 'step-002.png', undefined]]);
  assert.equal(within.last, 'completed');
});

test('a browser that never answers its close does not hold the run or its place', async () => {
  const hanging = await runOf([typing, pause], { browser: fakeBrowser({ fill: never, closeHangs: true }), limitOf: () => 150, closeMs: 200 });
  assert.deepEqual(hanging.shape, ['1:failed', '2:skipped']); assert.equal(hanging.last, 'failed');
  assert.ok(hanging.ms < 1500, `${hanging.ms} ms`); assert.equal(hanging.state.closed, 1);
  // At the end of a run that went well, too.
  const ended = await runOf([pause], { browser: fakeBrowser({ closeHangs: true }), closeMs: 200 });
  assert.deepEqual(ended.shape, ['1:passed']); assert.equal(ended.last, 'completed'); assert.ok(ended.ms < 1500, `${ended.ms} ms`);
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('a BrowserStack run whose step does not end is not marked passed or failed there: its page may not answer any more', async () => {
  // A remote browser that never answers its close, nor says it is gone.
  const f = fakeBrowser({ fill: never }); const asked = [];
  f.browser.close = async () => { f.state.closed++; await never(); };
  f.page.evaluate = (_fn, arg) => { asked.push(String(arg)); return /setSessionStatus/.test(String(arg)) ? never() : Promise.resolve(null); };
  const c = statusCollector();
  const t = Date.now();
  const run = executeJob({ runId: 'limit-grid', grid: { provider: 'browserstack', browser: 'edge', username: 'u_name', accessKey: 'KEY-123456', cdp: true }, actions: [{ id: 's1', sequence: 1, ...typing }, { id: 's2', sequence: 2, ...pause }] }, { reporter: c.reporter, launchBrowser: f.launchBrowser, limitOf: () => 150, closeMs: 200 });
  const ended = await Promise.race([run.then(() => true), new Promise(r => setTimeout(() => r(false), 3000))]);
  assert.ok(ended, 'the run ends');
  assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
  assert.deepEqual(c.results.map(r => `${r.sequence}:${r.status}`), ['1:failed', '2:skipped']); assert.equal(c.statuses.at(-1).s, 'failed');
  assert.deepEqual(asked.filter(a => /setSessionStatus/.test(a)), [], 'never asked of a page whose browser may not have answered its close');
  assert.ok(asked.some(a => /getSessionDetails/.test(a)), 'it is a BrowserStack run');
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('what is asked of the page after a step is under its limit too: a block-page probe that never answers', async () => {
  // The step fails at once, its picture comes, and the probe of a failed step asks for the page's title.
  const f = fakeBrowser(); f.page.title = never; f.page.evaluate = never;
  const r = await runOf([{ action_type: 'teleport' }, pause], { browser: f, limitOf: () => 300 });
  assert.deepEqual(r.shape, ['1:failed', '2:skipped']);
  assert.match(r.results[0].errorMessage, /^This step did not end within/);
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('a lease lost while a step does not end stops at once: nothing more is reported, the browser is closed', async () => {
  const f = fakeBrowser({ fill: never }); const ac = new AbortController(); const c = collector();
  setTimeout(() => ac.abort(), 150);
  const t = Date.now();
  await assert.rejects(executeJob({ runId: 'limit-stale', actions: [{ id: 's1', sequence: 1, ...typing }, { id: 's2', sequence: 2, ...pause }] }, { reporter: c.reporter, signal: ac.signal, launchBrowser: f.launchBrowser, limitOf: () => 60000 }), (err) => err.code === 'STALE_ATTEMPT');
  assert.ok(Date.now() - t < 2000, `${Date.now() - t} ms`);
  assert.deepEqual(c.seen, ['running']);
  assert.equal(f.state.closed, 1); assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('stepLimitMs: ten minutes, and more for every wait a step states itself, so that none is cut short', () => {
  const json = (o) => JSON.stringify(o);
  const fromCode = { src: ['a.ts:1'] };
  assert.equal(STEP_LIMIT_MS, 600000);
  assert.equal(stepLimitMs({ action_type: 'click' }), 600000);
  assert.equal(stepLimitMs({ action_type: 'navigate', url: 'https://example.com' }), 600000);
  assert.ok(stepLimitMs({ action_type: 'wait', value: '900000' }) >= 1500000);
  assert.equal(stepLimitMs({ action_type: 'click', code: { ...fromCode, within: 120000 } }), 1320000);
  // What a person sets on "Element has…" or "Remember a value": any number of seconds.
  assert.ok(stepLimitMs({ action_type: 'assert-element-has', value: json({ target: 'Total', rules: [], timeoutMs: 900000 }) }) >= 1500000);
  assert.ok(stepLimitMs({ action_type: 'remember', value: json({ name: 'ORDER', from: 'text', timeoutMs: 900000 }) }) >= 1500000);
  // From code a check may be done three times when the page is replaced under it.
  assert.ok(stepLimitMs({ action_type: 'assert-element-has', value: json({ rules: [], timeoutMs: 900000 }), code: fromCode }) >= 600000 + 3 * 900000);
  assert.ok(stepLimitMs({ action_type: 'email', value: json({ withinSeconds: 300 }) }) >= 900000);
  // An "either … or" waits as long as its longest check.
  assert.ok(stepLimitMs({ action_type: 'assert-any', value: json({ checks: [{ action_type: 'assert-element-has', value: { rules: [], timeoutMs: 900000 } }, { action_type: 'assert-page', value: '{}' }] }) }) >= 1500000);
  assert.ok(stepLimitMs({ action_type: 'assert-any', value: json({ checks: [{ action_type: 'assert-page', value: '{}' }, { action_type: 'assert-element-has', value: { rules: [], timeoutMs: 900000 } }] }) }) >= 1500000, 'whichever place it has');
  // What setTimeout can wait, at most; what is no time adds nothing.
  assert.equal(stepLimitMs({ action_type: 'assert-element-has', value: json({ timeoutMs: 1e15 }) }), 2147483647);
  for (const value of ['not json', '{"timeoutMs":"soon"}', '{"timeoutMs":-5}', '[1,2]', null, '{oops']) assert.equal(stepLimitMs({ action_type: 'assert-element-has', value }), 600000, String(value));
});

test('a real browser: a click whose page never answers is stopped at its limit, and the run ends', { timeout: 120000 }, async () => {
  const http = await import('node:http');
  const server = http.createServer((_req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><button id="stuck" onclick="for (;;) {}">Stuck</button>'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${server.address().port}/`;
    const c = statusCollector(); const t = Date.now();
    // Longer than Playwright's own 10 s for the click and the 10 s of the picture after it, so
    // that what follows them (the block-page probe asks for the title) is reached.
    const limitOf = (a) => (a.action_type === 'click' ? 25000 : stepLimitMs(a));
    const out = await executeJob({ runId: `limit-real-${Date.now()}`, actions: [{ id: 'a1', sequence: 1, action_type: 'navigate', url }, { id: 'a2', sequence: 2, action_type: 'click', locator_value_1: '#stuck' }, { id: 'a3', sequence: 3, action_type: 'wait', value: '1' }] }, { reporter: c.reporter, limitOf });
    assert.equal(out.failed, true);
    assert.deepEqual(c.results.map(r => r.status), ['passed', 'failed', 'skipped']);
    assert.equal(c.results[1].errorMessage, 'This step did not end within 25 seconds, so it was stopped and the browser was closed.');
    assert.equal(c.results[2].errorMessage, 'Not run: step 2 did not end, so the browser was closed.');
    assert.equal(c.statuses.at(-1).s, 'failed');
    assert.ok(Date.now() - t < 60000, `${Date.now() - t} ms`);
    assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
  } finally { server.close(); }
});

// ── a picture after a step (screenshotCapture.js) ─────────────────────────────────────
test('a step that came from code is not failed by a picture the browser does not give; a recorded step still is', async () => {
  const run = async (action) => {
    const f = fakeBrowser(); let asked = 0;
    f.page.screenshot = async () => { asked++; throw new Error('page.screenshot: Timeout 10000ms exceeded.\nCall log:\n  - waiting for fonts to load...'); };
    const r = await runOf([action], { browser: f });
    return { ...r, asked };
  };
  const fromCode = { code: { src: ['tests/a.js:10'] } };
  const passed = await run({ ...pause, ...fromCode });
  assert.deepEqual(passed.shape, ['1:passed']); assert.equal(passed.last, 'completed'); assert.equal(passed.out.failed, false);
  assert.equal(passed.results[0].screenshotPath, null); assert.equal(passed.results[0].errorMessage, undefined);
  assert.equal(passed.asked, 2, 'both tries');
  // Recorded: as it was (the owner's question).
  const recorded = await run(pause);
  assert.deepEqual(recorded.shape, ['1:failed']); assert.match(recorded.results[0].errorMessage, /^page\.screenshot: Timeout 10000ms exceeded/);
  // A step from code that failed says why, not that its picture did not come.
  const failed = await run({ action_type: 'teleport', ...fromCode });
  assert.deepEqual(failed.shape, ['1:failed']); assert.equal(failed.results[0].errorMessage, 'Unknown action type: teleport'); assert.equal(failed.results[0].screenshotPath, null);
});

test('a picture the browser does not answer for is taken once more after a step that came from code, and only then', async () => {
  const { captureScreenshot } = await import('./screenshotCapture.js');
  const asked = [];
  const page = (answers) => ({ screenshot: async ({ timeout }) => { asked.push(timeout); if (answers.shift() === false) throw new Error(`page.screenshot: Timeout ${timeout}ms exceeded`); } });
  assert.equal(await captureScreenshot(page([false, true]), 'shot', 1, { again: true }), 'shot/step-001.png');
  assert.equal(await captureScreenshot(page([true]), 'shot', 2, { again: true }), 'shot/step-002.png');
  await assert.rejects(captureScreenshot(page([false, false]), 'shot', 3, { again: true }), /Timeout 10000ms exceeded/);
  await assert.rejects(captureScreenshot(page([false, true]), 'shot', 4), /Timeout 10000ms exceeded/);
  assert.deepEqual(asked, [3000, 10000, 3000, 3000, 10000, 10000]);
});

test('engines: Chromium by default; the sandbox flag and the channel are Chromium only', () => {
  assert.equal(jobEngine({}), 'chromium'); assert.equal(jobEngine({ engine: 'Firefox' }), 'firefox'); assert.equal(jobEngine({ engine: 'webkit' }), 'webkit');
  assert.equal(jobEngine({ engine: 'ie' }), 'chromium'); assert.equal(jobEngine({ engine: 'constructor' }), 'chromium');
  const env = { RUNNER_NO_SANDBOX: '1', RUNNER_BROWSER_CHANNEL: 'chrome' };
  assert.deepEqual(launchOptionsFor('chromium', { env }), { headless: true, args: ['--no-sandbox'], channel: 'chrome' });
  assert.deepEqual(launchOptionsFor('firefox', { env }), { headless: true });
  assert.deepEqual(launchOptionsFor('webkit', { env, headless: false, proxy: { server: 'http://p:1' } }), { headless: false, proxy: { server: 'http://p:1' } });
});

const statusCollector = () => { const statuses = []; const results = []; return { statuses, results, reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async (_r, s, extra) => { statuses.push({ s, extra }); } } }; };

test('a browser that cannot be started fails the run WITH the reason (it used to be a failed run with no steps and no words)', async () => {
  const bsGrid = { provider: 'browserstack', browser: 'edge', username: 'u_name', accessKey: 'KEY-123456', cdp: true };
  const cases = [
    [{ grid: bsGrid }, Object.assign(new Error('BrowserStack rejected the account credentials'), { code: 'GRID_AUTH' }), /^BrowserStack refused the saved key/],
    [{ grid: bsGrid }, Object.assign(new Error('Could not open a BrowserStack session'), { code: 'GRID_BUSY' }), /^Every parallel of your BrowserStack plan was busy/],
    [{ grid: bsGrid }, new Error('browser_version 3 unsupported for KEY-123456'), /^The browser could not be started: browser_version 3 unsupported for …$/],
    [{ engine: 'firefox' }, new Error("browserType.launch: Executable doesn't exist at /ms-playwright/firefox-1/firefox"), /^Firefox is not installed on this computer/],
    [{}, new Error('spawn ENOENT\nstack'), /^The browser could not be started: spawn ENOENT$/],
  ];
  for (const [extra, error, expected] of cases) {
    const c = statusCollector();
    await assert.rejects(executeJob({ runId: 'no-start', actions: waits(2), ...extra }, { reporter: c.reporter, launchBrowser: async () => { throw error; } }));
    const failed = c.statuses.find(x => x.s === 'failed');
    assert.match(failed.extra.failureReason, expected);
    assert.ok(!/KEY-123456/.test(failed.extra.failureReason));
    assert.equal(c.results.length, 0);
  }
  assert.deepEqual(slotUsage(), { active: 0, waiting: 0 });
});

test('a phone profile on Firefox is refused with its own sentence as the failure reason', async () => {
  const f = fakeBrowser(); const c = statusCollector();
  await assert.rejects(executeJob({ runId: 'ff-phone', actions: waits(1), engine: 'firefox', device: { id: 'pixel-7', label: 'Pixel 7', playwright: 'Pixel 7' } }, { reporter: c.reporter, launchBrowser: f.launchBrowser }), /cannot be emulated in Firefox/);
  assert.match(c.statuses.find(x => x.s === 'failed').extra.failureReason, /^Pixel 7 cannot be emulated in Firefox/);
});

test('Firefox and WebKit: network checks are reported "not checked", everything else runs, and the run says which engine', async () => {
  const f = fakeBrowser(); const c = statusCollector();
  const actions = [{ id: 'a1', sequence: 1, action_type: 'wait', value: '1' }, { id: 'a2', sequence: 2, action_type: 'assert-network-request', value: '{}' }, { id: 'a3', sequence: 3, action_type: 'assert-network-not-called', value: '{}' }];
  const out = await executeJob({ runId: 'ff', actions, engine: 'firefox' }, { reporter: c.reporter, launchBrowser: f.launchBrowser });
  assert.equal(out.failed, false);
  assert.deepEqual(c.results.map(r => r.status), ['passed', 'skipped', 'skipped']);
  assert.match(c.results[1].errorMessage, /this run used Firefox/);
  assert.equal(c.results[1].visualComparison.notChecked.browser, 'firefox');
  assert.equal(c.statuses.find(x => x.extra?.grid)?.extra.grid.networkChecks, false);
  // Chromium (the default) is unchanged: no grid patch at all.
  const g = fakeBrowser(); const d = statusCollector();
  await executeJob({ runId: 'cr', actions: waits(1) }, { reporter: d.reporter, launchBrowser: g.launchBrowser });
  assert.ok(d.statuses.every(x => !x.extra?.grid));
});

test('a session that ends mid-run fails the remaining steps at once with the reason; a proxy on BrowserStack is a note on the run', async () => {
  for (const grid of [{ provider: 'browserstack', browser: 'edge', username: 'u', accessKey: 'k', cdp: true }, null]) {
    const f = fakeBrowser(); const c = statusCollector();
    let gone = null;
    f.browser.on = (evt, fn) => { if (evt === 'disconnected') gone = fn; };
    const reporter = { ...c.reporter, stepResult: async (r, res) => { await c.reporter.stepResult(r, res); if (res.sequence === 1) gone(); } };
    const started = Date.now();
    const actions = [...waits(3), { id: 'w4', sequence: 4, action_type: 'wait', value: '1', warn_only: true }];
    const out = await executeJob({ runId: 'gone', actions, ...(grid ? { grid, proxy: { server: 'http://proxy:8080' } } : {}) }, { reporter, launchBrowser: f.launchBrowser });
    assert.equal(out.failed, true);
    assert.deepEqual(c.results.map(r => r.status), ['passed', 'failed', 'failed', 'warned']);
    assert.match(c.results[1].errorMessage, grid ? /^The BrowserStack session ended before this step could run$/ : /^The browser closed unexpectedly before this step could run$/);
    assert.ok(Date.now() - started < 3000, 'no step waited for a timeout');
    assert.equal(c.statuses.at(-1).s, 'failed');
    const note = c.statuses.find(x => x.extra?.grid?.note)?.extra.grid.note;
    if (grid) assert.match(note, /^The proxy is not used on BrowserStack/); else assert.equal(note, undefined);
  }
});

// ── "Turn this step off" (turnedOff.js) ───────────────────────────────────────────────
test('a step that is turned off is left out: said, never done, and the run is judged by its other steps', async () => {
  const f = fakeBrowser(); const results = []; const statuses = [];
  const reporter = { stepResult: async (_r, res) => { results.push(res); }, runStatus: async (_r, s) => { statuses.push(s); } };
  const actions = [
    { id: 'a1', sequence: 1, action_type: 'wait', value: '1' },
    // Each of these would fail the run: a step no engine knows, a value the run does not have.
    { id: 'a2', sequence: 2, action_type: 'teleport', turned_off: true },
    { id: 'a3', sequence: 3, action_type: 'fill', locator_value_1: '#pw', value: '{{PASSWORD}}', turned_off: true },
    { id: 'a4', sequence: 4, action_type: 'wait', value: '1' },
  ];
  const out = await executeJob({ runId: 'off', actions, variables: {} }, { reporter, launchBrowser: f.launchBrowser });
  assert.equal(out.failed, false, 'the verdict is not changed by a step that is turned off');
  assert.deepEqual(results.map(r => `${r.sequence}:${r.status}`), ['1:passed', '2:skipped', '3:skipped', '4:passed']);
  assert.equal(results[1].errorMessage, 'Step 2 is turned off: left out');
  assert.deepEqual(results[1].visualComparison, { kind: 'off', skipped: true });
  assert.equal(results[1].screenshotPath, null);
  assert.notEqual(f.state.filled, true, 'nothing of it was typed');
  assert.equal(statuses.at(-1), 'completed');
  // Switched on again, the same step runs (and fails) as before.
  const again = []; const g = fakeBrowser();
  const on = await executeJob({ runId: 'on', actions: actions.map(a => ({ ...a, turned_off: false })), variables: {} }, { reporter: { stepResult: async (_r, res) => { again.push(`${res.sequence}:${res.status}`); }, runStatus: async () => {} }, launchBrowser: g.launchBrowser });
  assert.equal(on.failed, true);
  assert.deepEqual(again, ['1:passed', '2:failed', '3:failed', '4:passed']);
});

test('a dialog step that is turned off answers no dialog, and a failed step before it does not change what is said of it', async () => {
  const f = fakeBrowser(); const results = [];
  const reporter = { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {} };
  const actions = [
    { id: 'a1', sequence: 1, action_type: 'teleport' },
    { id: 'a2', sequence: 2, action_type: 'dialog', value: JSON.stringify({ type: 'confirm', accept: true }), turned_off: true },
    { id: 'a3', sequence: 3, action_type: 'wait', value: '1' },
  ];
  const out = await executeJob({ runId: 'off2', actions, variables: {} }, { reporter, launchBrowser: f.launchBrowser });
  assert.equal(out.failed, true);
  assert.deepEqual(results.map(r => `${r.sequence}:${r.status}`), ['1:failed', '2:skipped', '3:passed']);
  assert.equal(results[1].errorMessage, 'Step 2 is turned off: left out');
});
