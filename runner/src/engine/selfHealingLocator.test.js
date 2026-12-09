import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findElement, buildLocatorLog } from './selfHealingLocator.js';

// A page whose selectors resolve to a fixed { count, visible } each.
function mockPage(table) {
  return {
    locator: (sel) => {
      const key = sel.replace(/^xpath=/, '');
      const spec = table[key] || { count: 0, visible: false };
      if (spec.throws) throw new Error('bad selector');
      const loc = { count: async () => spec.count, isVisible: async () => spec.visible, first: () => loc };
      return loc;
    },
    waitForTimeout: async () => {},
  };
}

test('findElement reports the locator that matched and what happened to the ones before it', async () => {
  const page = mockPage({ '#gone': { count: 0 }, '.hidden': { count: 2, visible: false }, '//button[1]': { count: 1, visible: true } });
  const r = await findElement(page, { locator_value_1: '#gone', locator_value_2: '.hidden', locator_value_3: '//button[1]', locator_value_4: '#never-tried' }, { timeoutMs: 500 });
  assert.equal(r.selectorUsed, '//button[1]');
  assert.equal(r.locatorLog.index, 3);
  assert.equal(r.locatorLog.total, 4);
  assert.equal(r.locatorLog.healed, true);
  assert.deepEqual(r.locatorLog.attempts.map(a => a.outcome), ['not-found', 'hidden', 'used', 'skipped']);
  assert.equal(r.locatorLog.attempts[1].matches, 2);
});

test('the primary locator matching is not "healed"', async () => {
  const page = mockPage({ '#ok': { count: 1, visible: true } });
  const r = await findElement(page, { locator_value_1: '#ok', locator_value_2: '.alt' }, { timeoutMs: 500 });
  assert.equal(r.locatorLog.index, 1);
  assert.equal(r.locatorLog.healed, false);
  assert.deepEqual(r.locatorLog.attempts.map(a => a.outcome), ['used', 'skipped']);
});

test('when nothing matches the error carries the log with every outcome', async () => {
  const page = mockPage({ '#a': { count: 0 }, '[bad': { throws: true } });
  await assert.rejects(findElement(page, { locator_value_1: '#a', locator_value_2: '[bad' }, { timeoutMs: 50 }), (err) => {
    assert.match(err.message, /^Not found on the page after 0\.1 s \(looked for in 2 ways\)/);
    assert.equal(err.locatorLog.used, null);
    assert.deepEqual(err.locatorLog.attempts.map(a => a.outcome), ['not-found', 'invalid']);
    return true;
  });
});

test('buildLocatorLog shape', () => {
  const log = buildLocatorLog(['a', 'b'], 1, [{ outcome: 'hidden', matches: 1 }], Date.now());
  assert.deepEqual({ ...log, durationMs: 0 }, { used: 'b', index: 2, total: 2, healed: true, attempts: [{ index: 1, selector: 'a', outcome: 'hidden', matches: 1 }, { index: 2, selector: 'b', outcome: 'used' }], durationMs: 0 });
});

// ── Heal grace, evaluate retries, acting on the chosen node ──────────────────────────────
import { firstAction, HEAL_GRACE_MS } from './selfHealingLocator.js';

// A page whose in-page consensus answers come from a script of results (or thrown errors).
function consensusPage(script) {
  let i = 0; const calls = { evaluate: 0, nth: [] };
  return {
    calls,
    evaluate: async () => { calls.evaluate++; const step = script[Math.min(i++, script.length - 1)]; if (step instanceof Error) throw step; return typeof step === 'function' ? step() : step; },
    waitForTimeout: (ms) => new Promise(r => setTimeout(r, Math.min(ms, 20))),
    locator: (sel) => ({ nth: (n) => { calls.nth.push([sel, n]); return { sel, n }; }, first() { return this; }, count: async () => 1, isVisible: async () => true }),
  };
}
const weak = { found: true, selectorIndex: 2, nth: 0, votes: 1, dissent: 0, agree: 1, valid: 3, strong: false, primaryVisible: false, outcomes: [{ outcome: 'not-found', matches: 0 }, { outcome: 'not-found', matches: 0 }, { outcome: 'used', matches: 1 }] };
const primary = { found: true, selectorIndex: 0, nth: 1, votes: 3, dissent: 1, agree: 1, valid: 3, strong: true, primaryVisible: true, outcomes: [{ outcome: 'used', matches: 2 }, { outcome: 'not-found', matches: 0 }, { outcome: 'mismatch', matches: 1 }] };
const chain = { locator_value_1: '[data-testid=save]', locator_value_2: '#gone', locator_value_3: 'button.btn' };

test('heal grace: a weak fallback is not accepted while the primary may still render; the primary wins when it appears', async () => {
  assert.equal(HEAL_GRACE_MS, 3000);
  const page = consensusPage([weak, weak, weak, primary]);
  const r = await findElement(page, chain, { timeoutMs: 5000 });
  assert.equal(r.selectorUsed, '[data-testid=save]');
  assert.deepEqual(page.calls.nth, [['[data-testid=save]', 1]]);
  assert.equal(r.locatorLog.healed, false);
  assert.equal(r.locatorLog.healGrace.accepted, 'primary');
  assert.deepEqual(r.locatorLog.consensus, { votes: 3, dissent: 1 });
});

test('heal grace: the fallback is used when the grace ends without the primary, and the log records the wait', async () => {
  const page = consensusPage([weak]);
  const started = Date.now();
  const r = await findElement(page, chain, { timeoutMs: 5000, healGraceMs: 150 });
  assert.ok(Date.now() - started >= 150);
  assert.equal(r.selectorUsed, 'button.btn'); assert.equal(r.locatorLog.healed, true);
  assert.equal(r.locatorLog.healGrace.accepted, 'fallback'); assert.ok(r.locatorLog.healGrace.waitedMs >= 150);
  assert.deepEqual(r.locatorLog.attempts.map(a => a.outcome), ['not-found', 'not-found', 'used']);
});

test('heal grace is bounded by the step timeout; a majority is accepted at once with no grace note', async () => {
  const short = await findElement(consensusPage([weak]), chain, { timeoutMs: 100 });
  assert.equal(short.locatorLog.healGrace.accepted, 'fallback');
  const page = consensusPage([{ ...weak, strong: true, agree: 2 }]);
  const r = await findElement(page, chain, { timeoutMs: 5000 });
  assert.equal(page.calls.evaluate, 1); assert.equal(r.locatorLog.healGrace, undefined);
});

test('a navigation error from evaluate retries the consensus instead of dropping it for the step', async () => {
  const nav = new Error('page.evaluate: Execution context was destroyed, most likely because of a navigation');
  const page = consensusPage([nav, nav, nav, nav, primary]);
  const r = await findElement(page, chain, { timeoutMs: 5000 });
  assert.equal(page.calls.evaluate, 5);
  assert.ok(r.locatorLog.consensus, 'still resolved by consensus');
});

test('a page that genuinely cannot evaluate falls back to the first-match loop (with the same grace)', async () => {
  const page = consensusPage([new Error('evaluate is not supported here')]);
  const r = await findElement(page, { locator_value_1: '#a' }, { timeoutMs: 2000 });
  assert.equal(page.calls.evaluate, 3);
  assert.equal(r.locatorLog.consensus, undefined); assert.equal(r.selectorUsed, '#a');
  // first-match loop: a non-primary match waits out the grace too
  const loopOnly = mockPage({ '#gone': { count: 0 }, '.alt': { count: 1, visible: true } });
  loopOnly.waitForTimeout = (ms) => new Promise(res => setTimeout(res, Math.min(ms, 20)));
  const t = Date.now();
  const h = await findElement(loopOnly, { locator_value_1: '#gone', locator_value_2: '.alt' }, { timeoutMs: 2000, healGraceMs: 120 });
  assert.ok(Date.now() - t >= 120); assert.equal(h.locatorLog.healGrace.accepted, 'fallback');
});

test('findElement hands back a handle to the exact element chosen; firstAction acts on it and re-finds once it is detached', async () => {
  let handles = 0;
  const page = consensusPage([primary]);
  page.evaluateHandle = async () => { const id = ++handles; return { asElement: () => ({ id }), dispose: async () => {} }; };
  const acted = [];
  const r = await firstAction(page, chain, async (target) => {
    acted.push(target.id);
    if (acted.length === 1) throw new Error('elementHandle.click: Element is not attached to the DOM');
    return 'done';
  }, { timeoutMs: 1000 });
  assert.deepEqual(acted, [1, 2], 'second attempt acted on a freshly resolved node');
  assert.equal(r.value, 'done'); assert.equal(r.selectorUsed, '[data-testid=save]');
  // any other failure is not retried and carries the locator log
  await assert.rejects(firstAction(page, chain, async () => { throw new Error('Timeout 10000ms exceeded'); }, { timeoutMs: 1000 }), (err) => err.locatorLog?.index === 1);
  // the page navigated between the vote and the pin: vote again
  let n = 0;
  page.evaluateHandle = async () => ({ asElement: () => (++n < 2 ? null : { id: 'late' }), dispose: async () => {} });
  assert.equal((await findElement(page, chain, { timeoutMs: 1000 })).handle.id, 'late');
});

test("state: 'attached' accepts an element that is in the DOM but hidden (upload's file input)", async () => {
  let arg;
  const page = consensusPage([primary]); const ev = page.evaluate;
  page.evaluate = async (fn, a) => { arg = a; return ev(); };
  await findElement(page, chain, { timeoutMs: 500, state: 'attached' });
  assert.equal(arg.attached, true); assert.deepEqual(arg.selectors, Object.values(chain));
});
