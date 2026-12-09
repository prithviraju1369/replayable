import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressMatcher, assignBodies, globToRegex, redactHeaders, REDACTED, safeSlice } from './networkCapture.js';

const entry = (ts, url, method = 'POST') => ({ ts, url, method, status: 200, responseBody: null, error: null });

test('overlapping calls to one endpoint get their own bodies, not the nearest-by-time one', () => {
  // request1 starts at 1000 and answers at 2800 (slow); request2 starts at 2000 and answers at 3800.
  const log = [entry(1000, 'https://x/api/search?q=shoes'), entry(2000, 'https://x/api/search?q=hats')];
  const bodies = [
    { url: 'https://x/api/search?q=shoes', method: 'POST', body: '{"q":"shoes"}', ts: 2800 },
    { url: 'https://x/api/search?q=hats', method: 'POST', body: '{"q":"hats"}', ts: 3800 },
  ];
  assignBodies(log, bodies);
  assert.equal(log[0].responseBody, '{"q":"shoes"}');
  assert.equal(log[1].responseBody, '{"q":"hats"}');
});

test('identical URLs are matched first-in-first-out and each body is used once', () => {
  const log = [entry(1000, 'https://x/api/poll', 'GET'), entry(1500, 'https://x/api/poll', 'GET'), entry(1600, 'https://x/api/poll', 'GET')];
  const bodies = [{ url: 'https://x/api/poll', method: 'GET', body: 'one', ts: 1100 }, { url: 'https://x/api/poll', method: 'GET', body: 'two', ts: 1700 }];
  assignBodies(log, bodies);
  assert.deepEqual(log.map(e => e.responseBody), ['one', 'two', null]);
});

test('falls back to the path without query when only that matches, and never overwrites an existing body', () => {
  const log = [{ ...entry(10, 'https://x/api/items?page=1', 'GET') }, { ...entry(20, 'https://x/api/items?page=2', 'GET'), responseBody: 'kept' }];
  assignBodies(log, [{ url: 'https://x/api/items', method: 'GET', body: 'page1', ts: 15 }]);
  assert.equal(log[0].responseBody, 'page1');
  assert.equal(log[1].responseBody, 'kept');
});

test('globToRegex keeps matching', () => {
  assert.ok(globToRegex('*/api/search*').test('https://x/api/search?q=1'));
  assert.ok(!globToRegex('https://x/api/*').test('https://y/api/a'));
});

test('addressMatcher: a pattern as code means it; without `glob: code` it is globToRegex, as ever', () => {
  const site = 'https://shop.test';
  const cases = [
    // The path and query, from its start to its end; a query may follow when the pattern has none.
    ['/transactions*', ['/transactions', '/transactions?limit=5', '/transactions-old'], ['/transactions?next=/home', '/transactions/public', '/api/transactions', '/transactions/']],
    ['/transactions', ['/transactions', '/transactions#top'], ['/transactions?limit=5', '/transactions?next=/home', '/transactions/1', '/transactionsx', '/api/transactions']],
    ['/transactions?limit=*', ['/transactions?limit=5', '/transactions?limit='], ['/transactions', '/transactions?page=1', '/transactionslimit=5']],
    ['/orders/*/lines', ['/orders/7/lines'], ['/orders/7/lines?a=b', '/orders/7/8/lines', '/orders/lines']],
    ['/api/**', ['/api/', '/api/a', '/api/a/b?c=d'], ['/apis', '/v2/api/a']],
    ['/a/**/b', ['/a/b', '/a/x/b', '/a/x/y/b'], ['/a/x/y/b?c', '/a/xb', '/ab']],
    ['/a.b+c(1)', ['/a.b+c(1)'], ['/aXb+c(1)', '/a.bbc(1)']],
    // The whole address, the same way; and from any place.
    [`${site}/api/*`, ['/api/orders', '/api/orders?a=1'], ['/api/orders/1', '/v2/api/orders']],
    [`${site}/**`, ['/', '/a/b/c?d=e'], []],
    ['https://*.test/api', ['/api'], ['/api?x=1', '/api/1']],
    ['**/api/orders', ['/api/orders', '/v2/api/orders'], ['/v2/api/orders?page=1', '/api/orders/1', '/myapi/orders']],
    ['**/api/*', ['/api/orders', '/v2/api/orders'], ['/api/orders/1']],
    // Anything else is a part of the address.
    ['api/orders', ['/api/orders', '/v2/api/orders/1'], ['/api/order']],
    ['*/orders/*', ['/api/orders/1', '/api/orders/1/lines'], ['/api/orders']],
  ];
  for (const [pattern, yes, no] of cases) {
    const meant = addressMatcher(pattern, 'code');
    for (const path of yes) assert.equal(meant(site + path), true, `${pattern} is ${path}`);
    for (const path of no) assert.equal(meant(site + path), false, `${pattern} is not ${path}`);
    for (const glob of [undefined, null, '', 'glob']) for (const path of [...yes, ...no]) assert.equal(addressMatcher(pattern, glob)(site + path), globToRegex(pattern).test(site + path), `${pattern} ${path}`);
  }
  assert.equal(addressMatcher(`${site}/api/*`, 'code')('http://shop.test/api/orders'), false);
  assert.equal(addressMatcher('/api/*', 'code')('not an address'), false);
  assert.equal(addressMatcher('/socket*', 'code')('wss://shop.test/socket?t=1'), true); assert.equal(addressMatcher('**', 'code')('data:text/plain,x'), false);
  // Decided on the whole address, or not at all; a recorded step as ever.
  assert.equal(addressMatcher('**/end', 'code')(`${site}/${'a'.repeat(50000)}/end`), true); assert.throws(() => addressMatcher('**/end', 'code')(`${site}/${'a'.repeat(100001)}/end`), /too long to compare/); assert.equal(addressMatcher('*/end')(`${site}/${'a'.repeat(100001)}/end`), true); assert.throws(() => addressMatcher('a'.repeat(5000))(`${site}/${'a'.repeat(5000)}`), /too long to compare/);
});

test('addressMatcher: what a pattern costs does not depend on what is in it', () => {
  const t = Date.now();
  for (const glob of ['code', undefined]) for (const pattern of ['/a**b**c**d**e**f**g**h**i**j', `${'*a'.repeat(300)}`, `/${'**/a/'.repeat(150)}x`, '*'.repeat(900), `/x${'*'.repeat(400)}y`]) for (const address of ['a'.repeat(4000), 'ab'.repeat(3000), '/a'.repeat(2000), 'abcdefghi'.repeat(800)]) addressMatcher(pattern, glob)(`https://shop.test/${address}`);
  assert.ok(Date.now() - t < 8000, `${Date.now() - t} ms`);
  assert.throws(() => addressMatcher('a'.repeat(1001), 'code'), /longer than 1000/);
  // The same answers as the patterns it stands for.
  const random = (n, letters) => { let out = ''; for (let i = 0; i < n; i++) out += letters[(seed = (seed * 1103515245 + 12345) & 0x7fffffff) % letters.length]; return out; };
  let seed = 7;
  const asRegex = (text) => { const words = text.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/(?<=\/)\*\*\/|\*\*|\*/g, m => (m === '*' ? '[^/]*' : m === '**' ? '.*' : '(?:.*/)?')); return /^(?:\/|http|\*\*)/.test(text) ? new RegExp(`^${words}$`) : new RegExp(words); };
  for (let i = 0; i < 4000; i++) {
    const pattern = random(1 + (i % 7), ['a', 'b', '/', '*', '**', '/**/', '?']), path = `/${random(i % 8, ['a', 'b', '/', '?'])}`;
    // Three stars in a row mean nothing in either reading.
    if (/\*{3}/.test(pattern)) continue;
    const url = new URL(`https://x.test${path}`), of = pattern.startsWith('/') ? url.pathname + url.search : url.href;
    assert.equal(addressMatcher(pattern, 'code')(url.href), asRegex(pattern).test(of), `${pattern} ~ ${url.href}`);
    assert.equal(addressMatcher(pattern)(url.href), globToRegex(pattern).test(url.href), `${pattern} ~ ${url.href} as recorded`);
  }
});

test('redactHeaders hides credential values and keeps everything else', () => {
  assert.deepEqual(redactHeaders({ Authorization: 'Bearer t', cookie: 'a=b', 'content-type': 'json', 'x-trace': '1' }), { Authorization: REDACTED, cookie: REDACTED, 'content-type': 'json', 'x-trace': '1' });
});

test('safeSlice cuts without appending a marker and reports the cut as a flag', () => {
  const big = 'x'.repeat(200 * 1024);
  const r = safeSlice(big);
  assert.equal(r.truncated, true);
  assert.equal(r.text.length, 100 * 1024);
  assert.deepEqual(safeSlice(null), { text: null, truncated: false });
  const log = [{ ts: 1, url: 'https://x/a', method: 'GET', status: 200, responseBody: null, error: null }];
  assignBodies(log, [{ url: 'https://x/a', method: 'GET', body: big, ts: 2 }]);
  assert.equal(log[0].responseBodyTruncated, true);
  assert.ok(!log[0].responseBody.includes('truncated'));
});
