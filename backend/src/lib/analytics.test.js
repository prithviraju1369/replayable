import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scrub, visitorId, isBot, uaInfo, normalizePath, cleanProps, sanitizeEvent, computeFunnel, hostOf } from './analytics.js';

test('a visitor is the same within a day, different the next day, and never the address', () => {
  const a = visitorId('203.0.113.9', 'Chrome', { day: '2026-11-13', secret: 's' });
  assert.equal(a, visitorId('203.0.113.9', 'Chrome', { day: '2026-11-13', secret: 's' }));
  assert.notEqual(a, visitorId('203.0.113.9', 'Chrome', { day: '2026-11-14', secret: 's' }));
  assert.notEqual(a, visitorId('203.0.113.10', 'Chrome', { day: '2026-11-13', secret: 's' }));
  assert.equal(a.length, 24); assert.ok(!a.includes('203'));
  assert.equal(visitorId('', 'Chrome'), null);
});

test('bots are recognised, browsers named', () => {
  assert.equal(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true);
  assert.equal(isBot(''), true);
  const chrome = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
  assert.equal(isBot(chrome), false);
  assert.deepEqual(uaInfo(chrome), { browser: 'Chrome', os: 'Mac' });
  assert.equal(uaInfo(chrome.replace('Chrome/130.0', 'Replayable/1.0.4 Chrome/130.0 Electron/33.0')).browser, 'Desktop app');
  assert.deepEqual(uaInfo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605 Version/17.0 Mobile/15E148 Safari/604.1'), { browser: 'Safari', os: 'iOS' });
});

test('paths lose ids, tokens and queries', () => {
  assert.equal(normalizePath('/sessions/0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10?tab=steps'), '/sessions/:id');
  assert.equal(normalizePath('/invite/abcDEF123'), '/invite/:token');
  assert.equal(normalizePath('/x/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/y'), '/x/:id/y');
  assert.equal(normalizePath('https://evil.example/x'), null);
  assert.equal(normalizePath('/pricing#faq'), '/pricing');
});

test('our own long page names stay readable, anything like an id or a secret does not', () => {
  for (const p of ['/record-tests-without-code', '/convert-playwright-selenium-cypress-tests', '/help/values-made-for-each-run', '/ghost-inspector-alternative']) assert.equal(normalizePath(p), p);
  for (const p of ['/x/9f8e7d6c5b4a39281706f5e4d3c2b1a0', '/x/abcdefghijklmnopqrstuvwxyzabcdef', '/x/k3v9-qm2x-77ab-zz10-pp4c-91ld', '/x/Ab-cdefgh-ijklmnop-qrstuv-wx', '/x/abcdefghijklmnop-qrstuvwxyz-ab']) assert.equal(normalizePath(p), '/x/:id');
  assert.equal(normalizePath('/invite/some-long-secret-made-of-words'), '/invite/:token');
});

test('props stay small and flat', () => {
  const p = cleanProps({ to: 'start', n: 3, ok: true, nested: { a: 1 }, list: [1], 'bad key': 'x', long: 'word '.repeat(100), id: 'run 0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10' });
  assert.deepEqual(Object.keys(p).sort(), ['id', 'long', 'n', 'ok', 'to']);
  assert.equal(p.long.length, 120); assert.equal(p.id, 'run :id');
  assert.deepEqual(cleanProps('x'), {}); assert.deepEqual(cleanProps([1]), {});
  assert.equal(Object.keys(cleanProps(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i])))).length, 12);
});

test('a browser may only send browser events, with our own referrers dropped', () => {
  assert.equal(sanitizeEvent({ name: 'signed_up', source: 'server' }), null);
  assert.equal(sanitizeEvent({ name: 'Bad Name', source: 'app' }), null);
  assert.equal(sanitizeEvent(null), null);
  const e = sanitizeEvent({ name: 'page_view', source: 'site', path: '/pricing?x=1', referrer: 'https://www.google.com/search?q=secret', screen: 'lg', utm_source: 'newsletter', props: { to: 'start' } });
  assert.deepEqual(e, { source: 'site', name: 'page_view', path: '/pricing', screen: 'lg', referrer: 'google.com', utm_source: 'newsletter', utm_medium: null, utm_campaign: null, props: { to: 'start' } });
  assert.equal(sanitizeEvent({ name: 'page_view', source: 'app', referrer: 'http://localhost:3000/pricing' }).referrer, null);
  assert.equal(hostOf('not a url'), null);
});

test('a funnel counts people who did the steps in order, and how long each took', () => {
  const t = (m) => m * 60_000;
  const events = [
    { actor: 'a', name: 'signed_up', at: t(0) }, { actor: 'a', name: 'recording_started', at: t(10) }, { actor: 'a', name: 'run_started', at: t(30) },
    { actor: 'b', name: 'run_started', at: t(1) }, { actor: 'b', name: 'signed_up', at: t(2) }, { actor: 'b', name: 'recording_started', at: t(4) },   // ran before signing up: does not count
    { actor: 'c', name: 'signed_up', at: t(0) },
    { actor: 'd', name: 'recording_started', at: t(5) },                                                                                           // never signed up
    { actor: null, name: 'signed_up', at: t(0) },
  ];
  const f = computeFunnel(events, ['signed_up', 'recording_started', ['run_started', 'batch_started']]);
  assert.deepEqual(f.map(s => s.reached), [3, 2, 1]);
  assert.equal(f[1].ofPrevious, 2 / 3); assert.equal(f[2].ofFirst, 1 / 3);
  assert.equal(f[1].medianSeconds, 120); assert.equal(f[2].medianSeconds, 1200); assert.equal(f[0].medianSeconds, null);
  assert.deepEqual(computeFunnel([], ['a', 'b']).map(s => s.reached), [0, 0]);
});

test('codes and keys never survive in a stored text', () => {
  assert.equal(scrub('POST /auth/invitations/s3cr3tTok/accept'), 'POST /auth/invitations/:token/accept');
  assert.equal(scrub('POST /auth/handoff/K7PQ-3M2X/claim'), 'POST /auth/handoff/:token/claim');
  assert.equal(scrub('/invite/abc'), '/invite/:token');
  assert.equal(scrub('PUT /sessions/0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10/secrets/CARD_NUMBER'), 'PUT /sessions/:id/secrets/:token');
  assert.equal(scrub('key qa_ci_AbCdEf0123456789AbCdEf0123'), 'key qa_ci_:key');
  assert.equal(scrub('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0aaaaaaaaaaa.sigsigsigsigsigsigsigsig'), ':id.:id.:id');
  assert.equal(scrub('Run tests'), 'Run tests');
  assert.equal(cleanProps({ message: 'POST /auth/invitations/s3cr3tTok/accept' }).message, 'POST /auth/invitations/:token/accept');
});
