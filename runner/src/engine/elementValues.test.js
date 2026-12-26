// "Remember a value from this element" and a rule set against another element, through the real engine in a real browser.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { ofMany, otherAction, patternClock, LIKE_READ, PATTERNS_MS } from './elementValues.js';
import { withPatternBudget } from './safePattern.js';

const shots = fs.mkdtempSync(path.join(os.tmpdir(), 'element-values-'));
process.env.SCREENSHOTS_DIR = shots;
const card = (n, price) => `<div class="card c${n.length}"><h3>${n}</h3><div><span>From</span><span class=price>${price}</span><span>per night</span></div></div>`;
const PAGE = `<!doctype html><body style="margin:0;font:16px/20px Arial"><button id=more onclick="document.querySelector('.grid').insertAdjacentHTML('beforeend', extra)">More</button><button id=ask onclick="setTimeout(()=>{ans.hidden=false},1500)">Ask</button>
<p id=ans hidden>Here you are</p><p id=soldout hidden>Sold out</p><input type=checkbox id=tick checked><input id=name><p id=long style="width:300px;overflow-wrap:anywhere">${"s3cret____".repeat(20)}</p><input type=password id=pw value=hunter2Secret><input type=password class=pw2 value=hunter2Secret>
<div class=grid>${card('Oak Inn', '$199')}${card('Bay Hotel', '$1,049.50')}${card('Elm Lodge', '$89')}<div class="card hid" style="display:none"><h3>Hidden</h3><div><span>From</span><span class=price>$1</span></div></div></div>
<table><tr><td>a</td><td>1</td><td>x</td><td>y</td></tr><tr><td>b</td><td>2</td><td>x</td><td>y</td></tr></table>
<div id=one style="position:absolute;top:900px;left:0;width:100px;height:300px">same words</div><div id=two style="position:absolute;top:1216px;left:150px;width:100px;height:400px">same words</div>
<div id=box style="position:absolute;top:900px;left:400px;width:100px;height:100px;overflow:auto"><div style="height:700px">tall</div></div>
<iframe id=fr srcdoc="<p id=in>in</p>"></iframe><script>eval(decodeURIComponent(location.search.slice(1)));const extra=${JSON.stringify(card('Fig House', '$75'))}</script>`;
let server, base, executeJob;
before(async () => {
  ({ executeJob } = await import('./testExecutor.js'));
  server = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(PAGE); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://localhost:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(shots, { recursive: true, force: true }); });
const on = (sel) => ({ locator_type: 'css', locator_value_1: sel });
const keep = (sel, spec) => ({ action_type: 'remember', ...on(sel), value: JSON.stringify({ name: 'V', target: `“${sel}”`, ...spec }) });
const other = (sel, more = {}) => ({ target: `“${sel}”`, locatorType: 'css', locatorValues: [sel], ...more });
const has = (sel, rule) => ({ action_type: 'assert-element-has', ...on(sel), value: JSON.stringify({ target: `“${sel}”`, timeoutMs: 400, rules: [rule] }) });
const click = (sel) => ({ action_type: 'click', ...on(sel) });
async function run(...steps) {
  const out = [];
  await executeJob({ runId: `v${Math.random()}`, device: { id: 'recorded', width: 1000, height: 600, viewport: { width: 1000, height: 600 } }, variables: {}, actions: [{ action_type: 'navigate', url: base }, ...steps].map((s, i) => ({ id: String(i), sequence: i, ...s })) },
    { reporter: { stepResult: async (_r, x) => { out.push(x); }, runStatus: async () => {}, networkLog: async () => {} }, slot: false });
  return out.slice(1).map(x => ({ status: x.status, said: String(x.errorMessage || ''), kept: x.visualComparison?.value, all: JSON.stringify(x) }));
}
const like = (of, more = {}) => ({ from: 'like', of, ...more });

test('the ones like an element: how many, their texts, the lowest, the highest, the total', async () => {
  const price = '.card:nth-child(1) .price', out = await run(keep('.card:nth-child(2) h3', like('count')), keep('.card:nth-child(2) h3', like('texts')), keep('.card:nth-child(2) h3', like('texts', { order: 'any' })), keep(price, like('lowest')), keep(price, like('highest')), keep(price, like('total')),
    keep('.card h3', like('count', { which: 'locator' })), keep('tr:nth-child(1) td:nth-child(2)', like('total')));
  assert.deepEqual(out.map(x => x.kept), ['3', 'Oak Inn | Bay Hotel | Elm Lodge', 'Bay Hotel | Elm Lodge | Oak Inn', '89', '1049.5', '1337.5', '3', '3'], JSON.stringify(out.map(x => x.said)));
  const [, , more, none, few] = await run(keep('.card h3', like('count', { which: 'locator' })), click('#more'), has('.card h3', { kind: 'count', selector: '.card h3', op: 'gt', value: '{{V}}' }), keep('.nothing', like('count', { which: 'locator', timeoutMs: 1200 })), keep('.card:nth-child(1) h3', like('lowest', { timeoutMs: 1200 })));
  assert.equal(more.status, 'passed', more.said); assert.equal(none.kept, '0', none.said); assert.match(few.said, /none of them has a number \(the first: Oak Inn\)/);
});
test('shown, ticked, clickable and in view are kept as yes or no', async () => {
  const st = (state, more) => ({ from: 'state', state, ...more });
  const out = await run(keep('#soldout', st('shown', { timeoutMs: 300 })), keep('#more', st('shown')), keep('#nowhere', st('shown', { timeoutMs: 300 })), keep('#tick', st('ticked')), keep('#more', st('enabled')), keep('#two', st('inView')), keep('#one', st('ticked')));
  assert.deepEqual(out.slice(0, 6).map(x => x.kept), ['no', 'yes', 'no', 'yes', 'yes', 'no'], JSON.stringify(out.map(x => x.said)));
  assert.match(out[6].said, /not something that can be ticked/);
});
test('the gap between two elements, and the time until something is shown', async () => {
  const out = await run(keep('#one', { from: 'gap', other: other('#two') }), keep('#two', { from: 'gap', side: 'across', other: other('#one') }), click('#ask'), keep('#ans', { from: 'time' }), keep('#ans', { from: 'time' }), click('#more'), keep('#nowhere', { from: 'time', timeoutMs: 500 }));
  assert.deepEqual([out[0].kept, out[1].kept], ['16', '50'], out[0].said + out[1].said);
  assert.ok(Number(out[3].kept) >= 1.4 && Number(out[3].kept) <= 2, `1.5 seconds on the page, the run says ${out[3].kept} ${out[3].said}`);
  assert.match(out[4].said, /already shown when this step began.*right after step 3/); assert.match(out[6].said, /not shown within 0.5 seconds/);
  await assert.rejects(async () => otherAction({ frame_chain: [{ selectors: ['#fr'] }] }, other('#one')), /different frames/);
});
test('the time of a page that opens, and of something that was there all along', async () => {
  const out = await run({ action_type: 'navigate', url: base + '/again', value: 'load' }, keep('#more', { from: 'time' }), click('#tick'), keep('#more', { from: 'time' }));
  assert.ok(Number(out[1].kept) < 2, out[1].kept + out[1].said);
  assert.match(out[3].said, /shown already before step 3, and stayed/);
});
test('a rule set against another element: its size and its text, with both said when it does not hold', async () => {
  const than = (sel, op, name = 'height') => ({ kind: 'size', name, op, against: 'element', other: other(sel) });
  const words = (sel, op) => ({ kind: 'text', op, against: 'element', other: other(sel) });
  const [less, more, same, not, says, gone] = await run(has('#one', than('#two', 'lt')), has('#one', than('#two', 'gt')), has('#one', than('#two', 'equals', 'width')), has('#one', words('#two', 'equals')), has('#one', words('#more', 'equals')), has('#one', than('#nowhere', 'lt')));
  assert.deepEqual([less.status, same.status, not.status], ['passed', 'passed', 'passed'], less.said + same.said + not.said);
  assert.match(more.said, /height should be more than the height of “#two” \(it is 300 pixels, “#two” is 400\)/); assert.match(says.said, /text should be the text of “#more” \(it reads “same words”, “#more” reads “More”\)/);
  assert.match(gone.said, /The other element, “#nowhere”, was not found/);
});
test('the height of all its content; a password is never read', async () => {
  const out = await run(keep('#box', { from: 'property', property: 'scrollHeight' }), keep('#pw', like('texts', { which: 'locator', timeoutMs: 1200 })), keep('.pw2', like('texts', { timeoutMs: 1200 })), has('#ans', { kind: 'text', op: 'equals', against: 'element', other: other('#pw') }));
  assert.equal(out[0].kept, '700', out[0].said); assert.deepEqual(out.slice(1).map(x => x.status), ['failed', 'failed', 'failed']);
  for (const x of out) assert.doesNotMatch(x.all, /hunter2Secret/);
});
test('too much is not cut, and a pattern takes the number of each', () => {
  assert.match(ofMany(like('texts'), Array(501).fill('x')).reason, /too much/);
  assert.equal(ofMany(like('lowest', { pattern: '\\$(\\d+)' }), ['2 nights $90', '3 nights $80']).value, '80');
});
test('a pattern has one time limit for the whole list, over every reading; too long a list is refused, but counted', () => withPatternBudget(() => {
  // Slow, but each use may be under its own limit: together they would hold up a shared runner for a long time.
  const spec = like('texts', { pattern: '^(a|a)*$' }), texts = Array.from({ length: 400 }, (_, i) => 'a'.repeat(19) + 'b' + i), clock = patternClock();
  let at = performance.now();
  assert.match(ofMany(spec, texts, clock).reason, /took too long/);
  assert.ok(performance.now() - at < PATTERNS_MS + 1500, String(performance.now() - at));
  at = performance.now();
  for (let i = 0; i < 20; i++) assert.match(ofMany(spec, texts, clock).reason, /took too long/);
  assert.ok(performance.now() - at < 500, 'read again: no more time is given');
  const many = Array(LIKE_READ + 1).fill('$5');
  assert.match(ofMany(like('lowest'), many).reason, /too many to read/);
  assert.equal(ofMany(like('count'), many).value, String(LIKE_READ + 1));
  assert.equal(ofMany(like('lowest', { pattern: '\\$(\\d+)' }), Array.from({ length: LIKE_READ }, (_, i) => `$${i + 7}`)).value, '7', 'an honest pattern has time enough');
}));
test('an element drawn anew while it is read is read anew: how many, and the other element of a rule', async () => {
  const draw = (ms, js) => ({ action_type: 'navigate', url: `${base}/?${encodeURIComponent(`setTimeout(()=>{${js}},${ms})`)}` });
  const out = await run(draw(900, "const g=document.querySelector('.grid');g.outerHTML='<div class=grid>'+extra+extra+extra+extra+'</div>'"), keep('.grid .card:first-child h3', like('count')),
    draw(700, "one.outerHTML='<div id=one style=\"height:700px\">new words</div>'"), { ...has('#two', { kind: 'size', name: 'height', op: 'gt', against: 'element', other: other('#one') }), warn_only: true }, { ...has('#two', { kind: 'text', op: 'notEquals', against: 'element', other: other('#one') }) });
  assert.equal(out[1].kept, '4', out[1].said); assert.equal(out[4].status, 'passed', out[4].said);
});
test('another element that is hidden, or a field, or named by a value of the run', async () => {
  const size = (sel) => ({ kind: 'size', name: 'height', op: 'gt', against: 'element', other: other(sel) });
  const [hidden, , field, kept, gap] = await run(has('#one', size('#soldout')), { action_type: 'fill', ...on('#name'), value: 'Oak Inn' }, has('.card h3', { kind: 'text', op: 'equals', against: 'element', other: other('#name') }),
    keep('#more', { from: 'text', name: 'WHICH', pattern: 'M(o)re' }), keep('#one', { from: 'gap', other: other('#tw{{WHICH}}') }));
  assert.match(hidden.said, /“#soldout” is not shown/); assert.equal(field.status, 'passed', field.said); assert.equal(kept.kept, 'o'); assert.equal(gap.kept, '16', gap.said);
});
test('a long text is never cut into a result: a secret in it would stay readable', async () => {
  const [long] = await run(keep('#long', like('texts', { which: 'locator' })));
  assert.equal(long.kept.length, 200); assert.doesNotMatch(long.all.replace(long.kept, ''), /s3cret/);
});
test('a number is read again until the comparison after it holds, and kept as it is when it never does', async () => {
  const add = (ms, n) => ({ action_type: 'navigate', url: `${base}/?${encodeURIComponent(`setTimeout(()=>document.querySelector('.grid').insertAdjacentHTML('beforeend',extra.repeat(${n})),${ms})`)}` });
  const is = (value, op = 'equals') => ({ action_type: 'assert-compare', value: JSON.stringify({ timeoutMs: 200, left: { kind: 'value', label: 'V', value: '{{V}}' }, op, right: [{ kind: 'value', label: value, value, sign: '+' }], as: 'number' }) });
  const all = '.card h3', count = keep(all, like('count', { which: 'locator' }));
  const [, first] = await run(add(60000, 1), count), have = Number(first.kept);
  const late = await run(add(2500, 2), count, is(String(have + 2)));
  assert.equal(late[1].kept, String(have + 2), late[1].said); assert.equal(late[2].status, 'passed', late[2].said);
  const never = await run(add(60000, 1), { ...count, value: JSON.stringify({ ...JSON.parse(count.value), timeoutMs: 1500 }) }, is('99'));
  assert.equal(never[1].kept, String(have)); assert.equal(never[2].status, 'failed');
});
