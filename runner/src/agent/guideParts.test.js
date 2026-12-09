// The pure parts of the guided run: stall control, the result text, the checklist.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStall, actionSignature, stateKey, alternatives } from './stall.js';
import { diffViews, describeResult, engineReason } from './feedback.js';
import { normaliseGoals, nextOccurrence, evaluate, inspect, sameValue, showsDate, mayFinish, forEvent } from './checklist.js';
import { matchScore, bestMatches } from './observe.js';

const el = (text, more = {}) => ({ tag: 'button', type: '', text, selector: `#${text.replace(/\W+/g, '-')}`, selectors: [`#${text.replace(/\W+/g, '-')}`], kind: null, checked: null, ...more });
const view = (o = {}) => ({ url: 'http://x/a', elements: [], extras: [], widgets: [], layer: null, scroll: { y: 0, more: false }, ...o });
const counter = (label, value, more = {}) => ({ id: 'counter:1', kind: 'counter', label, value: String(value), dec: 0, inc: 1, input: null, mode: 'buttons', ...more });

test('stall: no change once is a hint, twice refuses the action in that state, a third time hands over', () => {
  const s = createStall();
  assert.deepEqual(s.record('click~a', 'S1', 'S1'), { level: 1, flip: null });
  assert.equal(s.isRefused('click~a', 'S1'), false);
  assert.equal(s.record('click~a', 'S1', 'S1').level, 2);
  assert.equal(s.isRefused('click~a', 'S1'), true, 'refused for this state');
  assert.equal(s.isRefused('click~a', 'S2'), false, 'not in another state');
  assert.equal(s.isRefused('click~b', 'S1'), false, 'another action is free');
  assert.equal(s.choseRefused('click~a').level, 3);
  // an action that changed something clears the count
  const t = createStall();
  t.record('click~a', 'S1', 'S1'); t.record('click~b', 'S1', 'S2');
  assert.equal(t.record('click~a', 'S2', 'S2').level, 1);
});

test('stall: A-B-A-B between two states is flipping; six steps of it hands over', () => {
  const s = createStall();
  const steps = [['add', 'v1', 'v2'], ['remove', 'v2', 'v1'], ['add', 'v1', 'v2'], ['remove', 'v2', 'v1'], ['add', 'v1', 'v2'], ['remove', 'v2', 'v1']];
  const out = steps.map(([sig, a, b]) => s.record(sig, a, b).flip);
  assert.deepEqual(out, [null, null, null, 'flip', 'flip', 'flip-pause']);
  // going up a counter step by step is progress, not flipping
  const up = createStall();
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(n => up.record('add', `v${n}`, `v${n + 1}`).flip), [null, null, null, null, null, null]);
});

test('stall: signatures tell elements with the same name apart by group, and the state key follows values', () => {
  assert.notEqual(actionSignature({ type: 'click' }, el('+'), { group: 'Rooms' }), actionSignature({ type: 'click' }, el('+'), { group: 'Adults' }));
  assert.equal(actionSignature({ type: 'click' }, el('+'), { group: 'Rooms' }), actionSignature({ type: 'click', value: null }, el('+'), { group: 'Rooms' }));
  const a = view({ widgets: [counter('Rooms', 1)] }), b = view({ widgets: [counter('Rooms', 2)] });
  assert.notEqual(stateKey(a), stateKey(b)); assert.equal(stateKey(a), stateKey(view({ widgets: [counter('Rooms', 1)] })));
});

test('stall: alternatives name the covering layer and its control, a twin in another group, the counter, and scrolling', () => {
  const v = view({ elements: [el('Use points', { tag: 'input' }), el('Done'), el('+'), el('+')], extras: [{ covered: true }, {}, { group: 'Rooms', widget: 'counter:1' }, { group: 'Adults' }],
    widgets: [counter('Rooms', 1)], layer: { kind: 'panel', label: 'opened by "Guests"', dismiss: [{ i: 1, text: 'Done', kind: 'commit' }], inside: [1, 2, 3], covers: [0] }, scroll: { y: 0, more: true } });
  const covered = alternatives(v, 0);
  assert.match(covered[0], /covered by the open panel .*dismiss-layer \(its control is \[1\] "Done"\)/);
  assert.ok(covered.some(a => /scroll/.test(a)));
  const twin = alternatives(v, 2);
  assert.ok(twin.some(a => /same name: \[3\] in "Adults"/.test(a)));
  assert.ok(twin.some(a => /counter "Rooms" \(reads 1\): use set-counter/.test(a)));
});

test('feedback: the difference between two observations is said in a few lines; nothing changed is said too', () => {
  const before = view({ elements: [el('Use points', { tag: 'input', checked: false }), el('Find')], extras: [{ covered: true }, {}], widgets: [counter('Children', 1)], layer: { kind: 'panel', label: 'Guests' } });
  const after = view({ url: 'http://x/a', elements: [el('Use points', { tag: 'input', checked: true }), el('Find'), el('New thing')], extras: [{}, {}, {}], widgets: [counter('Children', 2), { ...counter('Child 1 age', ''), id: 'counter:2' }], layer: null });
  const d = diffViews(before, after);
  assert.equal(d.changed, true);
  const said = d.lines.join(' | ');
  assert.match(said, /the panel \(Guests\) closed/); assert.match(said, /counter "Children": 1 → 2/); assert.match(said, /appeared: counter "Child 1 age" \(reads nothing\)/);
  assert.match(said, /"Use points" is now ticked/); assert.match(said, /"Use points" is no longer covered/); assert.match(said, /appeared: "New thing"/);
  assert.deepEqual(diffViews(before, before), { changed: false, lines: [] });
  assert.match(diffViews(before, { ...before, url: 'http://x/b' }).lines[0], /the address changed to http:\/\/x\/b/);
  assert.equal(describeResult({ what: 'click on "Add"', outcome: 'ok', diff: { lines: [] } }), 'click on "Add": succeeded. Nothing changed on the page.');
  assert.match(describeResult({ what: 'check on "Use points"', outcome: 'failed', reason: 'The element cannot be used now: it is covered by the open panel.' }), /FAILED, nothing was recorded\. The element cannot be used now/);
  assert.match(describeResult({ what: 'x', outcome: 'refused', reason: 'Choose a different action.' }), /REFUSED by the engine/);
});

test('feedback: the engine\'s reason keeps what was in the way', () => {
  const err = 'locator.setChecked: Timeout 20000ms exceeded.\nCall log:\n  - waiting for locator(\'#points\')\n  -   <div id="guests" class="pop">…</div> intercepts pointer events\n  - retrying click action';
  assert.equal(engineReason(err), 'the element is covered by <div id="guests" class="pop">…</div>, which takes the click');
  assert.equal(engineReason('locator.click: Timeout 20000ms exceeded.\n  - element is not enabled'), 'Timeout 20000ms exceeded. (element is not enabled)');
  assert.equal(engineReason(''), '');
});

test('labels: the best-fitting label wins, so "children" is the Children counter and not a child\'s age', () => {
  assert.equal(Math.floor(matchScore('Children', 'children')), 3); assert.equal(Math.floor(matchScore('Age of child 1', 'children')), 2); assert.equal(matchScore('Rooms', 'adults'), 0);
  // a tie on folded words goes to the label with the very word asked for
  assert.deepEqual(bestMatches(['Child 1: Age', 'Children Ages 0-17'], l => l, 'children'), ['Children Ages 0-17']);
  const labels = ['Rooms', 'Adults', 'Children', 'Child 1 age', 'Child 2 age'];
  assert.deepEqual(bestMatches(labels, l => l, 'children'), ['Children']);
  assert.deepEqual(bestMatches(labels, l => l, 'child age'), ['Child 1 age', 'Child 2 age']);
});

test('checklist: a year that was not given is the next such date from today, and the item says so', () => {
  assert.equal(nextOccurrence(11, 26, new Date(2026, 10, 14)), '2026-11-26');
  assert.equal(nextOccurrence(3, 2, new Date(2026, 10, 14)), '2027-03-02');
  assert.equal(nextOccurrence(11, 14, new Date(2026, 10, 14)), '2026-11-14', 'today counts');
  const g = normaliseGoals({ items: [
    { text: 'Dates = Nov 26 to Nov 28', check: { type: 'dates', dates: ['2025-11-26', '2025-11-28'], year_assumed: true } },
    { text: 'Dates over new year', check: { type: 'dates', dates: ['2026-12-30', '2026-01-02'], year_assumed: true } },
    { text: 'Children = 2', check: { type: 'value', label: 'children', equals: 2 } },
    { text: 'Odd', check: { type: 'rm -rf', label: 'x' } }, { text: '' }, { text: 'No label', check: { type: 'value', equals: '1' } },
  ], questions: ['Which account?', '', 3] }, { today: new Date(2026, 10, 14) });
  assert.deepEqual(g.items[0].check.dates, ['2026-11-26', '2026-11-28']); assert.match(g.items[0].assumed, /2026 was assumed/);
  assert.deepEqual(g.items[1].check.dates, ['2026-12-30', '2027-01-02'], 'a range stays in order');
  assert.deepEqual(g.items[2].check, { type: 'value', label: 'children', equals: '2' });
  assert.deepEqual(g.items.map(i => i.check.type), ['dates', 'dates', 'value', 'judge', 'judge']); assert.deepEqual(g.items.map(i => i.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(g.questions, ['Which account?', '3']);
});

test('checklist: items are ticked on what the page reads, un-ticked when it reads otherwise, and stay when it is out of sight', async () => {
  const { items } = normaliseGoals({ items: [
    { text: 'Children = 2', check: { type: 'value', label: 'children', equals: '2' } },
    { text: 'Ages 3 and 5', check: { type: 'value', label: 'child age', equals: ['3', '5'] } },
    { text: 'Points on', check: { type: 'checked', label: 'use points', equals: true } },
    { text: 'Submitted', check: { type: 'url-contains', value: '/results' } },
    { text: 'Dates', check: { type: 'dates', dates: ['2026-11-26', '2026-11-28'] } },
    { text: 'Password typed', check: { type: 'value', label: 'password', equals: '{{LOGIN_PASSWORD}}' } },
    { text: 'Looks right', check: { type: 'judge' } },
  ] });
  const box = (on) => el('Use points', { tag: 'input', type: 'checkbox', checked: on });
  const open = view({ elements: [box(false), el('Dates: Add dates')], extras: [{}, {}], widgets: [counter('Children', 1), { ...counter('Child 1 age', ''), id: 'counter:2' }] });
  assert.equal(await evaluate(items, open, {}), true);
  assert.deepEqual(items.map(i => i.state), ['open', 'open', 'open', 'open', 'open', 'open', 'open']);
  assert.equal(items[0].evidence, 'Children reads 1'); assert.match(items[1].evidence, /Child 1 age reads nothing \(1 of 2 shown\)/); assert.equal(items[2].evidence, 'Use points is off');
  const set = view({ elements: [box(true), el('Dates: Nov 26 - Nov 28, 2026')], extras: [{}, {}], widgets: [counter('Children', 2), { ...counter('Child 1 age', 3), id: 'counter:2' }, { ...counter('Child 2 age', 5), id: 'counter:3' }] });
  await evaluate(items, set, { actions: [{ actionType: 'fill', value: '{{LOGIN_PASSWORD}}' }] });
  assert.deepEqual(items.map(i => i.state), ['done', 'done', 'done', 'open', 'done', 'done', 'open']);
  assert.equal(items[0].by, 'page'); assert.equal(mayFinish(items), false);
  // the panel closed: the counters are out of sight, the ticks stay
  const closed = view({ url: 'http://x/results?a=1', elements: [el('Results')], extras: [{}] });
  await evaluate(items, closed, {});
  assert.deepEqual(items.map(i => i.state).slice(0, 5), ['done', 'done', 'done', 'done', 'done']);
  // seen again with another value: no longer done
  await evaluate(items, view({ widgets: [counter('Children', 3)] }), {});
  assert.equal(items[0].state, 'open'); assert.match(items[0].evidence, /Children reads 3 \(it was done before\)/);
  items[6].state = 'failed'; items[0].state = 'done';
  assert.equal(mayFinish(items), true);
  assert.deepEqual(Object.keys(forEvent(items)[0]), ['id', 'text', 'state', 'evidence', 'assumed']);
});

test('checklist: values compare as a person reads them, and dates in the forms pages write', () => {
  assert.ok(sameValue('09', '9')); assert.ok(sameValue('3 years', '3')); assert.ok(sameValue('$20', '20')); assert.ok(!sameValue('30', '3')); assert.ok(!sameValue('', '0'));
  assert.ok(sameValue('New York JFK Airport', 'new york')); assert.ok(sameValue('22:30', '22:30')); assert.ok(!sameValue('12:30', '2:30'));
  for (const t of ['2026-11-26', 'Thu, Nov 26', 'November 26, 2026', '26 Nov 2026', '26th of November', '11/26/2026']) assert.ok(showsDate(t, '2026-11-26'), t);
  for (const t of ['Nov 2', 'Nov 27', '2026-11-27', 'December 26']) assert.ok(!showsDate(t, '2026-11-26'), t);
  const cal = { kind: 'calendar', months: ['2026-11'], selected: ['2026-11-26'], days: {} };
  assert.equal(inspect({ type: 'dates', dates: ['2026-11-26', '2026-11-28'] }, view({ widgets: [cal] })).status, 'unmet');
  assert.equal(inspect({ type: 'url-changed' }, view({ url: 'http://x/b' }), { startUrl: 'http://x/a' }).status, 'met');
  assert.equal(inspect({ type: 'recorded' }, view(), { actions: [{ actionType: 'assert-text-visible' }], ordinal: 2 }).status, 'unseen');
});

// ── found with a real model (gpt-4o) on the benchmark; each is a general rule ──
test('checklist: a check without its type is read from its shape, and a past date nobody gave a year for is moved forward', () => {
  const g = normaliseGoals({ items: [
    { text: 'Rooms = 2', check: { label: 'rooms', equals: '2' } },
    { text: 'Points', check: { label: 'use points', equals: true } },
    { text: 'Dates', check: { dates: ['2026-02-12', '2026-02-14'], year_assumed: false } },
    { text: 'Born', check: { type: 'dates', dates: ['1990-12-10'] } },
    { text: 'Submitted', check: {} },
  ] }, { today: new Date(2026, 10, 14), instruction: 'feb 12-14 for two rooms, born 10 Dec 1990' });
  assert.deepEqual(g.items.map(i => i.check.type), ['value', 'checked', 'dates', 'dates', 'judge']);
  assert.deepEqual(g.items[2].check.dates, ['2027-02-12', '2027-02-14'], 'the model wrote a year that has passed; the instruction gave none');
  assert.match(g.items[2].assumed, /2027 was assumed/);
  assert.deepEqual(g.items[3].check.dates, ['1990-12-10'], 'a year the instruction wrote is kept, past or not');
});

test('checklist: one thing shown as several counters under a heading is read together; a control that shows its choice can tick', async () => {
  const time = (h, m) => view({ widgets: [{ ...counter('Hour', h), within: 'Quiet hours start' }, { ...counter('Minute', m), id: 'counter:2', within: 'Quiet hours start' }] });
  assert.deepEqual(inspect({ type: 'value', label: 'quiet hours start', equals: '07:30' }, time('07', '30')), { status: 'met', weak: true, evidence: 'Hour reads 07, Minute reads 30' });
  assert.equal(inspect({ type: 'value', label: 'quiet hours start', equals: '07:30' }, time('07', '00')).status, 'unmet');
  assert.equal(inspect({ type: 'value', label: 'hour', equals: '7' }, time('07', '00')).status, 'met', 'a counter asked for by its own name is read alone');
  const dropdown = (text) => view({ elements: [el(text)], extras: [{ label: `Size ${text}`, role: 'opens a list or panel' }] });
  assert.deepEqual(inspect({ type: 'value', label: 'size', equals: 'M' }, dropdown('M')), { status: 'met', weak: true, evidence: 'Size M shows M' });
  assert.equal(inspect({ type: 'value', label: 'size', equals: 'M' }, dropdown('Choose')).status, 'unseen', 'it never says "not done" from a text alone');
  // only a plain number or a box read from the thing itself is beyond argument
  assert.equal(inspect({ type: 'value', label: 'children', equals: '2' }, view({ widgets: [counter('Children', 1)] })).strong, true);
  assert.equal(inspect({ type: 'value', label: 'destination', equals: 'the 2nd suggestion' }, view({ elements: [el('Destination', { tag: 'input' })], extras: [{ value: 'New York JFK Airport' }] })).strong, false);
});

test('feedback: the same thing found by another selector is not "gone" and "appeared"; a long block of text that changed is not quoted', () => {
  const before = view({ elements: [el('Destination', { tag: 'input', selector: '[value=""]', selectors: ['[value=""]'] }), el('Your choice Size Choose Quantity and a lot more text', { tag: 'section', kind: 'content' })], extras: [{ value: '' }, {}] });
  const after = view({ elements: [el('Destination', { tag: 'input', selector: '[value="x"]', selectors: ['[value="x"]'] }), el('Your choice Size M Quantity and a lot more text', { tag: 'section', kind: 'content', selector: '#Your-choice-Size-Choose-Quantity-and-a-lot-more-text', selectors: ['#Your-choice-Size-Choose-Quantity-and-a-lot-more-text'] })], extras: [{ value: 'x' }, {}] });
  assert.deepEqual(diffViews(before, after), { changed: false, lines: [] });
});

test('goals: a shifted year is written into the item too, and a check the instruction asks for becomes a recorded check', async () => {
  const { normaliseGoals } = await import('./checklist.js');
  const today = new Date(2026, 10, 15);
  const g = normaliseGoals({ items: [{ text: 'Check-in to check-out = 2026-02-12 to 2026-02-14', check: { type: 'dates', dates: ['2026-02-12', '2026-02-14'] } }] }, { today, instruction: 'feb 12 to 14, show the places' });
  assert.deepEqual(g.items[0].check.dates, ['2027-02-12', '2027-02-14']);
  assert.equal(g.items[0].text, 'Check-in to check-out = 2027-02-12 to 2027-02-14');
  const v = normaliseGoals({ items: [{ text: 'The checkout was confirmed', check: { type: 'judge' } }] }, { today, instruction: 'check out as Ada and confirm the total' });
  assert.equal(v.items.at(-1).check.type, 'recorded');
  assert.match(v.items.at(-1).text, /confirm the total/);
  const n = normaliseGoals({ items: [{ text: 'Checked out', check: { type: 'judge' } }] }, { today, instruction: 'add the jacket and check out' });
  assert.ok(!n.items.some(i => i.check.type === 'recorded'), 'checking out is not a check');
});

test('a field with its own button is told apart from a field in a form', async () => {
  const { chromium } = await import('playwright');
  const { ownButtonOf } = await import('./guide.js');
  const browser = await chromium.launch(); const page = await browser.newPage();
  await page.setContent(`<details open><summary>Have a coupon?</summary><p><label for="code">Coupon code</label> <input id="code"> <button type="button">Apply coupon</button></p></details>
    <form><p><input id="first"></p><p><input id="last"></p><p><input id="zip"></p><button type="submit">Continue</button></form>
    <div><input id="q" aria-label="Search"><button>Go</button><input id="other"></div>`);
  const b = { loc: (sel) => page.locator(sel).first() };
  assert.equal(await ownButtonOf(b, '#code'), 'Apply coupon');
  assert.equal(await ownButtonOf(b, '#first'), null, 'a field of a form with several fields');
  assert.equal(await ownButtonOf(b, '#q'), null, 'the button is shared with another field');
  // a clear button beside a box, and a search-as-you-type box, have no "apply" button to press
  await page.setContent(`<div><input id="dest" aria-label="Destination"><button aria-label="Clear Destination">×</button></div>
    <div role="combobox"><input id="city" aria-autocomplete="list"><button>Search</button></div>
    <div><input id="pw" type="password"><button aria-label="Show password"></button></div>
    <p><input id="promo"> <button>Redeem</button> <button aria-label="Clear">x</button></p>`);
  assert.equal(await ownButtonOf(b, '#dest'), null, 'a clear button is not the field\'s own button');
  assert.equal(await ownButtonOf(b, '#city'), null, 'a search-as-you-type box takes a suggestion, not a button');
  assert.equal(await ownButtonOf(b, '#pw'), null, 'show password is not an apply button');
  assert.equal(await ownButtonOf(b, '#promo'), 'Redeem', 'the apply button is found next to a clear button');
  await browser.close();
});
