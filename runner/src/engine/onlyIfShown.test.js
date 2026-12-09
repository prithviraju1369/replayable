import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-only-if-shown-${process.pid}`);
const { onlyIfShownApplies, isNotShownError, notShownResult, probeShown, NOT_SHOWN_MESSAGE, ONLY_IF_SHOWN_WAIT_MS } = await import('./onlyIfShown.js');
const { executeJob } = await import('./testExecutor.js');
const { chromium } = await import('playwright');

test('the flag applies to element steps with a locator only', () => {
  assert.equal(onlyIfShownApplies({ action_type: 'click', only_if_shown: true, locator_value_1: '#a' }), true);
  assert.equal(onlyIfShownApplies({ action_type: 'fill', only_if_shown: true, locator_value_3: '#a' }), true);
  assert.equal(onlyIfShownApplies({ action_type: 'click', only_if_shown: false, locator_value_1: '#a' }), false);
  assert.equal(onlyIfShownApplies({ action_type: 'click', locator_value_1: '#a' }), false);
  assert.equal(onlyIfShownApplies({ action_type: 'press', only_if_shown: true, value: 'Escape' }), false, 'a key press without an element');
  for (const t of ['navigate', 'wait-for-url', 'assert-element-not-visible', 'assert-text-not-visible', 'assert-network-request', 'dialog', 'switch-tab', 'visual-check']) {
    assert.equal(onlyIfShownApplies({ action_type: t, only_if_shown: true, locator_value_1: '#a' }), false, t);
  }
});

test('only "nothing there" errors count as not shown', () => {
  assert.equal(isNotShownError(new Error('Element not found within 3000ms with any of 2 selectors')), true);
  assert.equal(isNotShownError(new Error('This step was recorded inside a frame, and the frame #consent was not found on the page within 3000ms')), true);
  assert.equal(isNotShownError(new Error('All selectors are invalid')), false);
  assert.equal(isNotShownError(null), false);
});

test('a step that was not shown is skipped with the sentence', () => {
  const r = notShownResult({ id: 'a1', sequence: 3 }, { waitedMs: 3010, locatorLog: { used: null } });
  assert.equal(r.status, 'skipped');
  assert.equal(r.errorMessage, NOT_SHOWN_MESSAGE);
  assert.equal(NOT_SHOWN_MESSAGE, 'Not shown this time, skipped');
  assert.deepEqual(r.visualComparison, { notShown: { skipped: true, waitedMs: 3010 } });
  assert.equal(r.sequence, 3);
});

test('probeShown waits at most the short timeout and passes other errors through', async () => {
  const scopeForStep = async (page) => ({ scope: page });
  let asked;
  const notFound = async (_s, _a, opts) => { asked = opts; throw Object.assign(new Error('Element not found within 3000ms'), { locatorLog: { x: 1 } }); };
  const out = await probeShown({}, { action_type: 'click' }, { findElement: notFound, scopeForStep });
  assert.equal(out.shown, false);
  assert.deepEqual(out.locatorLog, { x: 1 });
  assert.ok(asked.timeoutMs <= ONLY_IF_SHOWN_WAIT_MS && asked.healGraceMs <= ONLY_IF_SHOWN_WAIT_MS);
  assert.deepEqual(await probeShown({}, { action_type: 'click' }, { findElement: async () => ({ locatorLog: { y: 2 } }), scopeForStep }), { shown: true, locatorLog: { y: 2 } });
  await assert.rejects(probeShown({}, { action_type: 'click' }, { findElement: async () => { throw new Error('bad chain'); }, scopeForStep }), /bad chain/);
  const frameGone = async () => { throw new Error('This step was recorded inside a frame, and the frame x was not found on the page within 3000ms'); };
  assert.equal((await probeShown({}, { action_type: 'click' }, { findElement: async () => ({}), scopeForStep: frameGone })).shown, false);
});

// Real Chromium: a page that shows a cookie banner only when asked (?banner=1).
const PAGE = (banner) => `<!doctype html><html><body>
  ${banner ? '<div id="consent" role="dialog" style="position:fixed;inset:0;background:#fff"><button id="accept" onclick="document.getElementById(\'consent\').remove()">Accept all cookies</button></div>' : ''}
  <button id="go" onclick="document.title='went'">Go</button><div id="plain">Plain text</div></body></html>`;

test('replay: not shown → skipped and the run passes; shown → it runs; found then failing → failed', { timeout: 60000 }, async () => {
  const server = http.createServer((req, res) => { res.setHeader('content-type', 'text/html'); res.end(PAGE(req.url.includes('banner=1'))); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const steps = (url) => [
    { id: 's1', sequence: 1, action_type: 'navigate', url },
    { id: 's2', sequence: 2, action_type: 'click', locator_type: 'css', locator_value_1: '#accept', only_if_shown: true },
    { id: 's3', sequence: 3, action_type: 'click', locator_type: 'css', locator_value_1: '#go' },
    { id: 's4', sequence: 4, action_type: 'assert-element-not-visible', locator_value_1: '#consent' },
  ];
  const run = async (actions) => {
    const seen = [];
    const reporter = { stepResult: async (_r, res) => { seen.push(res); }, runStatus: async () => {} };
    const out = await executeJob({ runId: `oif-${Math.random()}`, actions }, { reporter, launchBrowser: () => chromium.launch(), networkCapture: false, slot: false });
    return { out, seen };
  };
  try {
    const started = Date.now();
    const absent = await run(steps(base));
    assert.equal(absent.out.failed, false, JSON.stringify(absent.seen.map(s => [s.sequence, s.status, s.errorMessage])));
    assert.equal(absent.seen[1].status, 'skipped');
    assert.equal(absent.seen[1].errorMessage, 'Not shown this time, skipped');
    assert.ok(absent.seen[1].executionTimeMs >= 2500 && absent.seen[1].executionTimeMs < 6000, `waited about 3 s: ${absent.seen[1].executionTimeMs}`);
    assert.equal(absent.seen[2].status, 'passed');
    assert.ok(Date.now() - started < 30000);

    const shown = await run(steps(`${base}?banner=1`));
    assert.equal(shown.out.failed, false, JSON.stringify(shown.seen.map(s => [s.sequence, s.status, s.errorMessage])));
    assert.equal(shown.seen[1].status, 'passed', 'the banner was there and was accepted');
    assert.equal(shown.seen[3].status, 'passed', 'and it is gone');

    // Found, then the action itself fails (filling a button): a real failure.
    const broken = await run([
      { id: 'b1', sequence: 1, action_type: 'navigate', url: base },
      { id: 'b2', sequence: 2, action_type: 'fill', locator_value_1: '#go', value: 'x', only_if_shown: true },
    ]);
    assert.equal(broken.out.failed, true);
    assert.equal(broken.seen[1].status, 'failed');
  } finally { server.close(); }
});
