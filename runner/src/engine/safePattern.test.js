import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runPatternWithLimit, installSafePatterns, canLimitPatterns, forgetSlowPatterns, withPatternBudget, workerCount, PATTERN_LIMIT_MS, PATTERN_BUDGET } from './safePattern.js';
import { scrubStepResult } from './testExecutor.js';
import { compareValue, execPattern, patternParts, PATTERN_MAX_LENGTH } from './valueCompare.js';
import { rememberFrom } from './elementFacts.js';
import { evaluate } from './networkAssertEvaluator.js';

// A pattern that does not finish in any time a person would wait: every way of splitting
// the a's is tried before the b at the end is found not to match.
const NEVER = '(a+)+$';
const TRAP = `${'a'.repeat(40)}b`;

test('this process can give patterns a time limit, and it is installed', () => {
  assert.equal(canLimitPatterns(), true);
  assert.equal(installSafePatterns(), true);
});

test('an honest pattern answers with its match and groups', () => {
  assert.deepEqual(runPatternWithLimit('Order #(\\S+)', '', 'Order #A-1023 confirmed'), { match: ['Order #A-1023', 'A-1023'] });
  assert.deepEqual(runPatternWithLimit('total', 'i', 'TOTAL 5'), { match: ['TOTAL'] });
  assert.deepEqual(runPatternWithLimit('^x$', '', 'y'), { match: null });
  assert.deepEqual(runPatternWithLimit('(a)|(b)', '', 'b'), { match: ['b', null, 'b'] });
});

test('a pattern that never finishes is stopped at the limit, and the next ones still run', () => {
  forgetSlowPatterns();
  const t = Date.now();
  assert.deepEqual(runPatternWithLimit(NEVER, '', TRAP), { timedOut: true });
  const first = Date.now() - t;
  assert.ok(first < PATTERN_LIMIT_MS + 3500, `stopped in ${first} ms`);
  // The same pattern again is not run at all.
  const again = Date.now();
  assert.deepEqual(runPatternWithLimit(NEVER, '', TRAP), { timedOut: true });
  assert.ok(Date.now() - again < 50, 'a pattern that ran out of time is not tried again');
  // The runner is not left without a worker.
  assert.deepEqual(runPatternWithLimit('b$', '', TRAP), { match: ['b'] });
  forgetSlowPatterns();
});

test('every pattern a check holds goes through the limit: a rule, a remembered part, a network rule', () => {
  forgetSlowPatterns();
  const started = Date.now();
  const rule = compareValue('matches', TRAP, NEVER);
  assert.equal(rule.passed, false);
  assert.equal(rule.note, 'the pattern “(a+)+$” took too long to run');
  assert.deepEqual(rememberFrom({ name: 'X', from: 'text', pattern: NEVER }, { text: TRAP }), { ok: false, reason: 'the pattern “(a+)+$” took too long to run' });
  const [net] = evaluate({ checks: [{ field: 'responseBody', op: 'regex', value: NEVER }] }, { status: 200, responseBody: TRAP });
  assert.equal(net.passed, false);
  assert.match(net.message, /took too long to run/);
  assert.ok(Date.now() - started < 4500, 'the process was held for the limit once, not for the pattern');
  // An honest rule next to it is unaffected.
  assert.equal(compareValue('matches', '24 items', '^\\d+ items$').passed, true);
  assert.equal(evaluate({ checks: [{ field: 'responseBody', op: 'regex', value: '"ok":\\s*true' }] }, { status: 200, responseBody: '{"ok": true}' })[0].passed, true);
  assert.equal(evaluate({ checks: [{ field: 'responseBody', op: 'regex', value: '(' }] }, { status: 200, responseBody: 'x' })[0].message, 'invalid pattern');
  forgetSlowPatterns();
});

test('a pattern is bounded in length, and its remembering flags are dropped', () => {
  assert.equal(patternParts('x'.repeat(PATTERN_MAX_LENGTH + 1)), null);
  assert.deepEqual(execPattern('x'.repeat(PATTERN_MAX_LENGTH + 1), 'x'), { ok: false, reason: 'is too long' });
  assert.deepEqual(execPattern('(', 'x'), { ok: false, reason: 'is not valid' });
  assert.deepEqual(patternParts('/total/gimy'), { source: 'total', flags: 'im' });
  assert.deepEqual(execPattern('/TOTAL/i', 'total 5'), { ok: true, match: ['total'] });
});

// Other patterns that never finish, each different, so none is refused for being known.
const never = (n) => `(a+)+${'x'.repeat(n)}$`;

test('the limit is the same for every pattern: one that follows a time-out gets no longer than the first', () => {
  forgetSlowPatterns();
  runPatternWithLimit('warm', '', 'warm');   // a worker is up
  const times = [];
  withPatternBudget(() => {
    for (let i = 1; i <= 3; i++) { const t = Date.now(); assert.deepEqual(runPatternWithLimit(never(i), '', TRAP), { timedOut: true }); times.push(Date.now() - t); }
  }, { max: 10 });
  // Each is held for the limit plus, at most, the start of the worker that replaces the
  // one it ended; never for seconds, which is what a start-up allowance handed to the
  // pattern itself would have given the second and the third.
  for (const ms of times) assert.ok(ms < PATTERN_LIMIT_MS + 900, `held for ${ms} ms (${times.join(', ')})`);
  assert.deepEqual(runPatternWithLimit('b$', '', TRAP), { match: ['b'] });
  forgetSlowPatterns();
});

test('one run may run out of time a few times; after that none of its patterns is run, and other runs are not affected', async () => {
  forgetSlowPatterns();
  const spent = await withPatternBudget(async () => {
    for (let i = 10; i < 10 + PATTERN_BUDGET; i++) assert.deepEqual(runPatternWithLimit(never(i), '', TRAP), { timedOut: true });
    await new Promise(r => setTimeout(r, 5));   // the budget follows the run across its awaits
    const t = Date.now();
    // Not a known slow pattern, and not even a slow one: this run's patterns are over.
    assert.deepEqual(runPatternWithLimit('^fine$', '', 'fine'), { timedOut: true });
    assert.deepEqual(runPatternWithLimit(never(99), '', TRAP), { timedOut: true });
    return Date.now() - t;
  });
  assert.ok(spent < 50, `a run out of budget costs nothing more (${spent} ms)`);
  // Another run, and the process outside any run, still have theirs.
  assert.deepEqual(await withPatternBudget(async () => runPatternWithLimit('^fine$', '', 'fine')), { match: ['fine'] });
  assert.deepEqual(runPatternWithLimit('^fine$', '', 'fine'), { match: ['fine'] });
  forgetSlowPatterns();
});

test('an ended worker that exits later does not take its replacement with it', async () => {
  forgetSlowPatterns();
  withPatternBudget(() => { assert.deepEqual(runPatternWithLimit(never(4), '', TRAP), { timedOut: true }); });
  assert.equal(workerCount(), 1, 'the replacement is already there');
  // Give the ended worker time to report its exit.
  await new Promise(r => setTimeout(r, 300));
  assert.equal(workerCount(), 1, 'its exit did not clear the replacement');
  assert.deepEqual(runPatternWithLimit('^ok$', '', 'ok'), { match: ['ok'] });
  assert.equal(workerCount(), 1);
  forgetSlowPatterns();
});

test('a step result is scrubbed whole, except the names the platform looks things up by', () => {
  const secrets = ['tok-12345678', 'step'];
  const result = {
    actionId: 'step-action-id', sequence: 3, status: 'failed', screenshotPath: 'run-1/step-3.png', executionTimeMs: 12, noop: false,
    errorMessage: 'text should be “tok-12345678”', selectorUsed: '//p[.="tok-12345678"]',
    locatorLog: { used: '//p[.="tok-12345678"]', attempts: [{ selector: '#tok-12345678', outcome: 'used' }] },
    visualComparison: { kind: 'element', results: [{ words: 'text is “tok-12345678”', actual: 'it reads “step one”' }] },
  };
  const out = scrubStepResult(result, secrets);
  const names = { actionId: out.actionId, sequence: out.sequence, status: out.status, screenshotPath: out.screenshotPath, executionTimeMs: out.executionTimeMs, noop: out.noop };
  assert.deepEqual(names, { actionId: 'step-action-id', sequence: 3, status: 'failed', screenshotPath: 'run-1/step-3.png', executionTimeMs: 12, noop: false }, 'an id and a path arrive as they are, even when a secret is a word in them');
  const rest = JSON.stringify({ ...out, actionId: '', screenshotPath: '' });
  assert.equal(rest.includes('tok-12345678'), false, rest);
  assert.equal(out.selectorUsed, '//p[.="«redacted»"]');
  assert.equal(out.locatorLog.attempts[0].selector, '#«redacted»');
  assert.equal(out.visualComparison.results[0].actual, 'it reads “«redacted» one”');
  assert.equal(scrubStepResult(result, []), result);
});
