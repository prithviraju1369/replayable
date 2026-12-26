// Sizes set against the window, "fits wholly inside the window", and values remembered from the page's own scripts or an
// element's size: run through the real engine in a real browser (desktop app 1.1.57).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { evaluateElementRule, ruleFailure, ruleWords } from './elementFacts.js';

const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'window-size-'));
process.env.SCREENSHOTS_DIR = shots;
let server, base, executeJob;
const PAGE = `<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>Your cart</title><body style="margin:0">
<div id=low style="position:absolute;top:10px;left:0;width:200px;height:300px">low</div><div id=high style="position:absolute;top:10px;left:250px;width:20px;height:1000px">high</div>
<div id=twin style="position:absolute;top:10px;left:300px;width:20px;height:300px">twin</div>
<form><input type=hidden><input id=pw type=password value=hunter2Secret></form><script>window.longText='x'.repeat(30000);window.digitalData={page:{name:'cart'},user:{token:'abc123'}};window.shop={empty:'',run(){}};localStorage.setItem('k','v');document.cookie='sid=1';setTimeout(()=>{window.late='here'},600)</script>`;
before(async () => {
  ({ executeJob } = await import('./testExecutor.js'));
  server = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); if (q.url.startsWith('/html?')) return r.end(`<!doctype html><title>x</title>${decodeURIComponent(q.url.slice(6))}`); r.end(q.url === '/frames' ? `<!doctype html><body style="margin:0"><div style="height:500px"></div><iframe id=own src="/" style="border:0;width:900px;height:1200px"></iframe><iframe id=other src="http://127.0.0.1:${server.address().port}/" style="border:0;width:900px;height:1200px"></iframe>` : q.url === '/wide' ? PAGE.replace('width:200px', 'width:900px') : PAGE); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(shots, { recursive: true, force: true }); });

const WIDE = { id: 'recorded', width: 1000, height: 600, viewport: { width: 1000, height: 600 } };
const has = (sel, rule) => ({ action_type: 'assert-element-has', locator_type: 'css', locator_value_1: sel, value: JSON.stringify({ target: 'the box', timeoutMs: 400, rules: [rule] }) });
const keep = (spec, sel) => ({ action_type: 'remember', ...(sel ? { locator_type: 'css', locator_value_1: sel } : {}), value: JSON.stringify({ timeoutMs: 400, ...spec }) });
async function run(steps, { device = WIDE, at = '/' } = {}) {
  const out = [];
  await executeJob({ runId: `w${Math.random()}`, device, variables: {}, actions: [{ action_type: 'navigate', url: base + at }, ...steps].map((s, i) => ({ id: String(i), sequence: i, ...s })) },
    { reporter: { stepResult: async (_r, x) => { out.push(x); }, runStatus: async () => {}, networkLog: async () => {} }, slot: false });
  return out.slice(1).map(x => ({ status: x.status, said: String(x.errorMessage || ''), kept: x.visualComparison?.value }));
}
const height = { kind: 'size', name: 'height', op: 'lt', against: 'window' };

test('a height is set against the window the run has, whole or a share of it', async () => {
  const [low, high, half, inside, over] = await run([has('#low', height), has('#high', height), has('#low', { ...height, op: 'lte', percent: 40 }), has('#low', { kind: 'state', name: 'wholeInView' }), has('#high', { kind: 'state', name: 'wholeInView' })]);
  assert.equal(low.status, 'passed', low.said);
  assert.match(high.said, /height should be less than the window’s height \(it is 1000 pixels, the window’s height is 600\)/);
  assert.match(half.said, /height should be at most 40% of the window’s height \(it is 300 pixels, 40% of the window’s height is 240\)/);
  assert.equal(inside.status, 'passed', inside.said);
  assert.match(over.said, /it should fit wholly inside the window \(it goes 410 pixels below the window\)/);
});
test('on a phone whose page is too wide, the window is what a person sees', async () => {
  const phone = { id: 'phone', width: 390, height: 664, viewport: { width: 390, height: 664 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
  const [wide] = await run([has('#low', { ...height, name: 'width', op: 'lte' })], { device: phone, at: '/wide' });
  assert.equal(wide.status, 'failed');
  assert.match(wide.said, /the window’s width is 390/);
});
test('a value of the window, the document or an element is kept and compared with later', async () => {
  const out = await run([keep({ name: 'W', from: 'js', js: 'window.innerHeight' }), keep({ name: 'T', from: 'js', js: 'document.title', pattern: 'Your (\\w+)' }), keep({ name: 'H', from: 'size', size: 'height', target: 'low' }, '#low'),
    keep({ name: 'LATE', from: 'js', js: 'late', timeoutMs: 3000 }), has('#twin', { kind: 'size', name: 'height', op: 'equals', value: '{{H}}' }), has('#high', { kind: 'size', name: 'height', op: 'lt', value: '{{W}}' }),
    { action_type: 'assert-browser', value: JSON.stringify({ what: 'js', name: 'digitalData.page.name', op: 'equals', value: '{{T}}' }) },
    { action_type: 'assert-compare', value: JSON.stringify({ left: { kind: 'value', label: 'h', value: '{{H}}' }, op: 'lt', right: [{ kind: 'value', label: 'w', value: '{{W}}', sign: '+' }], as: 'number' }) }]);
  assert.deepEqual(out.slice(0, 4).map(x => x.kept), ['600', 'cart', '300', 'here'], JSON.stringify(out));
  assert.deepEqual(out.slice(4).map(x => x.status), ['passed', 'failed', 'passed', 'passed'], JSON.stringify(out));
});
test('a kept text is compared as a text, and the failure says each value once', async () => {
  const title = (op, value, as = 'text') => ({ action_type: 'assert-compare', value: JSON.stringify({ timeoutMs: 300, left: { kind: 'value', label: 'page title', value: '{{T}}' }, op, right: [{ kind: 'value', label: value, value, sign: '+' }], as }) });
  const [, same, part, other] = await run([keep({ name: 'T', from: 'js', js: 'document.title' }), title('equals', 'Your cart'), title('contains', 'cart'), title('equals', 'Your order')]);
  assert.deepEqual([same.status, part.status], ['passed', 'passed'], same.said + part.said);
  assert.equal(other.status, 'failed'); assert.match(other.said, /Your cart/); assert.equal(other.said.split('Your order').length, 2, other.said);
});
test('a sign-in is never kept, and what is not there is said', async () => {
  const js = (name) => keep({ name: 'V', from: 'js', js: name });
  const out = await run(['digitalData.user.token', 'document.cookie', 'localStorage.k', 'digitalData', 'window.nothing', 'shop.empty', 'shop.run', 'alert(1)', 'dataLayer[*].event'].map(js));
  assert.deepEqual(out.map(x => x.status), out.map(() => 'failed'));
  for (const x of out.slice(0, 4)) { assert.match(x.said, /may be a sign-in, so it is not kept/); assert.doesNotMatch(x.said, /abc123|sid=1/); }
  assert.match(out[4].said, /the page has no “nothing”/); assert.match(out[5].said, /it is empty/); assert.match(out[6].said, /it is a function/);
  for (const x of out.slice(7)) assert.match(x.said, /not the name of one value/);
});
test('a password is not kept, whatever way leads to it, and a text too long is not cut', async () => {
  const ways = ['document.forms[0][1].value', 'document.forms[0].elements.pw.value', 'pw.defaultValue', 'document.forms[0][1].attributes.value.value', 'document.body.innerHTML', 'document.documentElement.outerHTML', 'document.activeElement.value'];
  const focus = { action_type: 'click', locator_type: 'css', locator_value_1: '#pw' };
  const [, ...out] = await run([focus, ...ways.map(js => keep({ name: 'V', from: 'js', js })), keep({ name: 'V', from: 'js', js: 'longText' }),
    { action_type: 'assert-browser', value: JSON.stringify({ what: 'js', name: 'document.forms[0][1].value', op: 'equals', value: 'other', timeoutMs: 400 }) }]);
  assert.deepEqual(out.map(x => x.status), out.map(() => 'failed'), JSON.stringify(out));
  for (const x of out) assert.doesNotMatch(JSON.stringify(x), /hunter2Secret/);
  assert.match(out[ways.length].said, /too long to keep/);
});
test('in a frame the window is still the browser’s; a frame of another site says that it cannot be measured', async () => {
  const inFrame = (id, step) => ({ ...step, frame_chain: [{ selectors: [`#${id}`] }] });
  const inside = { kind: 'state', name: 'wholeInView' };
  const own = [inFrame('own', has('#low', inside)), inFrame('own', has('#high', height)), inFrame('own', has('#low', height))];
  const [low, high, fits] = await run(own, { at: '/frames' });
  assert.match(low.said, /it goes 210 pixels below the window/, JSON.stringify(low));
  assert.match(high.said, /the window’s height is 600/);
  assert.equal(fits.status, 'passed', fits.said);
  const [other] = await run([inFrame('other', has('#low', inside))], { at: '/frames' });
  assert.match(other.said, /a frame of another site/);
});
test('the words, and a window that could not be measured', () => {
  assert.equal(ruleWords({ ...height, percent: 50 }), 'height is less than 50% of the window’s height');
  const facts = { size: { width: 10, height: 600, x: 0, y: 0 }, windowSize: { width: 100, height: 600 }, outside: { below: 0, above: 0, right: 0, left: 0 }, visible: true };
  assert.equal(evaluateElementRule(height, facts).passed, false);
  assert.equal(evaluateElementRule({ ...height, op: 'equals' }, facts).passed, true);
  assert.equal(evaluateElementRule({ ...height, op: 'notEquals' }, facts).passed, false);
  assert.match(ruleFailure({ ...height, op: 'notEquals' }, 'x'), /height should not be the window’s height/);
  assert.equal(evaluateElementRule(height, { size: facts.size }).passed, false);
  assert.equal(evaluateElementRule({ kind: 'state', name: 'wholeInView' }, { ...facts, visible: false }).actual, 'it is hidden');
});

test('a box scrolls when there is more in it than fits and a person can get there; a failure says what is so instead', async () => {
  const box = (id, style, inner) => `<div id=${id} style="width:200px;height:100px;${style}">${inner}</div>`, tall = '<div class=in style="height:400px">much</div>', low = '<p style="margin:0">little</p>';
  const page = box('yes', 'overflow-y:auto', tall) + box('fits', 'overflow-y:auto', low) + box('cut', 'overflow:hidden', tall) + `<div id=wrap>${box('part', 'overflow:auto', tall)}</div>` + box('gone', 'overflow:auto;visibility:hidden', tall)
    + '<div id=late style="width:200px;height:100px;overflow:auto"></div>';
  const show = { action_type: 'navigate', url: `${base}/html?${encodeURIComponent(page + `<script>setTimeout(()=>{late.innerHTML='${tall}'},300)</script>`)}` };
  const rule = (sel, name) => has(sel, { kind: 'state', name });
  const out = (await run([show, rule('#yes', 'scrolls'), rule('#late', 'scrolls'), rule('#fits', 'notScrolls'), rule('body', 'scrolls'), rule('#fits', 'scrolls'), rule('#cut', 'scrolls'), rule('#wrap', 'scrolls'), rule('#yes .in', 'scrolls'), rule('#gone', 'scrolls'), rule('#yes', 'notScrolls')])).slice(1);
  assert.deepEqual(out.slice(0, 3).map(x => x.status), ['passed', 'passed', 'passed'], JSON.stringify(out));
  assert.equal(out[3].status, 'passed', `the page itself: ${out[3].said}`);
  assert.match(out[4].said, /it should scroll up and down \(it does not: everything in it fits\)/);
  assert.match(out[5].said, /300 pixels of what is in it do not fit, but it has no way to scroll/);
  assert.match(out[6].said, /The box inside it scrolls: check that one/);
  assert.match(out[7].said, /The box around it scrolls: check that one/);
  assert.match(out[8].said, /it is hidden/);
  assert.match(out[9].said, /should not scroll up and down \(300 more pixels can be scrolled to\)/);
});

test('what scrolls when it is the page, its body, a frame, or inside a shadow root', async () => {
  const tall = '<div style="height:3000px">much</div>', rule = (sel, name) => has(sel, { kind: 'state', name });
  const at = (html) => ({ action_type: 'navigate', url: `${base}/html?${encodeURIComponent(html)}` });
  const out = await run([
    at(`<style>html{overflow:hidden;height:100%}body{height:100%;margin:0;overflow:auto}</style>${tall}`), rule('body', 'scrolls'),
    at(`<style>html{overflow-y:scroll}body{overflow:hidden}</style>${tall}`), rule('html', 'scrolls'),
    at(`<style>body{overflow:hidden}</style>${tall}`), rule('html', 'notScrolls'),
    at(`<iframe id=f srcdoc='${tall}' style="width:300px;height:200px"></iframe><div id=host style="width:200px;height:100px"></div><script>host.attachShadow({mode:'open'}).innerHTML='<div style="height:100px;overflow:auto">${tall}</div>'</script>`), rule('#f', 'scrolls'), rule('#host', 'scrolls'),
  ]);
  const said = out.filter((_, i) => [1, 3, 5, 7, 8].includes(i));
  assert.deepEqual(said.slice(0, 4).map(x => x.status), ['passed', 'passed', 'passed', 'passed'], JSON.stringify(out));
  assert.match(said[4].said, /The box inside it scrolls: check that one/);
});
