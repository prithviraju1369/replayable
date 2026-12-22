import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { executeJob } from './testExecutor.js';
import { addressPart } from './valueCompare.js';
import { handleBrowser } from './browserSteps.js';
import { handleNavigate } from './actionHandlers.js';

const PAGE = `<!doctype html><title>Shop</title><body style="margin:0"><h1 id="t">Shop</h1><p id="log"></p>
<canvas id="c" width="200" height="100" style="display:block"></canvas>
<button id="covered" onclick="say('covered')" style="position:absolute;left:300px;top:10px;width:80px;height:30px">Covered</button><div style="position:absolute;left:290px;top:0;width:110px;height:50px;background:#eee"></div>
<button id="b" onclick="say('click '+event.ctrlKey+' '+event.shiftKey)">B</button>
<ul><li class="i" onclick="say('1')">One</li><li class="i" onclick="say('2')">Two</li><li class="i done" onclick="say('3')">Three <b>x</b></li></ul>
<input id="off" disabled value="a"><input id="f" onfocus="say('focus')" onblur="say('blur')"><input id="r" type="range" min="0" max="100" oninput="say('r'+this.value)" onchange="say('c'+this.value)">
<label><input type="checkbox" class="k" disabled> a</label><label><input type="checkbox" class="k"> b</label>
<select id="m" multiple onchange="say([...this.selectedOptions].map(o=>o.value).join('+'))"><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>
<form id="form" onsubmit="event.preventDefault();say('sent '+new FormData(this).get('q'))"><input name="q" value="hat"></form>
<div><input type="password" value="hunter2" aria-label="P"><template><input type="password" value="hunter2"></template></div><input type="file" id="file" onchange="this.files[0].text().then(say)"><input id="pw" type="password" value="hunter2">
<div id="drag" style="width:40px;height:20px;background:#ccc;position:relative" onmousedown="window.x0=event.clientX" onmouseup="say('moved '+(event.clientX-window.x0))"></div>
<button role="tab" aria-selected="true" id="tab1">Tab</button><button role="tab" aria-selected="false" id="tab2">Tab</button>
<a href="/two?q=1#h" data-id="77" id="a">A</a><div style="height:3000px"></div><p id="deep">Deep</p>
<script>const all=[];function say(x){all.push(x);document.getElementById('log').textContent=all.join(', ');}
document.getElementById('c').addEventListener('click',e=>say('at '+e.offsetX+','+e.offsetY));
document.getElementById('t').addEventListener('click',()=>{setTimeout(()=>say('late'),1000)});
document.title='Shop';</script></body>`;
const TWO = `<!doctype html><title>Two</title><p id="now"></p><p id="w"></p><p id="c"></p><p id="g"></p><script>const d=()=>{document.getElementById('now').textContent=new Date().toISOString().slice(0,16);document.getElementById('w').textContent=innerWidth;document.getElementById('c').textContent=document.cookie};d();addEventListener('resize',d);setInterval(d,1000);setTimeout(()=>{const p=document.createElement('p');p.id='soon';p.textContent='soon';document.body.append(p)},60000);
window.where=()=>navigator.geolocation.getCurrentPosition(p=>{document.getElementById('g').textContent=p.coords.latitude+','+p.coords.longitude})</script><button id="where" onclick="where()">Where</button>`;
// The date as the page reads it, and a timer that is due soon after the page loads.
const THREE = `<!doctype html><title>Three</title><p id="now"></p><p id="ms"></p><script>const d=()=>{document.getElementById('now').textContent=new Date().toISOString().slice(0,16);document.getElementById('ms').textContent=String(Date.now())};d();setInterval(d,100);
setTimeout(()=>{const p=document.createElement('p');p.id='soon';p.textContent='soon';document.body.append(p)},300)</script>`;
let server, base, n = 0;
before(async () => { server = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(q.url.startsWith('/two') ? TWO : q.url.startsWith('/three') ? THREE : PAGE); }); await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());
const C = (locator, how) => ({ locator: typeof locator === 'string' ? { css: locator } : locator, key: 'k', shown: 'x', always: true, ...(how ? { how } : {}) });
const step = (action_type, locator, value = null, how = null) => ({ action_type, value: value == null || typeof value === 'string' ? value : JSON.stringify(value), ...(locator ? { code: C(locator, how) } : {}) });
const open = (path = '/') => ({ action_type: 'navigate', url: base + path, value: 'fresh', code: { src: ['a:1'] } });
const says = (css, value, op = 'equals') => step('assert-element-has', css, { target: css, rules: [{ kind: 'text', op, value }] });
const rule = (css, r) => step('assert-element-has', css, { target: css, rules: [r] });
async function run(steps, variables = {}) {
  const results = [];
  await executeJob({ runId: `bs-${++n}`, actions: steps.map((s, i) => ({ id: String(i), sequence: i + 1, ...s })), variables, figmaConfig: null, basicAuth: null }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} }, slot: false });
  return { results, failed: results.filter(r => r.status === 'failed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}
const passes = async (steps, v) => assert.deepEqual((await run([open(), ...steps], v)).failed, []);
const fails = async (s, re, steps = []) => { const r = await run([open(), ...steps, { ...s, code: { ...(s.code || {}), within: undefined } }]); assert.equal(r.failed.length, 1, JSON.stringify(s)); assert.match(r.failed[0], re); };

test('clicks as code does them: forced, at a place, with a key held, each of them', async () => {
  await passes([step('click', '#c', null, { at: 'topLeft' }), step('click', '#c', null, { at: { x: 80, y: 75 } }), says('#log', 'at 1,1, at 80,75')]);
  await passes([step('click', '#covered', null, { force: true }), step('click', '#b', null, { keys: ['Shift'] }), step('click', '.i', null, { all: true }), says('#log', 'click false true, 1, 2, 3', 'contains')]);
  await fails(step('click', '#covered'), /Timeout|intercepts/);
});
test('fields by force, several options, every box', async () => {
  await passes([step('fill', '#off', 'forced', { force: true }), rule('#off', { kind: 'value', op: 'equals', value: 'forced', of: 'raw' }), step('check', '.k', 'true', { all: true, force: true }), rule({ css: '.k', nth: 0 }, { kind: 'state', name: 'checked' }), rule({ css: '.k', nth: 1 }, { kind: 'state', name: 'checked' }),
    step('select', '#m', 'a', { options: ['a', 'C'] }), rule('#m', { kind: 'property', name: 'selectedOptions.length', op: 'numEquals', value: '2' }), says('#log', 'a+c', 'contains'), step('select', '#m', '', { options: [] }), rule('#m', { kind: 'property', name: 'selectedOptions.length', op: 'numEquals', value: '0' })]);
});
test('focus, blur, send a form, scroll to it, a slider, dragged by a distance, a real file', async () => {
  await passes([step('element', '#f', { do: 'focus' }), rule('#f', { kind: 'state', name: 'focused' }), step('element', '#f', { do: 'blur' }), rule('#f', { kind: 'state', name: 'notFocused' }), step('element', '#form', { do: 'submit' }), step('element', '#r', { do: 'setValue', value: '25' }), says('#log', 'sent hat, r25, c25', 'contains'),
    rule('#deep', { kind: 'state', name: 'notInView' }), step('element', '#deep', { do: 'scrollTo' }), rule('#deep', { kind: 'state', name: 'inView' }), step('element', '#drag', { do: 'scrollTo' }), step('drag-offset', '#drag', { deltaX: 10, deltaY: 0 }), says('#log', 'moved 10', 'contains'),
    step('upload', '#file', { files: [{ name: 'a.txt', text: 'Grüße, 12' }] }), says('#log', 'Grüße, 12', 'contains')]);
  await fails(step('element', '#t', { do: 'submit' }), /no form/); await fails(step('element', '#t', { do: 'setValue', value: 'x' }), /field/); await fails(step('element', '#t', { do: 'explode' }), /does not know/);
});
test('properties, sizes, any style, what is not so', async () => {
  await passes([rule('#a', { kind: 'property', name: 'dataset.id', op: 'equals', value: '77' }), rule('#a', { kind: 'property', name: 'nope', op: 'notExists' }), rule('#a', { kind: 'property', name: 'tagName', op: 'equals', value: 'A' }), rule('#a', { kind: 'attribute', name: 'href', op: 'notEquals', value: '/x' }), rule('#a', { kind: 'attribute', name: 'nope', op: 'notContains', value: 'x' }),
    rule('#c', { kind: 'size', name: 'width', op: 'equals', value: 200 }), rule('#c', { kind: 'size', name: 'height', op: 'lt', value: 101 }), rule('#drag', { kind: 'style', name: 'position', value: 'relative' }), rule('#drag', { kind: 'style', name: 'position', op: 'notEquals', value: 'static' }),
    rule('#t', { kind: 'count', op: 'gt', value: 2, code: { css: '.i' } }), { ...step('remember', '.i', { name: 'N', from: 'count' }) }, rule('#t', { kind: 'count', op: 'equals', value: '{{N}}', code: { css: '.i' } }), step('remember', '#drag', { name: 'COLOUR', from: 'style', style: 'background-color' }), rule('#drag', { kind: 'style', name: 'background-color', value: '{{COLOUR}}' })]);
  for (const r of [{ kind: 'property', name: 'value', op: 'equals', value: 'hunter2' }, { kind: 'property', name: 'outerHTML', op: 'contains', value: 'hunter2' }, { kind: 'property', name: 'defaultValue', op: 'notEmpty' }, { kind: 'property', name: 'valueAsNumber', op: 'exists' }]) await fails(rule('#pw', r), /never read/);
  await fails(rule('#a', { kind: 'property', name: 'constructor.constructor', op: 'exists' }), /could not be read/); await fails(rule('#a', { kind: 'attribute', name: 'data-id', op: 'notEquals', value: '77' }), /should not be “77”/); await fails(rule('#c', { kind: 'size', name: 'width', op: 'equals', value: 10 }), /200 pixels/);
});
test('locators: states, without, either', async () => {
  await passes([rule({ role: 'tab', selected: true }, { kind: 'attribute', name: 'id', op: 'equals', value: 'tab1' }), rule({ role: 'tab', selected: false }, { kind: 'attribute', name: 'id', op: 'equals', value: 'tab2' }), says({ css: '.i', hasNotText: 'One', nth: 0 }, 'Two'), says({ css: '.i', hasNot: { css: 'b' }, nth: -1 }, 'Two'), says({ css: '#nope', or: { css: '#t' } }, 'Shop')]);
});
test('either this or that', async () => {
  const any = (...checks) => ({ action_type: 'assert-any', value: JSON.stringify({ checks }) });
  const vis = (css) => ({ action_type: 'assert-element-visible', value: null, code: C(css) });
  const t0 = Date.now();
  await passes([any(vis('#nope'), { action_type: 'assert-page', value: JSON.stringify({ what: 'address', op: 'contains', value: 'localhost' }) })]);
  assert.ok(Date.now() - t0 < 9000, 'over as soon as one is so');
  await passes([step('click', '#t'), any(vis('#nope'), says('#log', 'late', 'contains'))]);
  await fails({ ...any({ ...vis('#nope') }, { action_type: 'assert-page', value: JSON.stringify({ what: 'title', op: 'equals', value: 'x' }) }) }, /None of the 2 is so: \(1\).*\(2\)/);
  await fails(any(vis('#t')), /needs 2 to/); await fails(any(vis('#t'), { action_type: 'click', code: C('#t') }), /it knows/); await fails({ action_type: 'assert-any', value: 'x' }, /cannot be read/);
});
test('cookies and stored values; what they hold is never told', async () => {
  const b = (v) => ({ action_type: 'browser', value: JSON.stringify(v) }), a = (v) => ({ action_type: 'assert-browser', value: JSON.stringify(v) });
  await passes([b({ do: 'setCookie', name: 'tok', value: 'abc' }), a({ what: 'cookie', name: 'tok', op: 'equals', value: 'abc' }), open('/two'), says('#c', 'tok=abc', 'contains'), b({ do: 'deleteCookies', name: 'tok' }), a({ what: 'cookie', name: 'tok', op: 'notExists' }), b({ do: 'setCookie', name: 'x', value: '1' }), b({ do: 'deleteCookies' }), a({ what: 'cookie', name: 'x', op: 'notExists' }),
    b({ do: 'setStorage', key: 'k', value: 'v {"a":1}' }), a({ what: 'localStorage', name: 'k', op: 'contains', value: '"a":1' }), a({ what: 'sessionStorage', name: 'k', op: 'notExists' }), b({ do: 'setStorage', key: 's', value: '1', session: true }), a({ what: 'sessionStorage', name: 's', op: 'exists' }), b({ do: 'clearStorage' }), a({ what: 'localStorage', name: 'k', op: 'notExists' }), a({ what: 'sessionStorage', name: 's', op: 'equals', value: '1' })]);
  const r = await run([open(), b({ do: 'setCookie', name: 'tok', value: 'SECRETVALUE' }), a({ what: 'cookie', name: 'tok', op: 'equals', value: 'other' }), b({ do: 'setStorage', key: 'k', value: 'SECRETVALUE' }), a({ what: 'localStorage', name: 'k', op: 'equals', value: 'other' })]);
  assert.equal(r.failed.length, 2); assert.ok(!JSON.stringify(r.results).includes('SECRETVALUE'));
  await fails(b({ do: 'setCookie', name: 'x', value: '1', domain: 'evil.example' }), /for “evil\.example”/);
  const none = await run([b({ do: 'setCookie', name: 'x', value: '1' })]); assert.match(none.failed[0], /No page is open/);
});
test('every cookie of the browser is deleted, whatever its site: one of 127.0.0.1 from a page of localhost', async () => {
  const b = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
  const far = `http://127.0.0.1:${server.address().port}`;
  const goFar = { action_type: 'navigate', url: `${far}/two`, value: 'fresh', code: { src: ['a:1'] } };
  const r = await run([goFar, b({ do: 'setCookie', name: 'far', value: '1' }), open('/two'), b({ do: 'setCookie', name: 'near', value: '2' }), says('#c', 'near=2'), b({ do: 'deleteCookies' }), goFar, says('#c', 'far=1', 'notContains'), open('/two'), says('#c', 'near=2', 'notContains')]);
  assert.deepEqual(r.failed, []);
  // The cookie was there on its own site before the step.
  assert.deepEqual((await run([goFar, b({ do: 'setCookie', name: 'far', value: '1' }), open('/two'), goFar, says('#c', 'far=1')])).failed, []);
});
test('window size, clock, location, tabs', async () => {
  const b = (v) => ({ action_type: 'browser', value: JSON.stringify(v) }), tabs = (op, value) => ({ action_type: 'assert-browser', value: JSON.stringify({ what: 'tabs', op, value }) });
  const r = await run([open('/two'), b({ do: 'windowSize', width: 412, height: 600 }), says('#w', '412'), tabs('numEquals', '1'), b({ do: 'newTab', url: `${base}/two?x` }), tabs('numEquals', '2'), { action_type: 'assert-page', value: JSON.stringify({ what: 'address', part: 'search', op: 'equals', value: '?x' }) }, { action_type: 'switch-tab', value: JSON.stringify({ tab_ordinal: 0 }) }, b({ do: 'location', latitude: 48.5, longitude: 9 }), step('click', '#where'), says('#g', '48.5,9')]);
  assert.deepEqual(r.failed, []);
  const c = await run([open('/two'), b({ do: 'clock', at: '2030-01-02T03:04:00Z' }), open('/two'), says('#now', '2030-01-02T03:04'), step('assert-element-not-visible', '#soon'), b({ do: 'clockForward', ms: 61000 }), step('assert-element-visible', '#soon'), says('#now', '2030-01-02T03:05')]);
  assert.deepEqual(c.failed, []);
  for (const [v, re] of [[{ do: 'newTab', url: 'file:///etc/hosts' }, /opens web pages only/], [{ do: 'windowSize', width: 1, height: 1 }, /from 100/], [{ do: 'clockForward', ms: 5 }, /has to set it/], [{ do: 'clock', at: 'soon' }, /not a date/], [{ do: 'location', latitude: 100, longitude: 0 }, /latitude/], [{ do: 'rm' }, /does not know/]]) await fails(b(v), re);
});
test('only the page’s date stands still: its timers go on, on the next page and in a new tab; one run sets the clock one way', async () => {
  const b = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
  const date = await run([open('/three'), b({ do: 'clock', at: '2030-01-02T03:04:00Z', only: 'date' }), open('/three'), says('#now', '2030-01-02T03:04'), step('assert-element-visible', '#soon'),
    b({ do: 'newTab', url: `${base}/three?tab` }), says('#now', '2030-01-02T03:04'), step('assert-element-visible', '#soon')]);
  assert.deepEqual(date.failed, []);
  // Without a time: the moment of the step, and it stays there while the timers run.
  const now = await run([open('/three'), b({ do: 'clock', only: 'date' }), open('/three'), step('assert-element-visible', '#soon'), step('remember', '#ms', { name: 'MS', from: 'text' }), { action_type: 'wait', value: '400' }, says('#ms', '{{MS}}')]);
  assert.deepEqual(now.failed, []);
  // The whole clock, as it always was: the timer waits until the clock is moved on.
  const whole = await run([open('/three'), b({ do: 'clock', at: '2030-01-02T03:04:00Z' }), open('/three'), says('#now', '2030-01-02T03:04'), { action_type: 'wait', value: '600' }, step('assert-element-not-visible', '#soon'), b({ do: 'clockForward', ms: 1000 }), step('assert-element-visible', '#soon')]);
  assert.deepEqual(whole.failed, []);
  // Playwright's fixed date and its stopped timers do not undo each other: the second way is refused.
  await fails(b({ do: 'clock', at: '2030-01-02T03:04:00Z', only: 'date' }), /stopped the page’s whole clock/, [b({ do: 'clock' })]);
  await fails(b({ do: 'clock' }), /set only the page’s date/, [b({ do: 'clock', at: '2030-01-02T03:04:00Z', only: 'date' })]);
  await fails(b({ do: 'clockForward', ms: 1000 }), /no stopped clock to move on/, [b({ do: 'clock', only: 'date' })]);
  // The same way twice is no mix.
  assert.deepEqual((await run([open('/three'), b({ do: 'clock', at: '2030-01-02T03:04:00Z', only: 'date' }), b({ do: 'clock', at: '2031-05-06T07:08:00Z', only: 'date' }), open('/three'), says('#now', '2031-05-06T07:08')])).failed, []);
});
test('a part of the address, and what it is not', async () => {
  const p = (v) => ({ action_type: 'assert-page', value: JSON.stringify(v) });
  const r = await run([open('/two?q=1#h'), p({ what: 'address', part: 'search', op: 'equals', value: '?q=1' }), p({ what: 'address', part: 'hash', op: 'equals', value: '#h' }), p({ what: 'address', part: 'path', op: 'equals', value: '/two' }), p({ what: 'address', part: 'protocol', op: 'equals', value: 'http:' }), p({ what: 'address', part: 'hostname', op: 'notEquals', value: 'x' }), p({ what: 'address', op: 'notEquals', value: 'http://x.test/' }), p({ what: 'title', op: 'notEquals', value: 'x' }), p({ what: 'text', op: 'notMatches', value: 'Book now' }), open('/two'), p({ what: 'address', part: 'search', op: 'empty' })]);
  assert.deepEqual(r.failed, []);
  assert.equal(addressPart('https://a.test:8443/x?y#z', 'host'), 'a.test:8443'); assert.equal(addressPart('nonsense', 'host'), '');
});
test('a typed password is not read from the markup; a key held; several options as the recorder keeps them', async () => {
  const pw = { action_type: 'navigate', url: `${base}/`, value: 'fresh', code: { src: ['a:1'] } };
  const { failed, results } = await run([pw, step('element', '#f', { do: 'setValue', value: 'x' }), rule('body', { kind: 'property', name: 'innerHTML', op: 'contains', value: 'hunter2' })]);
  assert.equal(failed.length, 1); assert.ok(!JSON.stringify(results.map(r => ({ ...r, value: null }))).includes('value="hunter2"'));
  await passes([step('element', '#b', { do: 'click', keys: ['Shift'] }), says('#log', 'click false true', 'contains'), step('select', '#m', '["A","C"]'), says('#log', 'a+c', 'contains')]);
});

// ── A value stored before the first page (a step from code marked `early`) ─────
// Two sites: a storage is the site's own (scheme, host and port), so a second port is another site.
let site, other, siteBase, otherBase;
const seen = [];
const SITE = (path) => {
  if (path === '/away') return { status: 302, location: `${otherBase}/page` };
  if (path === '/away-and-back') return { status: 302, location: `${otherBase}/back` };
  if (path === '/api') return { body: '{"ok":true}', type: 'application/json' };
  const frame = path === '/framed' ? `<iframe src="${otherBase}/frame"></iframe>` : '';
  // What the page's own script finds while it loads, written into the page.
  return { body: `<!doctype html><title>Site</title><p id="k"></p><p id="n"></p><p id="s"></p><p id="fk">waiting</p>${frame}<button id="drop" onclick="localStorage.removeItem('k')">Drop</button>
<script>const k=localStorage.getItem('k');document.getElementById('k').textContent=k??'none';document.getElementById('n').textContent=String((k||'').length);document.getElementById('s').textContent=sessionStorage.getItem('s')??'none';
addEventListener('message',e=>{document.getElementById('fk').textContent=String(e.data)})</script>` };
};
const OTHER = (path) => ({ body: path === '/frame' ? `<script>parent.postMessage(localStorage.getItem('k')??'none','*')</script>`
  : path === '/back' ? `<script>location.href=${JSON.stringify(`${siteBase}/store`)}</script>`
  : `<!doctype html><title>Other</title><p id="k"></p><script>document.getElementById('k').textContent=localStorage.getItem('k')??'none'</script>` });
const serve = (answer, log) => http.createServer((q, r) => { log?.push(q.url); const a = answer(q.url); if (a.status) { r.writeHead(a.status, { Location: a.location }); r.end(); return; } r.setHeader('Content-Type', a.type || 'text/html'); r.end(a.body); });
before(async () => {
  site = serve(SITE, seen); other = serve(OTHER);
  await Promise.all([new Promise(r => site.listen(0, r)), new Promise(r => other.listen(0, r))]);
  siteBase = `http://localhost:${site.address().port}`; otherBase = `http://localhost:${other.address().port}`;
});
after(() => { site.close(); other.close(); });
const kept = (v, early = true) => ({ action_type: 'browser', value: JSON.stringify({ ...v, ...(early ? { early: true } : {}) }) });
const go = (url) => ({ action_type: 'navigate', url, value: 'fresh', code: { src: ['a:1'] } });
const holds = (what, name, op, value) => ({ action_type: 'assert-browser', value: JSON.stringify({ what, name, op, ...(value != null ? { value } : {}) }) });
const pageOnly = (log) => log.filter(u => u !== '/favicon.ico');

test('a value stored before the first page is in that page before its own scripts run, once, with one load and nothing before it', async () => {
  seen.length = 0;
  const one = await run([kept({ do: 'setStorage', key: 'k', value: 'v1' }), go(`${siteBase}/store`), says('#k', 'v1')]);
  assert.deepEqual(one.failed, []);
  assert.deepEqual(pageOnly(seen), ['/store'], 'the page is asked for once, and nothing is asked before it');
  // The page drops it: loaded again and opened again, it stays away.
  const r = await run([kept({ do: 'setStorage', key: 'k', value: 'v1' }), go(`${siteBase}/store`), says('#k', 'v1'), step('click', '#drop'), { action_type: 'history', value: 'reload' }, says('#k', 'none'), go(`${siteBase}/store`), says('#k', 'none')]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.results.map(x => x.status), ['passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed', 'passed']);
  // A new tab that opens an address is an open too.
  assert.deepEqual((await run([kept({ do: 'setStorage', key: 'k', value: 'v2' }), { action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: `${siteBase}/store` }) }, says('#k', 'v2')])).failed, []);
});

test('without the mark a storage step before any page fails as it always did, and says what to do; a test that opens no page stores nothing and passes', async () => {
  assert.deepEqual((await run([kept({ do: 'setStorage', key: 'k', value: 'v' }, false)])).failed, ['1: No page is open yet: open one first. To store it for the first page the test opens, move it, or change it and save it.']);
  assert.deepEqual((await run([kept({ do: 'clearStorage' }, false)])).failed, ['1: No page is open yet: open one first. To do it for the first page the test opens, move it, or change it and save it.']);
  // A cookie before any page: as before (a cookie before the first page is not built).
  assert.deepEqual((await run([kept({ do: 'setCookie', name: 'a', value: 'b' }, false)])).failed, ['1: No page is open yet: open one first']);
  seen.length = 0;
  const api = await run([kept({ do: 'setStorage', key: 'k', value: 'v' }), { action_type: 'api-call', value: JSON.stringify({ method: 'GET', url: `${siteBase}/api`, as: 'plain', headers: {}, body: null, checks: [{ field: 'status', op: 'equals', value: '200' }] }) }]);
  assert.deepEqual(api.failed, []); assert.deepEqual(api.results.map(x => x.status), ['passed', 'passed']);
  assert.deepEqual(seen, ['/api']);
});

test('another site the open leads to gets nothing, nor does a frame of another site; what it holds is never told', async () => {
  const SECRET = 'SECRETVALUE-123';
  const said = [], keep = {};
  for (const k of ['log', 'warn', 'error', 'info']) { keep[k] = console[k]; console[k] = (...a) => { said.push(a.map(String).join(' ')); keep[k](...a); }; }
  let runs;
  try {
    runs = [
      // Sent on to the other site: not there, and the open says so.
      await run([kept({ do: 'setStorage', key: 'k', value: SECRET }), go(`${siteBase}/away`), says('#k', 'none'), holds('localStorage', 'k', 'notExists')]),
      // And sent back by the other site's script: not put on the way back either.
      await run([kept({ do: 'setStorage', key: 'k', value: SECRET }), go(`${siteBase}/away-and-back`), step('assert-element-visible', '#drop'), says('#k', 'none')]),
      // The site's page has it, a frame from the other site has not.
      await run([kept({ do: 'setStorage', key: 'k', value: SECRET }), go(`${siteBase}/framed`), says('#n', String(SECRET.length)), says('#fk', 'none'), go(`${otherBase}/page`), says('#k', 'none')]),
    ];
  } finally { Object.assign(console, keep); }
  for (const r of runs) assert.deepEqual(r.failed, []);
  for (const r of runs.slice(0, 2)) { assert.equal(r.results[1].status, 'warned'); assert.match(r.results[1].errorMessage, /led to another site/); }
  assert.equal(runs[2].results[1].status, 'passed');
  // No page of a site came: said in other words, and the next page does not get it either.
  const none = await run([kept({ do: 'setStorage', key: 'k', value: 'v' }), go('about:blank'), go(`${siteBase}/store`), says('#k', 'none')]);
  assert.deepEqual(none.failed, []); assert.equal(none.results[1].status, 'warned'); assert.match(none.results[1].errorMessage, /No page of that site opened/);
  assert.ok(!JSON.stringify(runs.map(r => r.results)).includes(SECRET), 'in no result');
  assert.ok(!said.some(l => l.includes(SECRET)), 'in no log line');
});

test('in the session storage; a second value for a key replaces the first; emptied before the first page; with a page open the mark changes nothing', async () => {
  const r = await run([kept({ do: 'setStorage', key: 's', value: '1', session: true }), kept({ do: 'setStorage', key: 'k', value: 'a' }), kept({ do: 'setStorage', key: 'k', value: 'b' }), kept({ do: 'setStorage', key: 'x', value: '1' }), kept({ do: 'clearStorage', key: 'x' }),
    go(`${siteBase}/store`), says('#k', 'b'), says('#s', '1'), holds('localStorage', 'x', 'notExists')]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual((await run([kept({ do: 'setStorage', key: 'k', value: 'a' }), kept({ do: 'setStorage', key: 's', value: '1', session: true }), kept({ do: 'clearStorage' }), go(`${siteBase}/store`), says('#k', 'none'), says('#s', '1')])).failed, []);
  const open = await run([go(`${siteBase}/store`), kept({ do: 'setStorage', key: 'k', value: 'now' }), holds('localStorage', 'k', 'equals', 'now'), kept({ do: 'clearStorage', key: 'k' }), holds('localStorage', 'k', 'notExists')]);
  assert.deepEqual(open.failed, []); assert.deepEqual(open.results.map(x => x.status), ['passed', 'passed', 'passed', 'passed', 'passed']);
});

test('what a test brought in by another kept before its first page goes to no page another test opens', async () => {
  const SIGN_IN = { id: '11111111-2222-4333-8444-555555555555', title: 'Sign in', at: 1 }, OTHER = { id: '66666666-7777-4888-8999-000000000000', title: 'Other', at: 2 };
  const of = (a, from) => ({ ...a, from_test: from });
  // The test brought in stores a token and opens nothing (an API-only test); the test that brought it opens another site.
  const away = await run([of(kept({ do: 'setStorage', key: 'k', value: 'TOKEN-1' }), SIGN_IN), go(`${otherBase}/page`), says('#k', 'none'), holds('localStorage', 'k', 'notExists')]);
  assert.deepEqual(away.failed, []);
  assert.equal(away.results[1].status, 'warned'); assert.match(away.results[1].errorMessage, /What another test kept for the storage is for a page that test opens/);
  // Nor a third test it brought in.
  const third = await run([of(kept({ do: 'setStorage', key: 'k', value: 'TOKEN-1' }), SIGN_IN), of(go(`${siteBase}/store`), OTHER), says('#k', 'none')]);
  assert.deepEqual(third.failed, []); assert.equal(third.results[1].status, 'warned');
  // The same test's own open, as before, also when the test that brought it opens later; and the test that brought it keeps its own.
  const same = await run([of(kept({ do: 'setStorage', key: 'k', value: 'TOKEN-1' }), SIGN_IN), of(go(`${siteBase}/store`), SIGN_IN), says('#k', 'TOKEN-1')]);
  assert.deepEqual(same.failed, []); assert.equal(same.results[1].status, 'passed');
  const own = await run([kept({ do: 'setStorage', key: 'k', value: 'mine' }), { action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: `${siteBase}/store` }) }, says('#k', 'mine')]);
  assert.deepEqual(own.failed, []); assert.equal(own.results[1].status, 'passed');
  // Both kept values, one opener: its own goes in, the other test's does not, and that is said.
  const both = await run([of(kept({ do: 'setStorage', key: 'k', value: 'theirs' }), SIGN_IN), kept({ do: 'setStorage', key: 's', value: 'mine', session: true }), go(`${siteBase}/store`), says('#k', 'none'), says('#s', 'mine')]);
  assert.deepEqual(both.failed, []); assert.equal(both.results[2].status, 'warned'); assert.match(both.results[2].errorMessage, /another test kept/);
  assert.ok(!JSON.stringify([away, third, both].map(r => r.results)).includes('TOKEN-1'));
});

test('a storage that refuses what was kept leaves the page as it is: no error of the page', async () => {
  // 8 million characters: more than a site's local storage takes (5 million in Chromium).
  const many = Array.from({ length: 40 }, (_, i) => kept({ do: 'setStorage', key: `big${i}`, value: 'x'.repeat(199990) + String(i).padStart(10, '0') }));
  const r = await run([...many, go(`${siteBase}/store`), { action_type: 'assert-page-health', value: JSON.stringify({ rules: [{ kind: 'errors' }] }) }, holds('localStorage', 'big0', 'exists'), holds('localStorage', 'big39', 'notExists')]);
  assert.deepEqual(r.failed, []);
  assert.deepEqual(r.results.slice(-3).map(x => x.status), ['passed', 'passed', 'passed'], 'the first values went in, the last were refused, and the page has no error');
});

// Without a browser: what an open does when nothing was kept, a remote browser, a script that stays.
const fakePage = ({ dispose = async () => {} } = {}) => {
  const calls = { goto: [], scripts: 0, listeners: 0 }, on = {}, context = {};
  let url = 'about:blank';
  const frame = { url: () => url };
  return { calls, url: () => url, context: () => context, mainFrame: () => frame, waitForLoadState: async () => {}, setExtraHTTPHeaders: async () => {},
    addInitScript: async () => { calls.scripts++; return { dispose }; }, on: (e, f) => { calls.listeners++; on[e] = f; }, off: (e) => { delete on[e]; },
    goto: async (...a) => { calls.goto.push(a); url = a[0]; on.framenavigated?.(frame); } };
};
test('an open with nothing kept is the open it always was: no script, no listener, the same goto', async () => {
  const page = fakePage();
  assert.deepEqual(await handleNavigate(page, { action_type: 'navigate', url: 'https://shop.test/a' }), { selectorUsed: null });
  assert.deepEqual(page.calls, { goto: [['https://shop.test/a', { waitUntil: 'load', timeout: 30000 }]], scripts: 0, listeners: 0 });
});
test('on BrowserStack nothing is kept; a script that cannot be taken away again is said', async () => {
  const set = kept({ do: 'setStorage', key: 'k', value: 'v' });
  const remote = fakePage();
  await assert.rejects(handleBrowser(remote, set, { context: remote.context(), onGrid: true }), /BrowserStack/);
  assert.deepEqual(await handleNavigate(remote, { action_type: 'navigate', url: 'https://shop.test/' }), { selectorUsed: null });
  assert.equal(remote.calls.scripts, 0);
  const stays = fakePage({ dispose: async () => { throw new Error('not supported'); } });
  await handleBrowser(stays, set, { context: stays.context() });
  const r = await handleNavigate(stays, { action_type: 'navigate', url: 'https://shop.test/' });
  assert.equal(stays.calls.scripts, 1); assert.equal(r.warned, true); assert.match(r.warning, /could not be taken out of this tab/);
});

// ── The browser closed and opened again ──────────────────────────────────────
// A site with "Remember me": signed in for as long as the browser is open, or for a month when ticked.
const ACCOUNT = `<!doctype html><title>Account</title><p id="who">?</p><p id="tab"></p><p id="local"></p><label><input type="checkbox" id="remember">Remember me</label>
<button id="in" onclick="fetch('/in'+(remember.checked?'?remember':'')).then(()=>{sessionStorage.setItem('t','1');localStorage.setItem('l','1');location.href='/account'})">Sign in</button><a id="pop" href="/account?pop" target="_blank">Help</a>
<script>who.textContent=document.body.dataset.who;tab.textContent=sessionStorage.getItem('t')||'none';local.textContent=localStorage.getItem('l')||'none'</script>`;
const accountServer = () => http.createServer((q, r) => {
  if (q.url.startsWith('/in')) { r.setHeader('Set-Cookie', [q.url.includes('remember') ? 'sid=SECRETSID; HttpOnly; Path=/; Max-Age=2592000' : 'sid=SECRETSID; HttpOnly; Path=/', 'seen=1; Path=/']); r.end('ok'); return; }
  r.setHeader('Content-Type', 'text/html'); r.end(ACCOUNT.replace('<p id="who">', `<body data-who="${/sid=SECRETSID/.test(q.headers.cookie || '') ? 'signed in' : 'signed out'}"><p id="who">`));
});
test('the browser closed and opened again: signed in still with "Remember me", signed out without', async () => {
  const srv = accountServer(); await new Promise(r => srv.listen(0, r));
  const at = `http://localhost:${srv.address().port}`;
  const reopen = (v = {}) => ({ action_type: 'browser', value: JSON.stringify({ do: 'reopen', ...v }) });
  const address = (value) => ({ action_type: 'assert-url-contains', value });
  try {
    const signIn = (remember) => [go(`${at}/account`), says('#who', 'signed out'), ...(remember ? [step('check', '#remember', 'true')] : []), step('click', '#in'), says('#who', 'signed in'), says('#tab', '1')];
    const yes = await run([...signIn(true), reopen(), says('#who', 'signed in'), address('/account'), says('#tab', 'none'), says('#local', '1'), holds('cookie', 'seen', 'notExists'), holds('tabs', null, 'numEquals', '1')]);
    assert.deepEqual(yes.failed, []);
    assert.ok(!JSON.stringify(yes.results).includes('SECRETSID'));
    assert.deepEqual(yes.results.find(r => r.visualComparison?.do === 'reopen')?.visualComparison, { kind: 'browser', do: 'reopen', gone: 1, stayed: 1 });
    const no = await run([...signIn(false), reopen(), says('#who', 'signed out'), says('#tab', 'none'), says('#local', '1')]);
    assert.deepEqual(no.failed, []);
    // Another page afterwards; every tab closes; a tab opened later keeps the number it was recorded with.
    const tab = (n, extra = {}) => ({ action_type: 'switch-tab', value: JSON.stringify({ tab_ordinal: n, ...extra }) });
    const two = await run([...signIn(true), step('click', '#pop'), tab(1), address('pop'), tab(0), reopen({ url: `${at}/account?again` }), address('again'), holds('tabs', null, 'numEquals', '1'), step('click', '#pop'), tab(2), address('pop'), tab(0), address('again')]);
    assert.deepEqual(two.failed, []);
    assert.match((await run([reopen()])).failed[0], /No page is open yet/);
    assert.match((await run([go(`${at}/account`), reopen({ url: 'file:///etc/hosts' })])).failed[0], /opens web pages only/);
  } finally { srv.close(); }
});
test('opened again in a group of tests: what the test before kept for a tab does not come back', async () => {
  const { chromium } = await import('playwright');
  const { restoreSessionStorage } = await import('./groupSession.js');
  const srv = accountServer(); await new Promise(r => srv.listen(0, r));
  const at = `http://localhost:${srv.address().port}`, browser = await chromium.launch();
  try {
    const context = await browser.newContext();
    await restoreSessionStorage(context, [{ origin: at, items: [['t', 'before']] }]);
    const page = await context.newPage(); await page.goto(`${at}/account`);
    assert.equal(await page.textContent('#tab'), 'before');
    const { page: after } = await handleBrowser(page, { value: '{"do":"reopen"}' }, { context, tabs: [page] });
    assert.equal(await after.textContent('#tab'), 'none');
  } finally { await browser.close(); srv.close(); }
});

// What the page's own scripts keep: a name is looked up, nothing written in a test is run in the page.
const SCRIPTS = `<!doctype html><title>Shop</title><div id="basket">x</div><button id="buy" onclick="setTimeout(()=>dataLayer.push({event:'purchase',value:49.9}),300)">Buy</button><script>
window.digitalData={page:{name:'home',tags:['a','b'],none:null,blank:'',list:[]},user:{loggedIn:true}};window["my-app"]={version:'2.4.1'};
window.dataLayer=[{event:'page_view'},{event:'click',id:7}];(function(){dataLayer.push(arguments)})('event','add_to_cart');
window.ring={};ring.self=ring;Object.defineProperty(window,'cross',{get(){throw new Error('no')}});window.track=function(){};window.ran=0;localStorage.setItem('session','S3SSION-abc');document.cookie='sid=C00KIE-xyz';window.visit={back:'https://x.test/b#code=T0KEN-789',url:'https://x.test/a?page=2&access_token=T0KEN-456#code=T0KEN-789',raw:'{"n":1,"password":"T0KEN-321"}'};window.kept={sessionId:'T0KEN-111',code:'SKU-7',jar:'sid=T0KEN-222; theme=dark'};window.addr=['next=https://x.test/cb?access_token=T0KEN-1','redirect=/cb?code=T0KEN-2','https://x.test/?next=https://y.test/cb?page=1&token=T0KEN-3','https://x.test/?next=https%3A%2F%2Fy.test%2Fcb%3Faccess_token%3DT0KEN-4','https://x.test/?a=%2Fb%3Fn%3D%252Fc%253Ftoken%253DT0KEN-5','a=b=sid=T0KEN-6','Bearer T0KEN-7777','eyJhbGciOiJUMEtFTi04.eyJzdWIiOiJUMEtFTi04.T0KEN-8','token=T0KEN-9?tail-T0KEN','https%3A%2F%2Fx.test%2Fcb%3Faccess_token%3DT0KEN-10','%2Fcb%253Ftoken%253DT0KEN-11','sid= token=T0KEN-12','hello token: T0KEN-13','https://x.test/shoes?size=42&color=red','?a='.repeat(6000),'?a=%3'.repeat(4000)];window.longText=JSON.stringify({auth:{tokens:{a:'T0KEN-333'}},fill:'x'.repeat(30000)});window.long={auth:{tokens:{a:'T0KEN-654'}},fill:'x'.repeat(30000)};window.app={store:localStorage,user:{name:'Ada',authToken:'T0KEN-123'}};</script>`;
test('a JavaScript value of the page: there or not, what it holds, any entry of a list', async () => {
  const srv = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(SCRIPTS); }); await new Promise(r => srv.listen(0, r));
  const at = go(`http://localhost:${srv.address().port}/`), js = (name, op, value) => holds('js', name, op, value);
  try {
    const yes = await run([at, js('digitalData', 'exists'), js('window.digitalData.page.name', 'equals', 'home'), js('digitalData["page"].tags[1]', 'equals', 'b'), js('digitalData.page.tags.0', 'equals', 'a'), js(' digitalData.user.loggedIn ', 'equals', 'true'), js('window["my-app"].version', 'matches', '^2\\.'),
      js('dataLayer.length', 'gte', '3'), js('digitalData.page', 'contains', '"name":"home"'), js('digitalData.page.none', 'exists'), js('digitalData.page.none', 'empty'), js('digitalData.page.blank', 'empty'), js('digitalData.page.list', 'empty'), js('digitalData.page.tags', 'notEmpty'), js('track', 'exists'), js('ring', 'exists'),
      js('localStorage.session', 'equals', 'S3SSION-abc'), js('document.cookie', 'contains', 'sid='), js('nothing', 'notExists'), js('digitalData.cart.total', 'notExists'), js('basket', 'notExists'), js('cross', 'notExists'),
      js('dataLayer[*].event', 'equals', 'click'), js('dataLayer[*].event', 'notEquals', 'purchase'), js('dataLayer[*][1]', 'equals', 'add_to_cart'), js('dataLayer[*].nope', 'notExists'), js('dataLayer[*].nope', 'notEquals', 'x'), js('digitalData.page.list[*].x', 'notEquals', 'x'),
      step('click', '#buy'), js('dataLayer[*].event', 'equals', 'purchase'), js('dataLayer[*].value', 'numEquals', '49.90')]);
    assert.deepEqual(yes.failed, []);
    const private_ = /S3SSION|C00KIE|T0KEN/, told = (r) => JSON.stringify(r.results.map(x => ({ ...x, visualComparison: { ...x.visualComparison, expected: null } })));
    assert.doesNotMatch(told(yes), private_);
    const no = async (s, said) => { const r = await run([at, { ...s, code: { waitMs: 300 } }]); assert.equal(r.failed.length, 1, s.value); assert.match(r.failed[0], said); assert.doesNotMatch(told(r), private_); };
    await Promise.all([
      no(js('digitalData.page.name', 'equals', 'cart'), /“digitalData\.page\.name” in the page’s JavaScript should be “cart” \(the page has “home”\)/),
      no(js('digitalData.page.nme', 'exists'), /should be there \(“digitalData\.page” is there, it has no “nme”, did you mean “name”\?\)/),
      no(js('basket', 'exists'), /should be there \(the page has no “basket”: is the name written right\?\)/), no(js('nothing.at.all', 'notEquals', 'x'), /the page has no “nothing”/),
      no(js('digitlData.page.name', 'exists'), /the page has no “digitlData”, did you mean “digitalData”\?/), no(js('digitalData.page.Name', 'exists'), /it has no “Name”, did you mean “name”\?/),
      no(js('dataLayer[*].event', 'equals', 'purchase'), /One of “dataLayer\[\*\]\.event” .* \(the page has “page_view”, “click”\)/),
      no(js('dataLayer[*].event', 'notEquals', 'click'), /should not be “click”/), no(js('dataLayer[*].nope', 'exists'), /no entry of the list has it/), no(js('digitalData[*].x', 'exists'), /it is not a list/),
      no(js('digitalData', 'notExists'), /it is there/),
      no(js('app.user', 'contains', 'Bob'), /the page has “\{"name":"Ada","authToken":"«redacted»"\}”/),
      no(js('visit.url', 'equals', 'x'), /\(the page has “https:\/\/x\.test\/a\?page=2&access_token=«redacted»”\)/), no(js('visit.back', 'equals', 'x'), /“https:\/\/x\.test\/b#code=«redacted»”/),
      no(js('visit', 'equals', 'x'), /page=2&access_token=«redacted»/), no(js('visit.raw', 'equals', 'x'), /“\{"n":1,"password":"«redacted»"\}”/), no(js('long', 'equals', 'x'), /a value too long to show/),
      no(js('kept', 'equals', 'x'), /“\{"sessionId":"«redacted»","code":"SKU-7","jar":"sid=«redacted»; theme=dark"\}”/), no(js('kept.code', 'equals', 'x'), /“SKU-7”/), no(js('longText', 'equals', 'x'), /a value too long to show/),
      ...Array.from({ length: 13 }, (_, i) => no(js(`addr[${i}]`, 'equals', 'x'), /«redacted»/)), no(js('addr[13]', 'equals', 'x'), /“https:\/\/x\.test\/shoes\?size=42&color=red”/), ...[14, 15].map(i => no(js(`addr[${i}]`, 'equals', 'x'), /the page has “\?a=/)), no(js('addr', 'equals', 'x'), /the page has/),
      // A cookie, a stored value, a token: compared, never said, whichever way it is reached.
      ...['localStorage.session', 'window.self.localStorage.session', 'frames.localStorage', 'app.store.session', 'app', 'document.cookie', 'window.self.document.cookie', 'app.user.authToken', 'kept.sessionId', 'window.self.__netCapture'].map(n => no(js(n, 'equals', 'x'), /\(the page has a value that is not shown: it may be a sign-in\)$/)),
      ...['ran=1', 'track()', 'a b', '.x', '[0]', 'x..y', 'x[y]', '`x`', 'a;b', ''].map(n => no(js(n, 'exists'), /is not the name of a JavaScript value/)),
    ]);
  } finally { srv.close(); }
});
