// Loops and conditions in a real browser, through the whole run loop, on the flat list the
// platform's unrolling makes (backend lib/stepBlocks.js, used here as it is used there).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-blocks-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { unrollBlocks } = await import('../../../backend/src/lib/stepBlocks.js');
const { parseConditionSpec, unmetConditions, conditionHolds, conditionWords, lastRoundWarning, judgeValueCondition } = await import('./conditions.js');
const valueTools = await import('./valueCompare.js');

// A shop page: a cookie banner that is there or not (?banner=1), a list that grows by two
// with each press of "Load more" until it has `total` items, and a counter of presses.
const PAGE = (q) => `<!doctype html><title>Shop</title>
${q.get('banner') === '1' ? '<div id="banner">We use cookies <button id="accept">Accept</button></div>' : ''}
<h1>Shop</h1><ul id="list"><li>Item 1</li><li>Item 2</li></ul>
${q.get('ask') ? `<button id="ask" onclick="document.getElementById('log').textContent=confirm('Sure?')?'said yes':'said no'">Ask</button>` : ''}<button id="more">Load more</button><p id="count">2 items</p><input id="qty" value=""><p id="log"></p><button id="add">Add</button>
<script>
  const total = ${Number(q.get('total')) || 6};
  const list = document.getElementById('list');
  document.getElementById('more').addEventListener('click', () => {
    for (let i = 0; i < 2 && list.children.length < total; i++) { const li = document.createElement('li'); li.textContent = 'Item ' + (list.children.length + 1); list.appendChild(li); }
    document.getElementById('count').textContent = list.children.length + ' items';
    if (list.children.length >= total) document.getElementById('more').remove();
  });
  const accept = document.getElementById('accept'); if (accept) accept.addEventListener('click', () => document.getElementById('banner').remove());
  document.getElementById('add').addEventListener('click', () => { document.getElementById('log').textContent += '[' + document.getElementById('qty').value + ']'; });
</script>`;
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    // A cart API: adding answers 201, or 409 when the item is already there (?status=409); the total is in the answer.
    if (u.pathname === '/api/cart') { res.writeHead(Number(u.searchParams.get('status')) || 201, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ total: Number(u.searchParams.get('total')) || 4242, plan: 'zebra-gold' })); }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE(u.searchParams));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const step = (action_type, extra = {}) => ({ action_type, value: null, ...extra });
const start = (spec, extra = {}) => step('block-start', { value: JSON.stringify(spec), ...extra });
const end = () => step('block-end');
const click = (sel) => step('click', { locator_value_1: sel });
const says = (text) => step('assert-text-visible', { value: text });
async function run(path, steps) {
  const written = [step('navigate', { url: `${base}${path}` }), ...steps].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  const actions = unrollBlocks(written).actions;
  const results = [];
  const out = await executeJob({ runId: `blocks-${Math.random().toString(36).slice(2)}`, actions, variables: {} }, {
    reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, actions, results, shape: results.map(r => `${r.sequence}:${r.status}`), failures: results.filter(r => r.status === 'failed').map(r => `${r.sequence}: ${r.errorMessage}`) };
}

test('the rules by themselves', () => {
  assert.deepEqual(parseConditionSpec('{"key":"c1","when":"text","text":"Load more","kind":"while","round":2,"of":5}'), { key: 'c1', when: 'text', text: 'Load more', kind: 'while', round: 2, of: 5 });
  assert.throws(() => parseConditionSpec('{"key":"c1","when":"maybe"}'), /does not say what to look for/);
  assert.throws(() => parseConditionSpec('{"key":"c1","when":"text","text":" "}'), /looks for a text, and none is given/);
  assert.deepEqual(unmetConditions({ when_keys: ['c1', 'c2'] }, { c1: true, c2: false }), ['c2']);
  assert.deepEqual(unmetConditions({ when_keys: ['c1'] }, {}), ['c1'], 'a condition that never ran did not hold');
  assert.deepEqual(unmetConditions({}, {}), []);
  assert.deepEqual([conditionHolds({ when: 'shown' }, true), conditionHolds({ when: 'notShown' }, true), conditionHolds({ when: 'notText' }, false)], [true, false, true]);
  assert.equal(conditionWords({ when: 'shown', kind: 'if' }, false), 'It is not shown, so the steps of the block are skipped');
  assert.equal(conditionWords({ when: 'text', text: 'Load more', kind: 'while', round: 3 }, false), 'The text “Load more” is not on the page, so the repeating ends here');
  assert.equal(conditionWords({ when: 'notText', text: 'Sold out', kind: 'if' }, true), 'The text “Sold out” is not on the page, so the steps of the block run');
  assert.match(lastRoundWarning({ kind: 'while', round: 5, of: 5 }, true), /still held on round 5, the last one this block allows/);
  assert.equal(lastRoundWarning({ kind: 'while', round: 4, of: 5 }, true), '');
});

test('only if shown: the steps run when the banner is there, and are skipped, not failed, when it is not', async () => {
  const steps = [start({ kind: 'if', when: 'shown' }, { locator_value_1: '#banner' }), click('#accept'), end(), says('Shop')];
  const there = await run('/?banner=1', steps);
  assert.deepEqual(there.shape, ['1:passed', '2:passed', '3:passed', '4:passed']);
  assert.equal(there.results[1].visualComparison.words, 'It is shown, so the steps of the block run');
  const gone = await run('/', steps);
  assert.deepEqual(gone.shape, ['1:passed', '2:passed', '3:skipped', '4:passed']);
  assert.equal(gone.out.failed, false, 'a block that did not run is not a failure');
  assert.equal(gone.results[2].errorMessage, 'Not run this time: the condition of its block did not hold');
  assert.equal(gone.results[1].visualComparison.words, 'It is not shown, so the steps of the block are skipped');
});

test('repeat while: "Load more" is pressed until it is gone, then the repeating ends', async () => {
  const { shape, results, out } = await run('/?total=6', [start({ kind: 'while', when: 'shown', max: 5 }, { locator_value_1: '#more' }), click('#more'), end(), says('6 items')]);
  // Two presses fill the list (2 → 4 → 6) and take the button away: round 3's condition does not hold, rounds 4 and 5 are not looked at.
  assert.deepEqual(shape, ['1:passed', '2:passed', '3:passed', '4:passed', '5:passed', '6:passed', '7:skipped', '8:skipped', '9:skipped', '10:skipped', '11:skipped', '12:passed']);
  assert.equal(out.failed, false);
  assert.equal(results[5].visualComparison.words, 'It is not shown, so the repeating ends here');
  assert.deepEqual(results[1].visualComparison.round, 1);
});

test('repeat while that never ends is stopped at its last round, and says so', async () => {
  const { shape, results, out } = await run('/?total=100', [start({ kind: 'while', when: 'text', text: 'Load more', max: 2 }), click('#more'), end(), says('6 items')]);
  assert.deepEqual(shape, ['1:passed', '2:passed', '3:passed', '4:warned', '5:passed', '6:passed']);
  assert.match(results[3].errorMessage, /still held on round 2, the last one this block allows: the repeating was stopped there/);
  assert.equal(out.failed, false);
});

test('repeat N times, with the round\'s number in a value', async () => {
  const { shape, failures } = await run('/', [start({ kind: 'repeat', times: 3 }), step('fill', { locator_value_1: '#qty', value: '{{REPEAT_NUMBER}}' }), click('#add'), end(), says('[1][2][3]')]);
  assert.deepEqual(failures, []);
  assert.equal(shape.length, 8);
});

test('a guard in a block: one that failed ends the rounds and what comes after them, one that was not reached guards nothing', async () => {
  const guard = { code: { guard: true } };
  // Round 2 presses a button that is gone by then: no round 3, and nothing after the block.
  const r = await run('/?total=4', [start({ kind: 'repeat', times: 3 }), says('Item 1'), { ...says('Load more'), ...guard }, click('#more'), end(), says('4 items'), start({ kind: 'if', when: 'shown' }, { locator_value_1: '#list' }), says('Item 2'), end()]);
  assert.deepEqual(r.shape, ['1:passed', '2:passed', '3:passed', '4:passed', '5:passed', '6:failed', ...[7, 8, 9, 10, 11, 12, 13].map(n => `${n}:skipped`)]);
  assert.equal(r.out.failed, true);
  assert.deepEqual([...new Set(r.results.slice(6).map(x => x.errorMessage))], ['Not run: step 6 before it guards the rest of the test, and it failed.']);
  // The condition of its block does not hold: the guard is not run, and the test goes on.
  const none = await run('/', [start({ kind: 'if', when: 'shown' }, { locator_value_1: '#banner' }), { ...says('This text is not there'), ...guard }, end(), says('Shop')]);
  assert.deepEqual(none.shape, ['1:passed', '2:passed', '3:skipped', '4:passed']);
  assert.equal(none.results[2].errorMessage, 'Not run this time: the condition of its block did not hold');
});

test('a step that fails inside a block fails the run like any other; a block inside a block', async () => {
  const bad = await run('/?banner=1', [start({ kind: 'if', when: 'shown' }, { locator_value_1: '#banner' }), says('This text is not there'), end()]);
  assert.equal(bad.out.failed, true);
  assert.deepEqual(bad.shape, ['1:passed', '2:passed', '3:failed']);
  const nested = await run('/?banner=1', [
    start({ kind: 'repeat', times: 2 }),
    start({ kind: 'if', when: 'shown' }, { locator_value_1: '#banner' }), click('#accept'), end(),
    click('#more'),
    end(),
    says('6 items'),
  ]);
  // Round 1: the banner is there and is accepted. Round 2: it is gone, the click on it is skipped.
  assert.deepEqual(nested.shape, ['1:passed', '2:passed', '3:passed', '4:passed', '5:passed', '6:skipped', '7:passed', '8:passed']);
});

// "Only if… a remembered value" (APP-SIDE.md feature 11): the status a call answered, or a
// number it gave, decides whether the steps of a block run. The page is not looked at.
test('a value condition by itself: read, judged the way every value check compares, said without its value', () => {
  const spec = parseConditionSpec('{"key":"c1","when":"value","left":"201","op":"equals","value":"201","name":"STATUS","kind":"if"}');
  assert.deepEqual(spec, { key: 'c1', when: 'value', text: '', kind: 'if', round: null, of: null, left: '201', op: 'equals', value: '201', name: 'STATUS' });
  assert.throws(() => parseConditionSpec('{"key":"c1","when":"value","left":"201","op":"matches","value":"2.."}'), /does not say how to compare its value/);
  assert.throws(() => parseConditionSpec('{"key":"c1","when":"value","op":"equals","value":"201"}'), /does not say which value to look at/);
  assert.equal(parseConditionSpec('{"key":"c1","when":"value","left":"1","op":"equals","value":"1","name":"{{X}}"}').name, 'the value', 'a name is a name or nothing');
  const judge = (left, op, value) => judgeValueCondition({ ...spec, left, op, value }, valueTools);
  assert.deepEqual([judge('201', 'equals', '201'), judge('409', 'equals', '201'), judge('409', 'notEquals', '201'), judge('pro-yearly', 'contains', 'pro')], [true, false, true, true]);
  assert.deepEqual([judge('41', 'numEquals', '42 - 1'), judge('43', 'gt', '42'), judge('42', 'gt', '42'), judge('42', 'gte', '42'), judge('1,234.5', 'lt', '1235'), judge('', 'empty', ''), judge('x', 'notEmpty', '')], [true, true, false, true, true, true, true]);
  // A large whole number that is one more is more (until 2026-12-06 the two were the same within a millionth of their size).
  assert.deepEqual([judge('1700000000000', 'gt', '1699999000000'), judge('10000235', 'numEquals', '10000234'), judge('10000234', 'lt', '10000235'), judge('2500000', 'numEquals', '2500000 + 1'), judge('9007199254740993', 'gt', '9007199254740992')], [true, false, true, false, true]);
  assert.throws(() => judge('many', 'gt', '1'), { message: 'STATUS does not read as a number, so the steps of the block are not run' });
  assert.throws(() => judge('2', 'gt', 'some'), { message: 'What STATUS is compared with does not read as a number, so the steps of the block are not run' });
  assert.equal(conditionHolds(spec, true), true);
  assert.equal(conditionWords(spec, true), 'It is so, so the steps of the block run');
  assert.equal(conditionWords(spec, false), 'It is not so, so the steps of the block are skipped');
});

test('only if STATUS is 201: the steps run when the call made the item, and are skipped, not failed, when it was already there', async () => {
  const add = (status) => step('api-call', { value: JSON.stringify({ method: 'POST', url: `/api/cart?status=${status}`, checks: [{ field: 'status', op: 'lt', value: '500' }], remember: [{ name: 'STATUS', field: 'status' }, { name: 'TOTAL', field: 'responseBody', path: '$.total' }] }) });
  const steps = (status) => [add(status), start({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201' }), click('#more'), end(), says('Shop')];
  const made = await run('/', steps(201));
  assert.deepEqual(made.failures, []);
  assert.deepEqual(made.shape, ['1:passed', '2:passed', '3:passed', '4:passed', '5:passed']);
  assert.equal(made.results[2].visualComparison.words, 'It is so, so the steps of the block run');
  const there = await run('/', steps(409));
  assert.deepEqual(there.shape, ['1:passed', '2:passed', '3:passed', '4:skipped', '5:passed']);
  assert.equal(there.out.failed, false, 'a block that did not run is not a failure');
  assert.equal(there.results[2].visualComparison.words, 'It is not so, so the steps of the block are skipped');
  assert.equal(there.results[3].errorMessage, 'Not run this time: the condition of its block did not hold');
  // A number against a sum of a remembered value and a number; what the condition says holds no value of the run.
  const sum = await run('/', [add(201), start({ kind: 'if', when: 'value', left: '{{TOTAL}}', op: 'gt', value: '{{STATUS}} + 4000' }), click('#more'), end()]);
  assert.deepEqual(sum.shape, ['1:passed', '2:passed', '3:passed', '4:passed']);
  for (const r of [made.results[2], there.results[2], sum.results[2]]) assert.equal(/4242|zebra|409|4201/.test(JSON.stringify(r)), false, JSON.stringify(r));
});

test('a value condition that cannot be compared fails its step, and its block is skipped', async () => {
  const add = step('api-call', { value: JSON.stringify({ method: 'POST', url: '/api/cart', remember: [{ name: 'PLAN', field: 'responseBody', path: '$.plan' }] }) });
  const words = await run('/', [add, start({ kind: 'if', when: 'value', left: '{{PLAN}}', op: 'gt', value: '3' }), click('#more'), end(), says('Shop')]);
  assert.deepEqual(words.shape, ['1:passed', '2:passed', '3:failed', '4:skipped', '5:passed']);
  assert.deepEqual(words.failures, ['3: PLAN does not read as a number, so the steps of the block are not run']);
});

test('a question the page asks, answered by a dialog step inside an "only if" right after the click', async () => {
  const dialog = (accepted) => step('dialog', { value: JSON.stringify({ type: 'confirm', accepted }) });
  const block = (when, accepted) => [click('#ask'), start({ kind: 'if', when: 'text', text: when }), dialog(accepted), end()];
  const yes = await run('/?ask=1', [...block('Shop', true), says('said yes')]);
  assert.deepEqual(yes.failures, []);
  const no = await run('/?ask=1', [...block('Shop', false), says('said no')]);
  assert.deepEqual(no.failures, []);
  // The condition does not hold: the dialog step is left out, and the test goes on.
  const out = await run('/?ask=1', [...block('No such words', true), says('Shop')]);
  assert.deepEqual(out.failures, []);
});
