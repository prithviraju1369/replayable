// The rules about messages to the server, the same in the cloud and in a run in the browser
// (review of 2026-12-28: E5, E9, E10). The recorder has this file's twin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './networkAssertEvaluator.js';
import { assertNetworkRequest, assertNetworkNotCalled } from './assertHandlers.js';
import { compareCount, countProblem, everyCall } from './networkRules.js';
import { substituteVariables } from './variables.js';

const event = { url: 'http://shop.test/api/x', method: 'GET', status: 200, requestHeaders: {}, responseHeaders: {}, requestBody: null, responseBody: '{"id":12345678901234567,"total":5,"items":[{"p":1},{"p":9}],"ids":[10000000000000001,10000000000000002]}' };
const one = (check, e = event) => evaluate({ checks: [{ field: 'responseBody', ...check }] }, e)[0];

test('a path that cannot be read fails every rule, a "not" too', () => {
  for (const op of ['notExists', 'isEmpty', 'notEquals', 'notContains', 'exists', 'equals']) assert.equal(one({ path: '$.items[?(@.p ===', op, value: '1' }).passed, false, op);
  assert.equal(one({ path: '$.gone', op: 'notExists' }).passed, true);
  assert.equal(one({ path: '$.error', op: 'notExists' }, { ...event, responseBody: '<html>' }).passed, true, 'a body that is no JSON has no such field, as before');
});
test('a number with nothing to compare with is no number; long ids compare digit by digit', () => {
  for (const op of ['gt', 'gte', 'lt', 'lte', 'lengthGt']) assert.equal(one({ path: op === 'lengthGt' ? '$.items' : '$.total', op, value: '' }).passed, false, op);
  assert.equal(one({ path: '$.id', op: 'equals', value: '12345678901234567' }).passed, true);
  assert.equal(one({ path: '$.id', op: 'equals', value: '12345678901234568' }).passed, false);
  assert.equal(one({ path: '$.ids[*]', op: 'unique' }).passed, true);
});
test('an empty variable fails the rule and names it', () => {
  const fill = (spec) => JSON.parse(substituteVariables([{ action_type: 'assert-network-request', value: JSON.stringify(spec) }], { WORD: '' })[0].value);
  for (const c of [{ op: 'contains', value: '{{WORD}}' }, { op: 'notContains', value: '{{WORD}}' }, { op: 'startsWith', value: '{{WORD}}' }, { op: 'gt', path: '$.total', value: '{{WORD}}' }, { op: 'notExists', path: '{{WORD}}' }, { field: 'responseHeader', op: 'notExists', name: '{{WORD}}' }]) {
    const [r] = evaluate(fill({ urlPattern: '*', checks: [{ field: 'responseBody', ...c }] }), event);
    assert.equal(r.passed, false, JSON.stringify(c));
    assert.match(r.message, /the variable WORD is empty in this run/);
  }
  assert.equal(evaluate(fill({ urlPattern: '*', responseBodyContains: '{{WORD}}' }), event)[0].passed, false);
  assert.equal(evaluate(fill({ urlPattern: '*', checks: [{ field: 'responseHeader', name: 'x', op: 'equals', value: '{{WORD}}' }] }), { ...event, responseHeaders: { x: '' } })[0].passed, true);
  assert.equal(one({ op: 'contains', value: '' }).passed, true, 'left empty by the person');
});

const act = (spec, vars = { WORD: '' }) => substituteVariables([{ action_type: 'assert-network-request', sequence: 2, value: JSON.stringify({ urlPattern: '*/api/*', timeoutMs: 0, ...spec }) }], vars)[0];
const call = (o) => ({ ts: 10, error: null, ...event, ...o });
const check = (spec, ...calls) => assertNetworkRequest(null, act(spec), { networkLog: calls, stepTimeline: [] });
test('how many calls: a number that does not read is a failure with a reason', async () => {
  assert.equal(compareCount('equals', 3, '2 + 1'), true);
  assert.equal(compareCount('equals', 3, 'Free'), false);
  assert.equal(compareCount('equals', 3, null), true);
  assert.equal(countProblem({ value: 2 }), null);
  await assert.rejects(check({ expectedCalls: { op: 'equals', value: 'Free' } }, call()), /How many calls there should be is not known: “Free” does not read as a number/);
  await assert.rejects(check({ expectedCalls: { op: 'equals', value: '{{WORD}}' } }, call()), /the variable WORD is empty in this run/);
  await assert.rejects(check({ urlPattern: '{{WORD}}' }, call()), /This check cannot be made: the variable WORD is empty/);
  await assert.rejects(assertNetworkNotCalled(null, act({ urlPattern: '{{WORD}}', graceMs: 0 }), { networkLog: [], stepTimeline: [] }), /the variable WORD is empty/);
});

const ok = [{ field: 'status', op: 'equals', value: '200' }], body = [{ field: 'responseBody', path: '$.total', op: 'equals', value: '5' }];
test('"every call" counts the one that never answered, failed or answered nothing', async () => {
  const all = (checks, ...calls) => check({ occurrence: 'all', checks }, ...calls);
  assert.equal((await all(ok, call(), call())).visualComparison.count, 2);
  await assert.rejects(all(ok, call(), call({ status: null, responseBody: null })), /1\/2 call\(s\) did not pass[\s\S]*it was not answered/);
  await assert.rejects(all([{ field: 'responseBody', path: '$.error', op: 'notExists' }], call(), call({ status: null, responseBody: null })), /it was not answered/);
  await assert.rejects(all(body, call(), call({ status: 0, responseBody: null, error: 'net::ERR_FAILED' })), /the request failed: net::ERR_FAILED/);
  await assert.rejects(all(body, call(), call({ status: 204, responseBody: null })), /1\/2/);
  await assert.rejects(all(body, call(), call({ responseBody: '' })), /1\/2/);
  // Without "every call" the first that passes is still enough.
  assert.equal((await check({ checks: ok }, call({ status: null, responseBody: null }), call())).visualComparison.passed, true);
});
test('"every call" still leaves out what says nothing against the site', async () => {
  const all = (checks, ...calls) => check({ occurrence: 'all', checks }, ...calls);
  const unread = await all(body, call(), call({ responseBody: null }));
  assert.equal(unread.warned, true);
  assert.match(unread.visualComparison.warnings.join(), /1 matching call was left out: what it held could not be read here/);
  const typed = await all(body, call(), call({ status: 0, responseBody: null, error: 'net::ERR_ABORTED' }));
  assert.equal(typed.warned, true, 'a search box cancels its last request at the next letter');
  const sent = [{ field: 'requestBody', op: 'contains', value: 'sku' }];
  assert.equal((await all(sent, call({ method: 'POST', requestBody: '{"sku":1}' }), call())).visualComparison.count, 1, 'a GET sends no body');
  await assert.rejects(all(sent, call({ method: 'POST', requestBody: '{"sku":1}' }), call({ method: 'POST' })), /1\/2/);
  assert.deepEqual(everyCall([call({ resourceType: 'ping', status: null, responseBody: null }), call({ method: 'WS', responseBody: null })], { status: true, response: true }).calls, []);
});
