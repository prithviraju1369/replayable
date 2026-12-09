// "Call an API" steps in a real browser, through the whole run loop: a call that makes
// data and a later one that reads it by a remembered id, a sign-in through the API that
// the browser keeps, a call without cookies, redirects, and each way a call fails.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-api-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { sendApiCall, redactResults, describeApiCall } = await import('./apiCall.js');
const { parseApiSpec, resolveApiUrl, apiHeadersFor, apiRedirect, apiWords, apiFailureMessage } = await import('./apiCallSpec.js');

const orders = new Map();
let seen = [];
let server, base, dead;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let body = '';
    req.on('data', d => { body += d; });
    req.on('end', () => {
      seen.push({ method: req.method, path: u.pathname, cookie: req.headers.cookie || '', auth: req.headers.authorization || '', type: req.headers['content-type'] || '', bypass: req.headers['x-qa-bypass'] || '', body });
      const json = (status, data, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(data)); };
      if (u.pathname === '/api/orders' && req.method === 'POST') { const id = `A-${1000 + orders.size + 1}`; orders.set(id, { id, status: 'new', ...JSON.parse(body || '{}') }); return json(201, orders.get(id), { location: `/api/orders/${id}` }); }
      const one = u.pathname.match(/^\/api\/orders\/([\w-]+)$/);
      if (one && req.method === 'GET') return orders.has(one[1]) ? json(200, orders.get(one[1])) : json(404, { error: 'no such order' });
      if (one && req.method === 'DELETE') { orders.delete(one[1]); res.writeHead(204); return res.end(); }
      if (u.pathname === '/api/login') return json(200, { user: 'ana', access_token: 'tok_live_9f8e7d6c5b4a' }, { 'set-cookie': 'sid=s3ss10n; Path=/; HttpOnly' });
      if (u.pathname === '/api/whoami') return json(200, { cookie: req.headers.cookie || '' });
      if (u.pathname === '/api/form') return json(200, { type: req.headers['content-type'] || '', fields: Object.fromEntries(new URLSearchParams(body)), empty: null });
      if (u.pathname === '/api/boom') return json(500, { error: 'the database is on fire' });
      if (u.pathname === '/old') { res.writeHead(302, { location: '/api/whoami' }); return res.end(); }
      if (u.pathname === '/away') { res.writeHead(307, { location: 'http://169.254.169.254/latest/meta-data/' }); return res.end(); }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(`<!doctype html><title>Shop</title><h1>${/sid=s3ss10n/.test(req.headers.cookie || '') ? 'Signed in as ana' : 'Not signed in'}</h1>`);
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  // A port nothing listens on.
  const probe = http.createServer(); await new Promise(r => probe.listen(0, '127.0.0.1', r)); dead = `http://127.0.0.1:${probe.address().port}`; await new Promise(r => probe.close(r));
});
after(() => new Promise(r => server.close(r)));

const api = (spec) => ({ action_type: 'api-call', value: JSON.stringify(spec) });
async function run(steps, variables = {}, extra = {}) {
  seen = [];
  const actions = [{ action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `api-${Math.random().toString(36).slice(2)}`, actions, variables, ...extra }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n), failures: results.filter(r => r.status !== 'passed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('the step as it is written', () => {
  const spec = parseApiSpec({ method: 'post', url: ' /api/orders ', headers: { 'X-Tenant': 'a', Host: 'evil', 'Bad Name': 'x', 'X-Split': 'a\r\nb' }, body: { sku: 'A1' }, remember: [{ name: 'ORDER_ID', path: '$.id' }, { name: 'bad name', path: '$.x' }] });
  assert.deepEqual([spec.method, spec.url, spec.as, spec.body, spec.timeoutMs], ['POST', '/api/orders', 'browser', '{"sku":"A1"}', 15000]);
  assert.deepEqual(spec.headers, { 'X-Tenant': 'a' }, 'a header the engine sets itself, a name that is not one and a value with a line break are left out');
  assert.equal(spec.remember.length, 1);
  assert.equal(parseApiSpec({ method: 'GET', url: 'https://a.test/x', body: 'ignored' }).body, null, 'a GET sends no body');
  assert.throws(() => parseApiSpec({ method: 'TRACE', url: '/x' }), /not one of GET, POST/);
  assert.throws(() => parseApiSpec({ method: 'GET', url: ' ' }), /no address to call/);
  assert.throws(() => parseApiSpec('{'), /its value is not valid JSON/);
  assert.equal(resolveApiUrl('/api/orders?x=1', 'https://shop.test/cart'), 'https://shop.test/api/orders?x=1');
  assert.equal(resolveApiUrl('https://api.shop.test/v1', 'about:blank'), 'https://api.shop.test/v1');
  assert.throws(() => resolveApiUrl('/api/orders', 'about:blank'), /no page is open to take it from/);
  assert.throws(() => resolveApiUrl('ftp://files.test/a', 'https://shop.test/'), /http or https addresses/);
  assert.equal(apiHeadersFor(parseApiSpec({ method: 'POST', url: '/x', body: '{"a":1}' }))['Content-Type'], 'application/json');
  assert.equal(apiHeadersFor(parseApiSpec({ method: 'POST', url: '/x', body: 'a=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } }))['content-type'], 'application/x-www-form-urlencoded');
  assert.deepEqual(apiRedirect({ status: 303, location: '/done', url: 'https://a.test/x', method: 'POST', body: '{}' }), { url: 'https://a.test/done', method: 'GET', body: null });
  assert.deepEqual(apiRedirect({ status: 307, location: '/again', url: 'https://a.test/x', method: 'POST', body: '{}' }), { url: 'https://a.test/again', method: 'POST', body: '{}' });
  assert.equal(apiRedirect({ status: 200, location: '/x', url: 'https://a.test/', method: 'GET' }), null);
  assert.equal(apiWords({ method: 'post', url: 'https://api.shop.test/v1/orders?x=1' }), 'POST api.shop.test/v1/orders');
});

test('make an order through the API, remember its id, read it back and remove it', async () => {
  orders.clear();
  const { failures, byStep } = await run([
    api({ method: 'POST', url: '/api/orders', body: '{"sku":"{{SKU}}","qty":2}', headers: { Authorization: 'Bearer {{API_TOKEN}}' }, checks: [{ field: 'status', op: 'equals', value: '201' }, { field: 'responseBody', path: '$.status', op: 'equals', value: 'new' }, { field: 'responseHeader', name: 'Location', op: 'startsWith', value: '/api/orders/' }], remember: [{ name: 'ORDER_ID', path: '$.id' }] }),
    api({ method: 'GET', url: `${base}/api/orders/{{ORDER_ID}}`, checks: [{ field: 'responseBody', path: '$.sku', op: 'equals', value: 'LINEN-1' }, { field: 'responseBody', path: '$.qty', op: 'equals', value: '2' }] }),
    api({ method: 'DELETE', url: '/api/orders/{{ORDER_ID}}' }),
    api({ method: 'GET', url: '/api/orders/{{ORDER_ID}}', checks: [{ field: 'status', op: 'equals', value: '404' }] }),
  ], { SKU: 'LINEN-1', API_TOKEN: 'run-secret-token' });
  assert.deepEqual(failures, []);
  const post = seen.find(s => s.method === 'POST');
  assert.deepEqual([post.body, post.auth, post.type], ['{"sku":"LINEN-1","qty":2}', 'Bearer run-secret-token', 'application/json']);
  assert.deepEqual(seen.filter(s => s.path.startsWith('/api/orders/')).map(s => `${s.method} ${s.path}`), ['GET /api/orders/A-1001', 'DELETE /api/orders/A-1001', 'GET /api/orders/A-1001']);
  const shown = byStep(2).visualComparison;
  assert.deepEqual([shown.kind, shown.api, shown.matched[0].status, shown.rememberedNames], ['network', true, 201, ['ORDER_ID']]);
  assert.equal(shown.matched[0].requestHeaders.Authorization, '«redacted»', 'the token is sent, and not shown');
  assert.equal(JSON.stringify(byStep(2)).includes('run-secret-token'), false);
});

test('a sign-in through the API is the browser\'s from then on; a plain call carries no cookie', async () => {
  const { failures, byStep } = await run([
    { action_type: 'assert-text-visible', value: 'Not signed in' },
    api({ method: 'POST', url: '/api/login', body: '{"user":"ana","password":"{{PASSWORD}}"}', checks: [{ field: 'responseBody', path: '$.access_token', op: 'exists' }], remember: [{ name: 'TOKEN', path: '$.access_token' }] }),
    { action_type: 'navigate', url: `${base}/account` },
    { action_type: 'assert-text-visible', value: 'Signed in as ana' },
    api({ method: 'GET', url: '/api/whoami', checks: [{ field: 'responseBody', path: '$.cookie', op: 'contains', value: 'sid=s3ss10n' }] }),
    api({ method: 'GET', url: '/api/whoami', as: 'plain', checks: [{ field: 'responseBody', path: '$.cookie', op: 'isEmpty' }] }),
    api({ method: 'GET', url: '/old', checks: [{ field: 'responseBody', path: '$.cookie', op: 'contains', value: 'sid=' }] }),
  ], { PASSWORD: 'hunter2-run-secret' });
  assert.deepEqual(failures, []);
  const login = JSON.stringify(byStep(3));
  assert.equal(login.includes('tok_live_9f8e7d6c5b4a'), false, 'a token in an answer is not on the run page: not in the body shown, not in what a rule read');
  assert.equal(login.includes('hunter2-run-secret'), false);
  assert.equal(byStep(3).visualComparison.checkResults[0].actual, '«redacted»');
  assert.equal(byStep(8).visualComparison.matched[0].finalUrl, `${base}/api/whoami`, 'a redirect is followed, and said');
});

test('each way a call fails, in words', async () => {
  const { out, byStep } = await run([
    api({ method: 'GET', url: '/api/boom' }),
    api({ method: 'GET', url: '/api/orders/NOPE', checks: [{ field: 'status', op: 'equals', value: '200' }, { field: 'responseBody', path: '$.status', op: 'equals', value: 'paid' }] }),
    api({ method: 'GET', url: `${dead}/api`, timeoutMs: 3000 }),
    api({ method: 'GET', url: '/api/whoami', remember: [{ name: 'MISSING', path: '$.nothing.here' }] }),
    api({ method: 'GET', url: '/api/orders/{{NOT_SET}}' }),
    api({ method: 'GET', url: '/api/whoami', checks: [{ field: 'duration', op: 'lt', value: '0', warnOnly: true }] }),
  ]);
  assert.equal(out.failed, true);
  // The call is named as the step writes it: an address on the page's own site by its path.
  assert.equal(byStep(2).errorMessage, 'The call GET /api/boom answered 500: its status should be less than 400 (it is 500)');
  assert.equal(byStep(3).errorMessage, 'The call GET /api/orders/NOPE answered 404: its status should be 200 (it is 404); $.status in its answer should be “paid” (it is not there)');
  assert.match(byStep(4).errorMessage, /^The call GET 127\.0\.0\.1:\d+\/api got no answer: /);
  assert.equal(byStep(5).errorMessage, 'Nothing to remember as MISSING: the answer has no $.nothing.here');
  assert.match(byStep(6).errorMessage, /NOT_SET/);
  assert.equal(byStep(7).status, 'warned');
  assert.match(byStep(7).errorMessage, /the time it took \(ms\) should be less than 0 \(it is \d+\) \(warn only\)$/);
  assert.equal(byStep(2).visualComparison.candidates[0].responseBody, '{"error":"the database is on fire"}', 'what the server said is there to read');
});

test('the cloud never calls a private, local or metadata address, also not where a redirect leads', async () => {
  const page = { url: () => 'https://shop.example/', context: () => ({ request: { fetch: async () => { throw new Error('must not be sent'); } } }) };
  await assert.rejects(() => sendApiCall(page, parseApiSpec({ method: 'GET', url: 'http://169.254.169.254/latest/meta-data/' }), { guard: true }), /169\.254\.169\.254 is a private or local address\. Hosted runs cannot reach/);
  await assert.rejects(() => sendApiCall(page, parseApiSpec({ method: 'GET', url: 'http://localhost:4000/health' }), { guard: true }), /localhost is a local name/);
  // A public address that answers with a redirect to the metadata address: the first hop is sent, the second is refused.
  const sent = [];
  const hop = { url: () => 'https://shop.example/', context: () => ({ request: { fetch: async (url) => { sent.push(url); return { status: () => 307, headers: () => ({ location: 'http://169.254.169.254/latest/meta-data/' }), body: async () => Buffer.alloc(0), dispose: async () => {} }; } } }) };
  await assert.rejects(() => sendApiCall(hop, parseApiSpec({ method: 'GET', url: 'https://93.184.216.34/away' }), { guard: true }), /169\.254\.169\.254 is a private or local address/);
  assert.deepEqual(sent, ['https://93.184.216.34/away']);
});

test('a redirect to another site does not carry the step\'s credentials', async () => {
  const sent = [];
  const answers = { 'https://api.shop.example/v1/export': { status: 302, location: 'https://files.cdn.example/dump.csv' }, 'https://files.cdn.example/dump.csv': { status: 200 }, 'https://api.shop.example/v1/old': { status: 301, location: '/v1/new' }, 'https://api.shop.example/v1/new': { status: 200 } };
  const page = { url: () => 'https://www.shop.example/', context: () => ({ request: { fetch: async (url, o) => { sent.push({ url, headers: o.headers }); const a = answers[url]; return { status: () => a.status, headers: () => (a.location ? { location: a.location } : {}), body: async () => Buffer.from('{}'), dispose: async () => {} }; } } }) };
  const spec = (path) => parseApiSpec({ method: 'GET', url: `https://api.shop.example${path}`, headers: { Authorization: 'Bearer tok', 'X-Api-Key': 'k', Accept: 'text/csv' } });
  const away = await sendApiCall(page, spec('/v1/export'), { guard: false });
  assert.deepEqual(sent.map(s => [s.url, s.headers.Authorization, s.headers['X-Api-Key'], s.headers.Accept]), [
    ['https://api.shop.example/v1/export', 'Bearer tok', 'k', 'text/csv'],
    ['https://files.cdn.example/dump.csv', undefined, undefined, 'text/csv'],
  ], 'the token and the key stay with the site the step named');
  assert.equal(away.requestHeaders.Authorization, 'Bearer tok', 'what is reported is what the step sent to the site it named');
  sent.length = 0;
  await sendApiCall(page, spec('/v1/old'), { guard: false });
  assert.equal(sent[1].headers.Authorization, 'Bearer tok', 'a redirect within the same origin keeps them');
});

test('the run\'s own headers go with a call to the tested site, and to no other', async () => {
  const sent = [];
  const page = { url: () => 'https://www.shop.example/', context: () => ({ request: { fetch: async (url, o) => { sent.push({ url, headers: o.headers }); return { status: () => 200, headers: () => ({}), body: async () => Buffer.from('{}'), dispose: async () => {} }; } } }) };
  const runHeaders = { headers: { 'X-QA-Bypass': 'let-me-in' }, sites: new Set(['shop.example']) };
  await sendApiCall(page, parseApiSpec({ method: 'GET', url: 'https://api.shop.example/v1' }), { guard: false, runHeaders });
  await sendApiCall(page, parseApiSpec({ method: 'GET', url: 'https://api.payments.example/v1' }), { guard: false, runHeaders });
  assert.equal(sent[0].headers['X-QA-Bypass'], 'let-me-in');
  assert.equal(sent[1].headers['X-QA-Bypass'], undefined, 'another company\'s API never sees the bypass header');
});

test('form fields from code go out as a form, filled in before they are written, and the password in one is shown nowhere', async () => {
  const PASSWORD = 'p&ss=w"rd *!~(x)\'';
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const { failures, results, byStep } = await run([
    api({ method: 'POST', url: '/api/form', headers: FORM, bodyAs: 'form', body: { email: '{{EMAIL}}', note: 'a+b&c=d é', qty: 2, pw: '{{PASSWORD}}' }, checks: [{ field: 'responseBody', path: '$.fields.note', op: 'equals', value: 'a+b&c=d é' }, { field: 'responseBody', path: '$.fields.email', op: 'equals', value: 'qa+id@x.com' }, { field: 'responseBody', path: '$.empty', op: 'isThere' }] }),
    // No content type written: the form's own.
    api({ method: 'POST', url: '/api/form', bodyAs: 'form', body: { a: '1' } }),
  ], { EMAIL: 'qa+id@x.com', PASSWORD });
  assert.deepEqual(failures, []);
  const [first, second] = seen.filter(s => s.path === '/api/form');
  assert.equal(first.type, 'application/x-www-form-urlencoded');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(first.body)), { email: 'qa+id@x.com', note: 'a+b&c=d é', qty: '2', pw: PASSWORD }, 'each field arrives as it was meant, also what the run filled in');
  assert.equal(first.body.includes('pw=p%26ss%3Dw%22rd+%2A%21~%28x%29%27'), true, 'written the way the run\'s scrubbing looks for it');
  assert.deepEqual([second.type, second.body], ['application/x-www-form-urlencoded', 'a=1']);
  // Not as typed, not as JSON writes it, nor as any URL encoder does.
  const strict = encodeURIComponent(PASSWORD).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  const needles = [PASSWORD, JSON.stringify(PASSWORD).slice(1, -1), encodeURIComponent(PASSWORD), strict, strict.replace(/%20/g, '+'), new URLSearchParams({ x: PASSWORD }).toString().slice(2)];
  const whole = JSON.stringify(results);
  assert.deepEqual(needles.filter(n => whole.includes(n)), []);
  assert.equal(byStep(2).visualComparison.matched[0].requestBody, 'email=qa+id@x.com&note=a+b&c=d é&qty=2&pw=«redacted»', 'what was sent is there to read, as fields');
  assert.equal(byStep(3).visualComparison.matched[0].requestBody, 'a=1');
});

test('a step without form fields is sent as it always was; form fields that cannot be read are never sent', async () => {
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const PASSWORD = 'pa"ss word!';
  const { byStep } = await run([
    api({ method: 'POST', url: '/api/form', headers: FORM, body: 'a=1&b=x+y' }),
    api({ method: 'POST', url: '/api/form', body: { a: 1, note: '{{NOTE}}' } }),
    // Written as a text, the password's quote breaks it once it is filled in.
    api({ method: 'POST', url: '/api/form', headers: FORM, bodyAs: 'form', body: '{"user":"ana","pw":"{{PASSWORD}}"}' }),
    api({ method: 'POST', url: '/api/form', headers: FORM, bodyAs: 'form', body: { list: ['a', 'b'] } }),
  ], { NOTE: 'say "hi"', PASSWORD });
  const sent = seen.filter(s => s.path === '/api/form');
  assert.deepEqual(sent.map(s => [s.type, s.body]), [['application/x-www-form-urlencoded', 'a=1&b=x+y'], ['application/json', '{"a":1,"note":"say \\"hi\\""}']], 'only the two that can be read went out');
  assert.deepEqual([byStep(2).status, byStep(3).status], ['passed', 'passed']);
  assert.equal(byStep(2).visualComparison.matched[0].requestBody, 'a=1&b=x+y', 'a text body is shown as it was sent');
  for (const n of [4, 5]) { assert.equal(byStep(n).status, 'failed'); assert.match(byStep(n).errorMessage, /form fields cannot be read: they are written as \{ "name": "value" \}, each a text or a number/); }
  assert.equal(/pa"ss|pa\\"ss|pa%22ss|ss word|ss\+word|ss%20word/.test(JSON.stringify(byStep(4))), false, 'and the password is not in what is said');
});

test('a field there whatever it holds, and an answer that does not contain a text, in words', async () => {
  const { byStep } = await run([
    api({ method: 'GET', url: '/api/whoami', checks: [{ field: 'responseBody', path: '$.nothing', op: 'isThere' }] }),
    api({ method: 'GET', url: '/', checks: [{ field: 'responseBody', op: 'notContains', value: 'Signed in as ana' }] }),
    api({ method: 'GET', url: '/', checks: [{ field: 'responseBody', op: 'notContains', value: 'Not signed in' }] }),
  ]);
  assert.equal(byStep(2).errorMessage, 'The call GET /api/whoami answered 200: $.nothing in its answer should be there, whatever it holds (it is not there)');
  assert.equal(byStep(3).status, 'passed');
  assert.equal(byStep(4).status, 'failed'); assert.match(byStep(4).errorMessage, /^The call GET \/ answered 200: its answer should not contain “Not signed in”/);
});

test('what is shown of a call is cut and has its credentials taken out', async () => {
  const call = { method: 'POST', url: 'https://a.test/login', status: 200, duration: 12, requestHeaders: { Authorization: 'Bearer abc', 'X-Api-Key': 'k', Accept: '*/*' }, requestBody: '{"user":"ana","password":"hunter2"}', responseHeaders: { 'set-cookie': 'sid=1', 'content-type': 'application/json' }, responseBody: '{"access_token":"tok","name":"Ana"}' };
  const shown = describeApiCall(call, []);
  assert.deepEqual(shown.requestHeaders, { Authorization: '«redacted»', 'X-Api-Key': '«redacted»', Accept: '*/*' });
  assert.equal(shown.responseHeaders['set-cookie'], '«redacted»');
  assert.equal(shown.requestBody.includes('hunter2'), false);
  assert.equal(shown.responseBody.includes('"tok"'), false);
  assert.match(shown.responseBody, /Ana/);
  assert.deepEqual(redactResults([{ field: 'responseBody', path: '$.data.refresh_token', op: 'exists', actual: 'r3fr3sh', passed: true }, { field: 'responseBody', path: '$.name', op: 'equals', actual: 'Ana', passed: true }, { field: 'responseHeader', name: 'Set-Cookie', op: 'exists', actual: 'sid=1', passed: true }], { responseBody: '{"data":{"refresh_token":"r3fr3sh"},"name":"Ana"}' }).map(r => r.actual), ['«redacted»', 'Ana', '«redacted»']);
  // A value is shown only when the rules' OWN reader says which fields it came from, and
  // none is a credential: the keys come with the value, from the same walk.
  const { resolveSubject: keysOf } = await import('./networkAssertEvaluator.js');
  const sample = { responseBody: JSON.stringify({ a: { 'b.c': [{ d: 1 }], "it's": 2 }, list: [5, 6] }) };
  assert.deepEqual(keysOf({ field: 'responseBody', path: "$.a['b.c'][0].d" }, sample).keyPaths, [['a', 'b.c', '0', 'd']]);
  assert.deepEqual(keysOf({ field: 'responseBody', path: "$.a['it\\'s']" }, sample).keyPaths, [['a', "it's"]], 'an escaped quote is read as the walk reads it');
  assert.deepEqual(keysOf({ field: 'responseBody', path: '$.list[*]' }, sample).keyPaths, [['list', '0'], ['list', '1']]);
  assert.deepEqual(keysOf({ field: 'responseBody', path: '$..d' }, sample).keyPaths, [['a', 'b.c', '0', 'd']]);
  assert.deepEqual(keysOf({ field: 'responseBody', path: '$.nothing' }, sample).keyPaths, []);

  const answer = { user: 'ana', access_token: 'tok_live_1', tokens: ['tok_live_2'], session: { id: 's1', secret: 'hunter2' }, users: [{ name: 'Ana', password: 'hunter2' }, { name: 'Bo', password: 'x' }], items: [{ name: 'Linen shirt', api_key: 'k_live' }, { name: 'Wool scarf' }], tags: ['new', 'sale'], '2fa_secret': 'JBSWY3DP' };
  const answered = { responseBody: JSON.stringify(answer) };
  const read = (path, op = 'exists') => {
    const subject = resolveSubjectOf({ field: 'responseBody', path }, answered);
    return { field: 'responseBody', path, op, actual: typeof subject.actual === 'object' ? JSON.stringify(subject.actual) : subject.actual, passed: true };
  };
  const { resolveSubject: resolveSubjectOf } = await import('./networkAssertEvaluator.js');
  const masked = ['$.access_token', '$.tokens[0]', '$.tokens[*]', '$.users[*].password', '$.session.*', '$.session[*]', '$..secret', '$..*', '$.*', '$.2fa_secret', '$.users[?(@.name=="Ana")].password'];
  // Paths the rules' resolver reads nothing by have nothing to show (and nothing to mask).
  for (const none of ["$.session['id','secret']", "$.users[?(@.name==']')].password"]) assert.equal(redactResults([read(none)], answered)[0].actual, undefined, none);
  const open = ['$.user', '$.items[*].name', '$.tags', '$.tags[*]', '$.users[*].name', '$..name', '$.items[0].name'];
  const out = redactResults([...masked, ...open].map(p => read(p)), answered);
  assert.deepEqual(out.slice(0, masked.length).map(r => r.actual), Array(masked.length).fill('«redacted»'), masked.join('  '));
  assert.deepEqual(out.slice(masked.length).map(r => r.actual), ['ana', '["Linen shirt","Wool scarf"]', '["new","sale"]', '["new","sale"]', '["Ana","Bo"]', JSON.stringify(['Ana', 'Bo', 'Linen shirt', 'Wool scarf']), 'Linen shirt'], 'what is known to be harmless is still there to read');
  // Items that are objects: shown, with their own credentials taken out.
  const items = redactResults([read('$.items[*]'), read('$.users'), read('$')], answered);
  assert.equal(/k_live|hunter2|tok_live/.test(JSON.stringify(items)), false);
  assert.match(String(items[0].actual), /Linen shirt/);
  // Without the reader's own word on where a value came from, nothing read by a path is shown.
  assert.deepEqual(redactResults([read('$.items[*].name'), read('$.user')]).map(r => r.actual), ['«redacted»', '«redacted»']);
  // A value that is there while the reader names no field for it (a result that is not this call's): not shown.
  assert.equal(redactResults([{ field: 'responseBody', path: '$.elsewhere', op: 'exists', actual: 'tok_live_3', passed: true }], answered)[0].actual, '«redacted»');
  // A body that is not JSON, or a resolver that fails: nothing is shown for a path that is not plain.
  assert.equal(redactResults([{ field: 'responseBody', path: '$..x', op: 'exists', actual: 'tok', passed: true }], { responseBody: 'not json' })[0].actual, '«redacted»');
  // A bare value with no name anywhere above it (a body that is a list of tokens).
  assert.equal(redactResults([{ field: 'responseBody', path: '$[0]', op: 'exists', actual: 'tok_live_9', passed: true }], { responseBody: '["tok_live_9"]' })[0].actual, '«redacted»');
  const whole = JSON.stringify(answer);
  const tricky = redactResults([{ field: 'responseBody', op: 'contains', expected: 'bob', actual: whole, passed: false }, { field: 'status', op: 'equals', actual: '200', passed: true }], answered);
  assert.equal(/tok_live_1|hunter2|k_live/.test(JSON.stringify(tricky)), false, 'a text rule on the whole answer');
  assert.match(String(tricky[0].actual), /"user":"ana"/);
  assert.equal(tricky[1].actual, '200');
  assert.equal(apiFailureMessage({ method: 'GET', url: '/x' }, { status: 200 }, redactResults([{ ...read('$.users[*].password', 'unique'), passed: false }], answered)), 'The call GET /x answered 200: $.users[*].password in its answer should have no two the same (what it is, is not shown: it may hold a credential)');
  assert.equal(apiFailureMessage({ method: 'GET', url: 'https://a.test/x' }, { status: 200 }, [{ passed: false, field: 'responseBody', path: '$.items', op: 'lengthGt', expected: '3', actual: '[1,2]' }]), 'The call GET a.test/x answered 200: $.items in its answer should have more than 3 items (it is “[1,2]”)');
});
