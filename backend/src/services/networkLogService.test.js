import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeNetworkLog, storable, MAX_ENTRIES } from './networkLogService.js';

const e = (over = {}) => ({ ts: 1, step: 2, method: 'POST', url: 'https://shop.test/api', type: 'xhr', status: 200, duration: 5, requestHeaders: { a: 'b' }, responseHeaders: {}, requestBody: '{}', responseBody: 'ok', ...over });

test('sanitizeNetworkLog keeps the declared fields and nothing else', () => {
  const out = sanitizeNetworkLog({ version: 9, startedAt: 10, dropped: 3, bodiesOmitted: 1, evil: true, entries: [e({ extra: { nested: 1 }, bodyOmitted: true, direction: 'sideways', error: 'x'.repeat(999) })] });
  assert.deepEqual(Object.keys(out).sort(), ['bodiesOmitted', 'dropped', 'entries', 'startedAt', 'version']);
  assert.equal(out.version, 1);
  const [x] = out.entries;
  assert.equal('extra' in x, false);
  assert.equal('direction' in x, false);
  assert.equal(x.bodyOmitted, true);
  assert.equal(x.error.length, 300);
  assert.deepEqual([x.step, x.method, x.status, x.requestBody, x.responseBody], [2, 'POST', 200, '{}', 'ok']);
});

test('sanitizeNetworkLog bounds bodies, headers and the number of entries', () => {
  const big = sanitizeNetworkLog({ entries: [e({ responseBody: 'y'.repeat(100000), requestHeaders: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`h${i}`, 'v'])) })] });
  assert.equal(big.entries[0].responseBody.length, 32 * 1024);
  assert.equal(Object.keys(big.entries[0].requestHeaders).length, 80);
  const many = sanitizeNetworkLog({ dropped: 2, entries: Array.from({ length: MAX_ENTRIES + 5 }, () => e()) });
  assert.equal(many.entries.length, MAX_ENTRIES);
  assert.equal(many.dropped, 7);
});

test('sanitizeNetworkLog refuses what is not a log', () => {
  assert.equal(sanitizeNetworkLog(null), null);
  assert.equal(sanitizeNetworkLog({ entries: 'no' }), null);
  assert.equal(sanitizeNetworkLog({ entries: [] }), null);
  assert.equal(sanitizeNetworkLog({ entries: [{ method: 'GET' }, 7, null] }), null);
});

test('what Postgres cannot store is taken out of every string', () => {
  assert.equal(storable('a\u0000b'), 'ab');
  assert.equal(storable('x\uD83Dy'), 'x\uFFFDy');
  assert.equal(storable('ok \uD83D\uDE00'), 'ok \uD83D\uDE00');
  const out = sanitizeNetworkLog({ entries: [e({ url: 'https://shop.test/a\u0000', responseBody: 'bin\u0000ary\uDC00', requestHeaders: { 'x-a': 'v\u0000' }, error: 'e\u0000' })] });
  const json = JSON.stringify(out);
  assert.equal(json.includes('\\u0000'), false);
  assert.equal(/\\ud[89a-f][0-9a-f]{2}/i.test(json), false);
  assert.equal(out.entries[0].responseBody, 'binary\uFFFD');
});
