import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNetworkLog, stepAt, MAX_ENTRIES, MAX_BODY, MAX_BODIES_TOTAL } from './networkInspector.js';
import { REDACTED } from './networkCapture.js';

const call = (over = {}) => ({ ts: 100, url: 'https://shop.test/api/login', method: 'POST', status: 200, resourceType: 'xhr', requestHeaders: { 'content-type': 'application/json' }, requestBody: '{"user":"ada"}', responseHeaders: { 'content-type': 'application/json' }, responseBody: '{"ok":true}', error: null, duration: 12, ...over });
const logOf = (calls = [], other = [], extra = {}) => Object.assign([...calls], { other, secrets: [], ...extra });

test('stepAt gives the last step that had started', () => {
  const steps = [{ sequence: 1, ts: 100 }, { sequence: 2, ts: 200 }, { sequence: 3, ts: 300 }];
  assert.equal(stepAt(50, steps), null);
  assert.equal(stepAt(100, steps), 1);
  assert.equal(stepAt(250, steps), 2);
  assert.equal(stepAt(999, steps), 3);
});

test('calls and other requests are merged in time order, each with its step', () => {
  const log = logOf(
    [call({ ts: 250 })],
    [{ ts: 110, url: 'https://shop.test/', method: 'GET', resourceType: 'document', status: 200, requestHeaders: {}, responseHeaders: {}, error: null, duration: 30 },
     { ts: 300, url: 'https://shop.test/logo.png', method: 'GET', resourceType: 'image', status: 0, requestHeaders: {}, responseHeaders: {}, error: 'net::ERR_ABORTED' }],
  );
  const out = buildNetworkLog(log, { steps: [{ sequence: 1, ts: 100 }, { sequence: 2, ts: 200 }], startedAt: 90 });
  assert.equal(out.version, 1);
  assert.equal(out.startedAt, 90);
  assert.deepEqual(out.entries.map(e => [e.type, e.step, e.status]), [['document', 1, 200], ['xhr', 2, 200], ['image', 2, 0]]);
  assert.equal(out.entries[1].requestBody, '{"user":"ada"}');
  assert.equal(out.entries[1].responseBody, '{"ok":true}');
  assert.equal('responseBody' in out.entries[0], false);
  assert.equal(out.entries[2].error, 'net::ERR_ABORTED');
  assert.equal(out.dropped, 0);
});

test('run-wide headers are hidden by name and secret values leave addresses', () => {
  const log = logOf([call({ url: 'https://shop.test/api?token=s3cretvalue', requestHeaders: { 'X-QA-Bypass': 'abc123', accept: '*/*', referer: 'https://shop.test/in?token=s3cretvalue' }, responseHeaders: { location: '/next?token=s3cretvalue' } })], [], { secrets: ['s3cretvalue'] });
  const out = buildNetworkLog(log, { hideHeaders: ['x-qa-bypass'] });
  const [e] = out.entries;
  assert.equal(JSON.stringify(out).includes('s3cretvalue'), false);
  assert.equal(e.requestHeaders.referer.startsWith('https://shop.test/in?token='), true);
  assert.equal(e.requestHeaders['X-QA-Bypass'], REDACTED);
  assert.equal(e.requestHeaders.accept, '*/*');
  assert.equal(e.url.includes('s3cretvalue'), false);
});

test('a long body is cut, and bodies stop once the run total is spent', () => {
  const big = 'x'.repeat(MAX_BODY + 10);
  const [e] = buildNetworkLog(logOf([call({ responseBody: big })])).entries;
  assert.equal(e.responseBody.length, MAX_BODY);
  assert.equal(e.responseBodyTruncated, true);

  const many = Array.from({ length: Math.ceil(MAX_BODIES_TOTAL / MAX_BODY) + 3 }, (_, i) => call({ ts: i, requestBody: null, responseBody: big }));
  const out = buildNetworkLog(logOf(many));
  assert.ok(out.bodiesOmitted >= 2);
  assert.equal(out.entries.at(-1).bodyOmitted, true);
  assert.equal('responseBody' in out.entries.at(-1), false);
  assert.ok(out.entries.reduce((n, x) => n + (x.responseBody?.length || 0), 0) <= MAX_BODIES_TOTAL);
});

test('over the limit, requests without a body are dropped before calls', () => {
  const other = Array.from({ length: MAX_ENTRIES + 50 }, (_, i) => ({ ts: i, url: `https://shop.test/a${i}.js`, method: 'GET', resourceType: 'script', status: 200, requestHeaders: {}, responseHeaders: {}, error: null }));
  const out = buildNetworkLog(logOf([call({ ts: 5 }), call({ ts: MAX_ENTRIES + 40 })], other, { otherDropped: 7 }));
  assert.equal(out.entries.length, MAX_ENTRIES);
  assert.equal(out.entries.filter(e => e.type === 'xhr').length, 2);
  assert.equal(out.dropped, 52 + 7);
});

test('a websocket frame and a redirect keep their marks', () => {
  const log = logOf([
    { ts: 1, url: 'wss://shop.test/live', method: 'WS', status: 101, kind: 'websocket', direction: 'received', requestHeaders: {}, requestBody: null, responseHeaders: {}, responseBody: 'hello', error: null, duration: 0 },
    call({ ts: 2, finalUrl: 'https://shop.test/api/v2/login' }),
  ]);
  const [ws, redirected] = buildNetworkLog(log).entries;
  assert.deepEqual([ws.type, ws.direction, ws.responseBody], ['websocket', 'received', 'hello']);
  assert.equal(redirected.finalUrl, 'https://shop.test/api/v2/login');
});

test('a live connection that answered and was closed later is no failed request; one that never answered is', () => {
  const live = (over) => call({ method: 'GET', error: 'net::ERR_ABORTED', responseBody: null, responseHeaders: { 'content-type': 'text/event-stream' }, ...over });
  const out = buildNetworkLog(logOf([live({ ts: 100 }), live({ ts: 200, status: 0, responseHeaders: {} }), live({ ts: 300, responseHeaders: { 'content-type': 'application/json' } })]), { steps: [], startedAt: 90 });
  assert.deepEqual(out.entries.map(e => [e.status, e.error]), [[200, undefined], [0, 'net::ERR_ABORTED'], [200, 'net::ERR_ABORTED']]);
});
