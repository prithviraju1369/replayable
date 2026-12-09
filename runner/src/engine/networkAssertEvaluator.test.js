import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, evaluateBackCompat, resolveSubject } from './networkAssertEvaluator.js';

const baseEvent = {
  status: 200,
  requestHeaders: { 'content-type': 'application/json', 'authorization': 'Bearer abc' },
  requestBody: '{"email":"user@test.com"}',
  responseHeaders: { 'set-cookie': 'session=xyz', 'content-type': 'application/json' },
  responseBody: '{"data":{"token":"jwt123","user":{"id":42}}}',
  error: null,
};

// 1
test('equals check on status passes', () => {
  const [r] = evaluate({ checks: [{ field: 'status', op: 'equals', value: '200' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 2
test('equals check on status fails when mismatched', () => {
  const [r] = evaluate({ checks: [{ field: 'status', op: 'equals', value: '401' }] }, baseEvent);
  assert.equal(r.passed, false);
  assert.equal(r.actual, '200');
});

// 3
test('contains check on responseBody passes', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'contains', value: 'token' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 4
test('contains check on responseBody fails when absent', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'contains', value: 'missing' }] }, baseEvent);
  assert.equal(r.passed, false);
});

// 5
test('contains check on requestBody passes', () => {
  const [r] = evaluate({ checks: [{ field: 'requestBody', op: 'contains', value: 'email' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 6
test('regex check on responseBody passes', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'regex', value: '"token":"\\w+"' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 7
test('regex check on responseBody fails for non-match', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'regex', value: '^notamatch' }] }, baseEvent);
  assert.equal(r.passed, false);
});

// 8
test('jsonpath exists check passes when path present', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'jsonpath', path: '$.data.token', exists: true }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 9
test('jsonpath exists check fails when path absent', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'jsonpath', path: '$.data.missing', exists: true }] }, baseEvent);
  assert.equal(r.passed, false);
});

// 10
test('jsonpath value check passes when value matches', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'jsonpath', path: '$.data.user.id', value: '42' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 11
test('jsonpath value check fails when value mismatches', () => {
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'jsonpath', path: '$.data.user.id', value: '99' }] }, baseEvent);
  assert.equal(r.passed, false);
});

// 12
test('jsonpath on non-JSON body fails gracefully with message', () => {
  const event = { ...baseEvent, responseBody: 'not json' };
  const [r] = evaluate({ checks: [{ field: 'responseBody', op: 'jsonpath', path: '$.x', exists: true }] }, event);
  assert.equal(r.passed, false);
  assert.ok(r.message.includes('not valid JSON'));
});

// 13
test('responseHeader exists check passes (case-insensitive)', () => {
  const [r] = evaluate({ checks: [{ field: 'responseHeader', op: 'exists', name: 'Set-Cookie' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 14
test('responseHeader contains check passes', () => {
  const [r] = evaluate({ checks: [{ field: 'responseHeader', op: 'contains', name: 'set-cookie', value: 'session' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 15
test('responseHeader equals check passes', () => {
  const [r] = evaluate({ checks: [{ field: 'responseHeader', op: 'equals', name: 'content-type', value: 'application/json' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 16
test('requestHeader exists check passes', () => {
  const [r] = evaluate({ checks: [{ field: 'requestHeader', op: 'exists', name: 'Authorization' }] }, baseEvent);
  assert.equal(r.passed, true);
});

// 17
test('requestHeader exists check fails when header absent', () => {
  const [r] = evaluate({ checks: [{ field: 'requestHeader', op: 'exists', name: 'X-Missing' }] }, baseEvent);
  assert.equal(r.passed, false);
});

// 18
test('multiple checks: all pass returns all passed=true', () => {
  const results = evaluate({
    checks: [
      { field: 'status', op: 'equals', value: '200' },
      { field: 'responseBody', op: 'contains', value: 'token' },
      { field: 'requestHeader', op: 'exists', name: 'authorization' },
    ],
  }, baseEvent);
  assert.ok(results.every(r => r.passed));
});

// 19
test('multiple checks: one fail surfaces correctly', () => {
  const results = evaluate({
    checks: [
      { field: 'status', op: 'equals', value: '200' },
      { field: 'responseBody', op: 'contains', value: 'missing' },
    ],
  }, baseEvent);
  assert.equal(results[0].passed, true);
  assert.equal(results[1].passed, false);
});

// 20 — back-compat via evaluate()
test('back-compat: expectedStatus evaluated when checks absent', () => {
  const [r] = evaluate({ expectedStatus: 200 }, baseEvent);
  assert.equal(r.passed, true);
  assert.equal(r.field, 'status');
});

// 21 — back-compat via evaluate()
test('back-compat: requestBodyContains evaluated when checks absent', () => {
  const [r] = evaluate({ requestBodyContains: 'email' }, { ...baseEvent });
  assert.equal(r.passed, true);
});

// 22 — back-compat via evaluate()
test('back-compat: responseBodyContains fails when absent', () => {
  const results = evaluate({ responseBodyContains: 'nothere' }, baseEvent);
  assert.equal(results[0].passed, false);
});

// 23 — evaluateBackCompat named export: empty spec returns empty array
test('evaluateBackCompat: empty spec returns empty array', () => {
  const results = evaluateBackCompat({}, baseEvent);
  assert.deepEqual(results, []);
});

// ---------------------------------------------------------------------------
// Extended vocabulary
// ---------------------------------------------------------------------------
const richEvent = {
  url: 'https://api.example.com/v1/orders?page=2&sort=desc',
  method: 'POST',
  status: 201,
  duration: 340,
  requestHeaders: { 'content-type': 'application/json', authorization: 'Bearer abc' },
  responseHeaders: { 'content-type': 'application/json; charset=utf-8', 'x-request-id': 'r-42' },
  requestBody: JSON.stringify({ items: [{ sku: 'A1', qty: 2 }, { sku: 'B2', qty: 1 }], coupon: '' }),
  responseBody: JSON.stringify({ id: 'o-9', total: 59.5, paid: false, tags: ['new', 'web'], customer: { name: 'Ada', email: 'ada@example.com' }, note: null }),
};
const one = (check) => evaluate({ checks: [check] }, richEvent)[0];

test('url, method and query parameters can be checked', () => {
  assert.equal(one({ field: 'url', op: 'contains', value: '/v1/orders' }).passed, true);
  assert.equal(one({ field: 'url', op: 'startsWith', value: 'https://api.example.com' }).passed, true);
  assert.equal(one({ field: 'method', op: 'equals', value: 'post' }).passed, false, 'method compare is exact');
  assert.equal(one({ field: 'method', op: 'equals', value: 'POST' }).passed, true);
  assert.equal(one({ field: 'query', name: 'page', op: 'equals', value: '2' }).passed, true);
  assert.equal(one({ field: 'query', name: 'sort', op: 'oneOf', value: 'asc, desc' }).passed, true);
  assert.equal(one({ field: 'query', name: 'missing', op: 'notExists' }).passed, true);
  assert.equal(one({ field: 'query', name: 'missing', op: 'exists' }).passed, false);
});

test('response time is a number compare', () => {
  assert.equal(one({ field: 'duration', op: 'lt', value: '1000' }).passed, true);
  assert.equal(one({ field: 'duration', op: 'gt', value: '1000' }).passed, false);
  const r = one({ field: 'duration', op: 'lt', value: 'fast' });
  assert.equal(r.passed, false); assert.match(r.message, /not a number/);
  assert.equal(evaluate({ checks: [{ field: 'duration', op: 'lt', value: '5' }] }, { ...richEvent, duration: undefined, ts: 100, endTs: 103 })[0].passed, true, 'falls back to endTs - ts');
});

test('status supports numeric comparisons and oneOf', () => {
  assert.equal(one({ field: 'status', op: 'equals', value: '201' }).passed, true);
  assert.equal(one({ field: 'status', op: 'lt', value: '300' }).passed, true);
  assert.equal(one({ field: 'status', op: 'gte', value: '400' }).passed, false);
  assert.equal(one({ field: 'status', op: 'oneOf', value: '200,201,204' }).passed, true);
  assert.equal(one({ field: 'status', op: 'notEquals', value: '500' }).passed, true);
});

test('headers accept name or legacy headerName, and more operators', () => {
  assert.equal(one({ field: 'responseHeader', headerName: 'Content-Type', op: 'startsWith', value: 'application/json' }).passed, true);
  assert.equal(one({ field: 'requestHeader', name: 'authorization', op: 'regex', value: '^Bearer ' }).passed, true);
  assert.equal(one({ field: 'responseHeader', name: 'x-request-id', op: 'isNotEmpty' }).passed, true);
  assert.equal(one({ field: 'responseHeader', name: 'set-cookie', op: 'notExists' }).passed, true);
  assert.equal(one({ field: 'responseHeader', name: 'set-cookie', op: 'isEmpty' }).passed, true, 'absent counts as empty');
});

test('JSON fields: types, nested values, arrays, null and emptiness', () => {
  assert.equal(one({ field: 'responseBody', path: '$.total', op: 'gt', value: '50' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.total', op: 'typeIs', value: 'number' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.paid', op: 'equals', value: 'false' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.customer.email', op: 'endsWith', value: '@example.com' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.tags', op: 'lengthEquals', value: '2' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.tags', op: 'contains', value: 'web' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.tags', op: 'typeIs', value: 'array' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.customer', op: 'equals', value: '{"name":"Ada","email":"ada@example.com"}' }).passed, true, 'objects compare structurally');
  assert.equal(one({ field: 'responseBody', path: '$.note', op: 'exists' }).passed, false, 'null is treated as absent');
  assert.equal(one({ field: 'responseBody', path: '$.note', op: 'isEmpty' }).passed, true);
  assert.equal(one({ field: 'responseBody', path: '$.nope', op: 'notExists' }).passed, true);
  assert.equal(one({ field: 'requestBody', path: '$.items[*].sku', op: 'contains', value: 'B2' }).passed, true, 'wildcard paths yield a list');
  assert.equal(one({ field: 'requestBody', path: '$.items', op: 'lengthGt', value: '1' }).passed, true);
  assert.equal(one({ field: 'requestBody', path: '$.coupon', op: 'isEmpty' }).passed, true);
  assert.equal(one({ field: 'requestBody', path: '$.items[0].qty', op: 'equals', value: '2' }).passed, true);
});

test('whole-body text checks and legacy jsonpath op still work', () => {
  assert.equal(one({ field: 'responseBody', op: 'contains', value: '"paid":false' }).passed, true);
  assert.equal(one({ field: 'responseBody', op: 'notContains', value: 'error' }).passed, true);
  assert.equal(one({ field: 'responseBody', op: 'jsonpath', path: '$.id', value: 'o-9' }).passed, true);
  assert.equal(one({ field: 'responseBody', op: 'jsonpath', path: '$.id', exists: true }).passed, true);
  assert.equal(one({ field: 'responseBody', op: 'jsonpath', path: '$.id', exists: true }).op, 'jsonpath', 'reported op is the recorded one');
});

test('bad input is reported, not thrown', () => {
  const r = one({ field: 'responseBody', path: '$.id', op: 'regex', value: '(' });
  assert.equal(r.passed, false); assert.match(r.message, /invalid pattern/);
  const nj = evaluate({ checks: [{ field: 'responseBody', path: '$.x', op: 'equals', value: '1' }] }, { ...richEvent, responseBody: '<html>' })[0];
  assert.equal(nj.passed, false); assert.match(nj.message, /not valid JSON/);
  assert.equal(one({ field: 'banana', op: 'equals', value: '1' }).passed, false);
  assert.equal(one({ field: 'status', op: 'squared', value: '1' }).passed, false);
});

test('warnOnly: a miss is reported as passed with warned=true', () => {
  const [r] = evaluate({ checks: [{ field: 'status', op: 'equals', value: '201', warnOnly: true }] }, baseEvent);
  assert.equal(r.passed, true);
  assert.equal(r.warned, true);
  const [ok] = evaluate({ checks: [{ field: 'status', op: 'equals', value: '200', warnOnly: true }] }, baseEvent);
  assert.equal(ok.warned, undefined);
});

test('a truncated or streaming body explains why a field rule cannot be read', () => {
  const [t] = evaluate({ checks: [{ field: 'responseBody', path: '$.data', op: 'exists' }] }, { ...baseEvent, responseBody: '{"data":{"tok', responseBodyTruncated: true });
  assert.equal(t.passed, false);
  assert.match(t.message, /capture limit/);
  const [s] = evaluate({ checks: [{ field: 'responseBody', path: '$.data', op: 'exists' }] }, { ...baseEvent, responseBody: null, responseBodyStreaming: true });
  assert.match(s.message, /streaming/);
});

test('a quoted key containing ":" or "," is a single value, not a list', () => {
  const ev = { ...baseEvent, responseBody: '{"content:encoded":"x","a,b":2}' };
  const [r1] = evaluate({ checks: [{ field: 'responseBody', path: "$['content:encoded']", op: 'equals', value: 'x' }] }, ev);
  assert.equal(r1.passed, true, r1.message);
  const [r2] = evaluate({ checks: [{ field: 'responseBody', path: "$['a,b']", op: 'equals', value: '2' }] }, ev);
  assert.equal(r2.passed, true, r2.message);
});

// A list in a response: its order and its repeats (2026-11-28; the page's own lists are
// checked by assert-list).
test('a list in a body: sorted either way, as numbers or as text, and no two the same', () => {
  const body = JSON.stringify({ items: [{ id: 3, price: 9.5, name: 'apron' }, { id: 7, price: 12, name: 'Blanket' }, { id: 9, price: 12, name: 'cushion' }], tags: ['b', 'a'], when: ['2026-11-01', '2026-11-27'] });
  const run = (path, op) => evaluate({ checks: [{ field: 'responseBody', path, op }] }, { status: 200, responseBody: body })[0];
  assert.equal(run('$.items[*].price', 'sortedAsc').passed, true, 'equal neighbours are in order');
  assert.equal(run('$.items[*].id', 'sortedAsc').passed, true);
  assert.equal(run('$.items[*].name', 'sortedAsc').passed, true, 'capital and small letters together');
  assert.equal(run('$.when', 'sortedAsc').passed, true);
  const desc = run('$.items[*].price', 'sortedDesc');
  assert.equal(desc.passed, false);
  assert.equal(desc.message, 'item 1 (9.5) comes before item 2 (12)');
  assert.equal(run('$.tags', 'sortedAsc').message, 'item 1 ("b") comes before item 2 ("a")');
  assert.equal(run('$.tags', 'sortedDesc').passed, true);
  assert.equal(run('$.items[*].id', 'unique').passed, true);
  assert.equal(run('$.items[*].price', 'unique').message, '12 is there twice (items 2 and 3)');
  assert.equal(run('$.items[0].name', 'sortedAsc').message, 'value is not a list');
  assert.equal(run('$.missing', 'unique').passed, false);
  assert.equal(run('$.items[*].price', 'sortedAsc').expected, undefined, 'these rules take no expected value');
});

test('"is there" holds for a field that holds nothing; "exists" still means there and not null', () => {
  const body = JSON.stringify({ profile: { bio: null, name: '', age: 0, ok: false, extra: {} } });
  const at = (path, op, responseBody = body) => evaluate({ checks: [{ field: 'responseBody', path, op }] }, { ...richEvent, responseBody })[0];
  for (const f of ['bio', 'name', 'age', 'ok', 'extra']) assert.equal(at(`$.profile.${f}`, 'isThere').passed, true, f);
  assert.equal(at('$.profile.missing', 'isThere').passed, false);
  assert.equal(at('$.nothing.bio', 'isThere').passed, false);
  const notJson = at('$.profile.bio', 'isThere', '<html>no</html>');
  assert.equal(notJson.passed, false); assert.match(notJson.message, /not valid JSON/);
  assert.equal(at('$.profile.bio', 'exists').passed, false, 'exists is not loosened');
  assert.equal(at('$.profile.name', 'exists').passed, true);
});

test('the whole answer as text: "does not contain" passes without it, fails with it', () => {
  const html = '<form><input name="quantity[91]" value="1"></form>';
  const rule = (value) => evaluate({ checks: [{ field: 'responseBody', op: 'notContains', value }] }, { ...richEvent, responseBody: html })[0].passed;
  assert.equal(rule('name="quantity[92]"'), true); assert.equal(rule('name="quantity[91]"'), false);
});

// Until 2026-12-06 "more than", "at least", "less than" and "at most" read the value with
// Number(): a field that held nothing passed "is less than 5" (review of 2026-12-06).
test('only a number, or a text that is one, is more or less than a number', () => {
  const judge = (body, op, value) => evaluate({ checks: [{ field: 'responseBody', path: '$.n', op, value }] }, { status: 200, responseBody: JSON.stringify(body) })[0];
  for (const [body, op, value] of [[{ n: null }, 'lt', '5'], [{ n: null }, 'gte', '0'], [{ n: '' }, 'lte', '3'], [{ n: '  ' }, 'lt', '5'], [{ n: true }, 'gte', '1'], [{ n: false }, 'lt', '1'], [{ n: [7] }, 'gt', '5'], [{ n: {} }, 'lt', '5'], [{}, 'lt', '5']]) {
    const r = judge(body, op, value);
    assert.deepEqual([r.passed, r.message], [false, 'actual value is not a number'], `${JSON.stringify(body)} ${op} ${value}`);
  }
  // A number, and a text that is one (as a header or a query value always is), still are.
  for (const [body, op, value] of [[{ n: 3 }, 'lt', '5'], [{ n: 0 }, 'gte', '0'], [{ n: 0 }, 'lte', '3'], [{ n: '3' }, 'lt', '5'], [{ n: ' 12.50 ' }, 'gt', '12'], [{ n: -1 }, 'lt', '0']]) assert.equal(judge(body, op, value).passed, true, `${JSON.stringify(body)} ${op} ${value}`);
  assert.equal(evaluate({ checks: [{ field: 'responseHeader', name: 'content-length', op: 'gt', value: '100' }] }, { status: 200, responseHeaders: { 'Content-Length': '2048' } })[0].passed, true);
  assert.equal(evaluate({ checks: [{ field: 'query', name: 'page', op: 'lte', value: '3' }] }, { status: 200, url: 'https://shop.test/items?page=2' })[0].passed, true);
  assert.deepEqual([judge({ n: 3 }, 'lt', 'few').passed, judge({ n: 3 }, 'lt', 'few').message], [false, 'expected value is not a number']);
});

// JSON.parse rounds a whole number past 9007199254740992, so "is 9007199254740992" passed on
// 9007199254740993 (review of 2026-12-06). The body is read again with such numbers kept.
test('a whole number longer than JavaScript holds is compared digit by digit, and shown with every digit', () => {
  const judge = (bodyText, op, value, path = '$.id') => evaluate({ checks: [{ field: 'responseBody', path, op, value }] }, { status: 200, responseBody: bodyText })[0];
  const one = '{"id":9007199254740993,"name":"a"}';
  assert.deepEqual([judge(one, 'equals', '9007199254740992').passed, judge(one, 'equals', '9007199254740992').actual], [false, '9007199254740993']);
  assert.equal(judge(one, 'equals', '9007199254740993').passed, true);
  assert.equal(judge(one, 'notEquals', '9007199254740992').passed, true);
  assert.equal(judge(one, 'notEquals', '9007199254740993').passed, false);
  assert.deepEqual(['gt', 'gte', 'lt', 'lte'].map(op => judge(one, op, '9007199254740992').passed), [true, true, false, false]);
  assert.deepEqual([judge(one, 'oneOf', '5, 9007199254740992').passed, judge(one, 'oneOf', '5, 9007199254740993').passed], [false, true]);
  assert.equal(judge(one, 'endsWith', '993').passed, true, 'its text is its digits');
  assert.equal(judge(one, 'typeIs', 'number').passed, true, 'and it is still a number');
  assert.equal(judge('{"id":-12345678901234567890}', 'equals', '-12345678901234567890').passed, true);
  assert.equal(judge('{"id":-12345678901234567890}', 'equals', '-12345678901234567891').passed, false);
  // In a list, and inside what is compared as a whole.
  const list = '{"items":[{"id":9007199254740993},{"id":9007199254740992}]}';
  assert.deepEqual([judge(list, 'contains', '9007199254740993', '$.items[*].id').passed, judge(list, 'contains', '9007199254740994', '$.items[*].id').passed], [true, false]);
  assert.equal(judge(list, 'unique', undefined, '$.items[*].id').passed, true, 'two ids that differ in their last digit are two ids');
  assert.match(judge(list, 'sortedAsc', undefined, '$.items[*].id').message, /item 1 \(9007199254740993\) comes before item 2 \(9007199254740992\)/);
  assert.equal(judge(list, 'sortedDesc', undefined, '$.items[*].id').passed, true);
  assert.equal(judge(list, 'equals', '{"id":9007199254740992}', '$.items[0]').passed, false);
  assert.equal(judge(list, 'equals', '{"id":9007199254740993}', '$.items[0]').passed, true);
  assert.equal(judge('{"ids":[9007199254740993,7]}', 'equals', '[9007199254740993,7]', '$.ids').passed, true);
  assert.equal(judge('{"ids":[9007199254740993,7]}', 'equals', '[9007199254740992,7]', '$.ids').passed, false);
  // What JavaScript holds exactly compares as it did.
  assert.equal(judge('{"id":42}', 'equals', '42.0').passed, true);
  assert.equal(judge('{"id":1e16}', 'equals', '10000000000000000').passed, true, 'not written as a whole number: as JavaScript reads it');
  assert.equal(judge('{"id":"9007199254740993"}', 'gt', '9007199254740992').passed, true, 'an id sent as a text');
  assert.equal(resolveSubject({ field: 'responseBody', path: '$.name' }, { responseBody: one }).exact, undefined, 'only a value that holds such a number has a second reading');
  assert.equal(resolveSubject({ field: 'responseBody', path: '$.id' }, { responseBody: one }).exact, BigInt('9007199254740993'));
});
