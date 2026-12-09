// The observation and the widget skills against the benchmark site (real headless browser):
// every kind of widget is recognised in every markup with the right value and group, and
// every skill reaches its target with ordinary clicks, fills and key presses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { AgentBrowser } from './browser.js';
import { look, findWidgets, widgetOf } from './observe.js';
import { runSkill } from './skills.js';
import { startBench } from '../../../scripts/validate/agent-bench/site.mjs';
import { stay } from '../../../scripts/validate/agent-bench/tasks.mjs';

let site, b;
before(async () => { site = await startBench(); b = new AgentBrowser({ headless: true, overlay: false }); await b.launch(); });
after(async () => { await b.close(); await site.close(); });
const open = async (path) => { await b.navigate(site.url + path); };
const idx = (v, what) => { const i = v.elements.findIndex(e => (e.text || '').includes(what)); assert.ok(i >= 0, `"${what}" is listed`); return i; };
const counters = (v) => Object.fromEntries(findWidgets(v, 'counter').map(w => [w.label, w.value]));
// The skills' hands: the browser's own primitives, counted as the steps that would be recorded.
function hands() {
  const steps = [];
  const run = (type) => async (el, value) => { try { await (type === 'click' ? b.click(el) : type === 'fill' ? b.fill(el, value) : b.select(el, value)); steps.push(type); await b.wait(60); return { ok: true }; } catch (err) { return { ok: false, error: String(err.message).split('\n')[0] }; } };
  return { steps, look: () => look(b), wait: (ms) => b.wait(ms), click: run('click'), fill: run('fill'), select: run('select'),
    press: async (key, el) => { try { await b.press(key, el); steps.push(`press ${key}`); await b.wait(60); return { ok: true }; } catch (err) { return { ok: false, error: String(err.message).split('\n')[0] }; } } };
}
const skill = async (action) => { const h = hands(); const r = await runSkill(action, h, await look(b)); return { ...r, did: h.steps }; };

test('counters are found in every markup, with the row\'s label and the value they hold', async () => {
  await open('/hotel-a'); await b.page.click('#guests-btn'); await b.page.click('#rows .row:nth-child(3) .plus');
  let v = await look(b);
  assert.deepEqual(counters(v), { Rooms: '1', Adults: '1', Children: '1', 'Child 1 age': '' });
  // the button whose only name is the current value says what it belongs to
  await b.page.click('#ages .plus'); v = await look(b);
  const add1 = idx(v, 'Add 1');
  assert.deepEqual({ group: v.extras[add1].group, value: v.extras[add1].value, part: v.extras[add1].part }, { group: 'Child 1 age', value: '1', part: 'increase' });
  assert.equal(widgetOf(v, add1).label, 'Child 1 age');
  assert.match(v.extras[idx(v, 'Remove Rooms')].state, /disabled/);

  await open('/hotel-b'); await b.page.click('#party-btn'); await b.page.click('[aria-label=Children] [aria-label=Increase]');
  v = await look(b);
  assert.deepEqual(counters(v), { Rooms: '1', Adults: '1', Children: '1', 'Age of child 1': '0' });
  assert.equal(v.extras[idx(v, 'More (0)')].group, 'Age of child 1');

  await open('/hotel-native'); await b.page.fill('#kids', '1');
  v = await look(b);
  assert.deepEqual(counters(v), { Rooms: '1', Adults: '1', Children: '1' });
  assert.ok(findWidgets(v, 'counter').every(w => w.mode === 'fill'));
  assert.deepEqual(findWidgets(v, 'select').map(w => [w.label, w.value]), [['City', 'Choose…'], ['Age of child 1', 'Select']]);

  await open('/hotel-aria'); await b.page.click('#occ-btn'); await b.page.click('[data-k=children][data-d="1"]');
  v = await look(b);
  assert.deepEqual(counters(v), { Rooms: '1', Adults: '1', Children: '1', 'Child 1 age (years)': '0' });
  assert.deepEqual(findWidgets(v, 'counter').map(w => w.mode), ['buttons', 'buttons', 'buttons', 'keys']);
  assert.equal(findWidgets(v, 'counter', 'rooms')[0].max, '8');

  await open('/shop'); v = await look(b);
  assert.deepEqual(counters(v), { 'Lowest price': '0', Quantity: '1', 'Highest price': '200' });
  assert.equal(findWidgets(v, 'counter', 'highest price')[0].slider, true);
  await open('/settings'); v = await look(b);
  assert.deepEqual(counters(v), { Hour: '09', Minute: '00' });
  assert.equal(findWidgets(v, 'counter', 'hour')[0].within, 'Quiet hours start');
});

test('calendars: the months shown, the days by date, previous / next and what is selected, with and without full-date labels', async () => {
  const month = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  // The browser's own day: at a month's turn it is not yet this computer's.
  const now = new Date(await b.page.evaluate(() => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate(), '12:00'].join(' '); })), next = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const iso = `${month(now)}-${String(last).padStart(2, '0')}`;      // the last day of this month is never in the past
  for (const [path, opener, months] of [['/hotel-a', '#dates-btn', [month(now), month(next)]], ['/hotel-b', '#when', [month(now)]], ['/hotel-aria', '#stay-btn', [month(now)]]]) {
    await open(path); await b.page.click(opener);
    let v = await look(b);
    const [cal] = findWidgets(v, 'calendar');
    assert.ok(cal, `${path}: a calendar is recognised`);
    assert.deepEqual(cal.months, months, path);
    assert.ok(cal.prev != null && cal.next != null && cal.prev !== cal.next, `${path}: previous and next`);
    assert.equal(v.elements[cal.days[iso]].text, String(last), `${path}: the cell for ${iso}`);
    assert.equal(v.extras[cal.days[iso]].date, iso);
    assert.deepEqual(cal.selected, []);
    await b.click(v.elements[cal.days[iso]]);
    v = await look(b);
    assert.deepEqual(findWidgets(v, 'calendar')[0].selected, [iso], `${path}: the selected day is read back`);
    await b.click(v.elements[findWidgets(v, 'calendar')[0].next]);
    v = await look(b);
    assert.ok(findWidgets(v, 'calendar')[0].months.includes(month(next)), `${path}: next month moved the view`);
  }
});

test('lists of options in order with positions, the open layer with its closing control, and what it covers', async () => {
  for (const [path, box, label] of [['/hotel-a', '#dest', 'suggestions for Destination'], ['/hotel-b', '#where', 'Places'], ['/hotel-aria', '#loc', 'Location']]) {
    await open(path); await b.page.fill(box, 'New york'); await b.page.waitForTimeout(450);
    const v = await look(b);
    const [list] = findWidgets(v, 'list');
    assert.equal(list.label, label, path);
    assert.deepEqual(list.options.map(o => o.text), ['New York, NY, USA', 'New York JFK Airport', 'New York Mills, MN']);
    assert.equal(v.extras[list.options[1].i].pos, '2 of 3'); assert.equal(v.elements[list.options[1].i].text, 'New York JFK Airport');
    assert.equal(v.layer, null, 'a suggestion list is a list, not a panel');
  }
  await open('/hotel-a'); await b.page.click('#guests-btn');
  let v = await look(b);
  assert.equal(v.layer.kind, 'panel'); assert.deepEqual(v.layer.dismiss.map(d => d.text), ['Done']);
  const points = idx(v, 'Use points');
  assert.ok(v.layer.covers.includes(points) && v.extras[points].covered === true, 'the box under the panel is marked covered');
  assert.match(v.extras[idx(v, 'Guest')].state, /expanded/);
  await b.page.click('#done'); v = await look(b);
  assert.equal(v.layer, null); assert.ok(!v.extras[idx(v, 'Use points')].covered);

  await open('/hotel-aria'); await b.page.click('#occ-btn'); v = await look(b);
  assert.deepEqual({ kind: v.layer.kind, modal: v.layer.modal, label: v.layer.label }, { kind: 'dialog', modal: true, label: 'Occupancy' });
  assert.deepEqual(v.layer.dismiss.map(d => [d.text, d.kind]), [['Save', 'commit'], ['×', 'close']]);
  assert.ok(v.extras[idx(v, 'Search')].covered, 'a modal covers the page behind it');
  assert.match(v.extras[idx(v, 'points balance')].state, /not checked/);

  await open('/shop'); v = await look(b);
  assert.match(v.extras[idx(v, 'Have a coupon')].state, /collapsed/);
  assert.match(v.extras[v.elements.findIndex(e => e.id === 'code')].state, /hidden until its section is opened/);
  await open('/settings'); await b.page.click('#top-btn'); await b.page.click('#top-list li'); v = await look(b);
  assert.deepEqual(findWidgets(v, 'list')[0].options.filter(o => o.selected).map(o => o.text), ['Billing']);
  assert.match(v.extras[idx(v, 'Email alerts')].state, /not checked/); assert.equal(v.extras[idx(v, 'Email alerts')].role, 'switch');
  assert.equal(v.extras[idx(v, 'Quiet hours end')].value, '17:00');
});

test('a password is never read, and the observation stays bounded', async () => {
  await b.page.setContent('<label>Password <input type="password" id="p" value="hunter2"></label><label>Card <input autocomplete="cc-number" value="4242424242424242"></label><label>Name <input value="Ada"></label>');
  const v = await look(b);
  assert.ok(!JSON.stringify(v).includes('hunter2'));
  assert.equal(v.extras[idx(v, 'Name')].value, 'Ada');
  assert.equal(v.extras[idx(v, 'Card')].value, undefined, 'a field the extension calls secret has no value either');
});

test('set-counter: buttons named after the value, a number box, arrow keys, a slider, steps of ten; it fails with what it read', async () => {
  await open('/hotel-a'); await b.page.click('#guests-btn');
  let r = await skill({ type: 'set-counter', label: 'children', value: '2' });
  assert.deepEqual([r.ok, r.did], [true, ['click', 'click']]);
  r = await skill({ type: 'set-counter', label: 'Child 2 age', value: '5' });
  assert.deepEqual([r.ok, r.did.length, r.message], [true, 5, '"Child 2 age" reads 5']);
  r = await skill({ type: 'set-counter', label: 'Child 2 age', value: '3' });
  assert.deepEqual([r.ok, r.did], [true, ['click', 'click']], 'down as well as up');
  r = await skill({ type: 'set-counter', label: 'Child 2 age', value: '3' });
  assert.deepEqual([r.ok, r.did], [true, []], 'already there: nothing is pressed');
  r = await skill({ type: 'set-counter', element_index: idx(await look(b), 'Add Rooms'), value: '2' });
  assert.equal(r.ok, true); assert.equal(counters(await look(b)).Rooms, '2');
  r = await skill({ type: 'set-counter', label: 'children', value: '9' });
  assert.equal(r.ok, false); assert.equal(r.refused, false); assert.match(r.message, /increase control of "Children" is disabled at 4/);
  r = await skill({ type: 'set-counter', label: 'age', value: '4' });
  assert.equal(r.refused, true); assert.match(r.message, /several counters fit "age": "Child 1 age", "Child 2 age"/);
  r = await skill({ type: 'set-counter', label: 'pets', value: '1' });
  assert.equal(r.refused, true); assert.match(r.message, /no counter was recognised.*"Rooms", "Adults", "Children"/);

  await open('/hotel-native');
  r = await skill({ type: 'set-counter', label: 'rooms', value: '3' });
  assert.deepEqual([r.ok, r.did], [true, ['fill']]);
  await open('/hotel-aria'); await b.page.click('#occ-btn'); await b.page.click('[data-k=children][data-d="1"]');
  r = await skill({ type: 'set-counter', label: 'child 1 age', value: '3' });
  assert.deepEqual([r.ok, r.did], [true, ['press ArrowUp', 'press ArrowUp', 'press ArrowUp']]);
  await open('/shop');
  r = await skill({ type: 'set-counter', label: 'highest price', value: '150' });
  assert.deepEqual([r.ok, r.did.length, r.did[0]], [true, 5, 'press ArrowLeft']);
  r = await skill({ type: 'set-counter', label: 'lowest price', value: '20' });
  assert.deepEqual([r.ok, r.did], [true, ['click', 'click']]);
  r = await skill({ type: 'set-counter', label: 'lowest price', value: '35' });
  assert.equal(r.ok, false); assert.match(r.message, /moved past the target: it reads 40, and cannot be exactly 35/);
});

test('pick-date-range changes month and confirms; pick-date types into a date box; no calendar is a refusal', async () => {
  const s = stay();
  for (const [path, opener] of [['/hotel-a', '#dates-btn'], ['/hotel-b', '#when'], ['/hotel-aria', '#stay-btn']]) {
    await open(path);
    let r = await skill({ type: 'pick-date-range', value: s.in, end_value: s.out });
    assert.equal(r.refused, true, `${path}: refuses while no calendar is open`); assert.match(r.message, /no calendar is open/);
    await b.page.click(opener);
    r = await skill({ type: 'pick-date-range', value: s.in, end_value: s.out });
    assert.equal(r.ok, true, `${path}: ${r.message}`);
    assert.ok(r.did.length >= 3 && r.did.every(d => d === 'click'), `${path}: month changes and two day clicks (${r.did.length})`);
    const shown = await b.page.evaluate(() => document.body.innerText + [...document.querySelectorAll('input')].map(i => i.value).join(' '));
    assert.ok(shown.includes(s.in) && shown.includes(s.out), `${path}: the page shows both dates`);
  }
  await open('/hotel-native');
  let v = await look(b);
  let r = await skill({ type: 'pick-date', element_index: idx(v, 'Arrival'), value: s.in });
  assert.deepEqual([r.ok, r.did], [true, ['fill']]); assert.equal(await b.page.inputValue('#arrive'), s.in);
  r = await skill({ type: 'pick-date', value: 'next friday' });
  assert.equal(r.refused, true); assert.match(r.message, /YYYY-MM-DD/);
});

test('choose-option by position and by text waits for the list; dismiss-layer uses the panel\'s own control, else Escape', async () => {
  await open('/hotel-b'); await b.page.fill('#where', 'New york');
  let r = await skill({ type: 'choose-option', position: 2 });      // asked before the list has appeared
  assert.deepEqual([r.ok, r.did, r.message], [true, ['click'], 'chose option 2 of 3: "New York JFK Airport"']);
  assert.equal(await b.page.inputValue('#where'), 'New York JFK Airport');
  await b.page.fill('#where', 'New york'); await b.page.waitForTimeout(400);
  r = await skill({ type: 'choose-option', value: 'New York' });
  assert.equal(r.ok, false); assert.match(r.message, /several options fit "New York": give position/);
  r = await skill({ type: 'choose-option', position: 7 });
  assert.equal(r.ok, false); assert.match(r.message, /no such option in "Places" \(3\): 1 "New York, NY, USA"/);
  await open('/hotel-native');
  r = await skill({ type: 'choose-option', element_index: idx(await look(b), 'City'), position: 3 });
  assert.deepEqual([r.ok, r.did], [true, ['select']]); assert.equal(await b.page.inputValue('#city'), 'New York JFK Airport');
  await open('/shop');
  r = await skill({ type: 'choose-option', value: 'M' });
  assert.equal(r.refused, true); assert.match(r.message, /no list of options is open/);

  await open('/hotel-a');
  r = await skill({ type: 'dismiss-layer' });
  assert.equal(r.ok, false); assert.match(r.message, /no dialog or panel is open/);
  await b.page.click('#guests-btn');
  r = await skill({ type: 'dismiss-layer' });
  assert.deepEqual([r.ok, r.did, r.message], [true, ['click'], 'closed the panel with "Done"']);
  await open('/hotel-aria'); await b.page.click('#occ-btn');
  r = await skill({ type: 'dismiss-layer' });
  assert.equal(r.message, 'closed the dialog with "Save"');
  await b.page.click('#stay-btn');      // a panel with no control of its own, that Escape does not close either
  r = await skill({ type: 'dismiss-layer' });
  assert.deepEqual([r.ok, r.did, r.message], [true, ['press Escape', 'click'], 'closed the dialog with the control that opened it']);
});

// ── found with a real model on public practice sites; each is a general rule ──
test('controls that share a name are told apart by the card each sits in', async () => {
  const card = (name, price) => `<div class="item"><a href="#">${name}</a><p>${'A long description of the thing that goes on and on. '.repeat(5)}</p><span>${price}</span><button>Add to cart</button></div>`;
  await b.page.setContent(`<div class="list">${card('Trail jacket', '$49.99')}${card('Wool socks', '$7.99')}${card('Rain cover', '$9.99')}</div>`);
  const v = await look(b);
  const groups = v.elements.map((e, i) => (e.text === 'Add to cart' ? v.extras[i].group : null)).filter(Boolean);
  assert.deepEqual(groups, ['Trail jacket · $49.99', 'Wool socks · $7.99', 'Rain cover · $9.99']);
});

test('a long <select> takes an option beyond the part that is listed; a calendar with year and month lists is moved by them', async () => {
  const years = Array.from({ length: 201 }, (_, i) => `<option>${1900 + i}</option>`).join('');
  await b.page.setContent(`<label>Year <select id="y">${years}</select></label>`);
  let r = await skill({ type: 'choose-option', element_index: 0, value: '1990' });
  assert.deepEqual([r.ok, r.did], [true, ['select']]); assert.equal(await b.page.inputValue('#y'), '1990');
  // a date picker whose header has a month list and a year list
  await b.page.setContent(`<div id="dp" style="position:absolute;z-index:5;background:#fff;padding:8px"><select id="m">${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => `<option value="${i}">${m}</option>`).join('')}</select><select id="yr">${years}</select><div id="grid"></div></div><input id="out"><script>
    const m = document.getElementById('m'), y = document.getElementById('yr'); m.value = 10; y.value = 2026;
    const M = [...m.options].map(o => o.textContent);
    function draw() { let h = ''; const n = new Date(Number(y.value), Number(m.value) + 1, 0).getDate(); for (let d = 1; d <= n; d++) h += '<button aria-label="' + M[m.value] + ' ' + d + ', ' + y.value + '">' + d + '</button>'; document.getElementById('grid').innerHTML = h; }
    m.onchange = draw; y.onchange = draw; draw();
    document.getElementById('grid').onclick = (e) => { if (e.target.tagName === 'BUTTON') { document.getElementById('out').value = e.target.getAttribute('aria-label'); document.getElementById('dp').remove(); } };
  </script>`);
  r = await skill({ type: 'pick-date', value: '1990-12-10' });
  assert.equal(r.ok, true, r.message); assert.deepEqual(r.did, ['select', 'select', 'click']);
  assert.equal(await b.page.inputValue('#out'), 'December 10, 1990');
});

test('an open list of suggestions marks what lies under it as covered, and the way out is named', async () => {
  const { alternatives } = await import('./stall.js');
  await open('/hotel-b'); await b.page.fill('#where', 'New Orleans'); await b.page.waitForTimeout(450);
  const v = await look(b);
  const [list] = findWidgets(v, 'list');
  const when = idx(v, 'Check-in');
  assert.ok(list.covers.includes(when), 'the date field is under the list');
  assert.deepEqual([v.extras[when].covered, v.extras[when].coveredBy], [true, 'the open list of options "Places"']);
  assert.match(alternatives(v, when)[0], /under the open list of options "Places": choose one of its options with choose-option/);
  assert.equal(v.layer, null);
});
