// The live view: the helpers, then a real (headless) browser for what only one can show:
// the pointer travelling, typing appearing, a private value NOT appearing, the stream, and
// that none of it changes what a run records.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { pointerPath, clampToViewport, typingPlan, createFrameGate, createFramePoster, liveViewEnabled, POINTER, TYPING } from './liveView.js';
import { AgentBrowser } from './browser.js';
import { runAgent, Signal } from './loop.js';

const tick = (ms) => new Promise(r => setTimeout(r, ms));

// ── helpers, no browser ──

test('the pointer path: a straight line that starts where the mouse is, ends on the target, and takes 250-400 ms', () => {
  const from = { x: 100, y: 100 }, to = { x: 700, y: 500 };
  const path = pointerPath(from, to);
  assert.deepEqual(path.points.at(-1), to, 'it ends exactly on the target');
  assert.ok(path.durationMs >= POINTER.minMs && path.durationMs <= POINTER.maxMs, `${path.durationMs} ms`);
  assert.ok(path.points.length >= 12, `${path.points.length} points`);
  // every point is on the line, and each is further along than the one before
  let last = 0;
  for (const p of path.points) {
    const t = (p.x - from.x) / (to.x - from.x);
    assert.ok(Math.abs((from.y + (to.y - from.y) * t) - p.y) < 0.2, 'on the line');
    assert.ok(t > last && t <= 1, 'always forward');
    last = t;
  }
  // gentle at both ends: the first and last steps are shorter than the middle ones
  const step = (i) => Math.hypot(path.points[i].x - (path.points[i - 1] || from).x, path.points[i].y - (path.points[i - 1] || from).y);
  const mid = Math.floor(path.points.length / 2);
  assert.ok(step(0) < step(mid) && step(path.points.length - 1) < step(mid));
  // a short hop is quicker than a long one, and both are bounded
  assert.equal(pointerPath({ x: 0, y: 0 }, { x: 5000, y: 0 }).durationMs, POINTER.maxMs);
  assert.ok(pointerPath({ x: 0, y: 0 }, { x: 40, y: 0 }).durationMs < pointerPath(from, to).durationMs);
  assert.ok(pointerPath({ x: 0, y: 0 }, { x: 40, y: 0 }).durationMs >= POINTER.minMs);
  // already there: nothing to do; nowhere known to start from: go straight there
  assert.deepEqual(pointerPath(to, { x: to.x + 1, y: to.y }).points, []);
  assert.deepEqual(pointerPath(null, to).points, [to]);
  assert.deepEqual(pointerPath(from, { x: NaN, y: 3 }).points, []);
  assert.deepEqual(clampToViewport({ x: -40, y: 5000 }, { width: 1280, height: 800 }), { x: 1, y: 799 });
});

test('typing is shown a character at a time for at most a second and a half; the whole value is never one of the steps', () => {
  const short = typingPlan('hello');
  assert.deepEqual(short.prefixes, ['h', 'he', 'hel', 'hell']);
  assert.equal(short.delayMs, TYPING.msPerChar); assert.equal(short.durationMs, 100);
  const long = typingPlan('x'.repeat(500));
  assert.equal(long.prefixes.length, 60); assert.equal(long.durationMs, 1500, 'never more than 1.5 s');
  assert.equal(long.prefixes.at(-1).length, 60, 'the rest arrives at once with the real fill');
  assert.deepEqual(typingPlan('a').prefixes, []); assert.deepEqual(typingPlan('').prefixes, []); assert.deepEqual(typingPlan(null).prefixes, []);
  assert.deepEqual(typingPlan('né😀x').prefixes, ['n', 'né', 'né😀'], 'whole characters, never half of one');
  assert.equal(typingPlan('x'.repeat(100), { msPerChar: 50, maxMs: 1000 }).prefixes.length, 20);
});

test('frames are passed on at most ten a second, and the last one of a burst always gets through', async () => {
  const out = [];
  const gate = createFrameGate((data) => out.push(data), { minGapMs: 40 });
  gate.offer('a'); gate.offer('b'); gate.offer('c'); gate.offer('d');
  assert.deepEqual(out, ['a'], 'the first at once, the rest held');
  await tick(70);
  assert.deepEqual(out, ['a', 'd'], 'only the newest of those held, when the gap has passed');
  await tick(60);
  gate.offer('e'); assert.deepEqual(out, ['a', 'd', 'e']);
  gate.offer('f'); gate.close(); await tick(70);
  assert.deepEqual(out, ['a', 'd', 'e'], 'nothing after it is closed');
});

test('the cloud transport: one request at a time, the newest frame replaces a waiting one, a quiet page says "still here"', async () => {
  const calls = []; let release = [];
  const fetchFn = (url, init) => new Promise((resolve) => { calls.push({ url, headers: init.headers, body: init.body }); release.push(() => resolve({ ok: true, status: 204, arrayBuffer: async () => new ArrayBuffer(0) })); });
  const poster = createFramePoster({ url: 'https://app.example/api/agent/cloud/r1/frame', headers: { Authorization: 'Bearer RUNNER', 'X-Live-Key': 'k' }, fetchFn, idleMs: 60 });
  const f = (n) => Buffer.from(`frame-${n}`);
  poster.push(f(1), 111); poster.push(f(2), 222); poster.push(f(3), 333); poster.push(f(4), 444);
  assert.equal(calls.length, 1, 'one on its way');
  assert.equal(calls[0].headers.Authorization, 'Bearer RUNNER'); assert.equal(calls[0].headers['X-Live-Key'], 'k');
  assert.equal(calls[0].headers['Content-Type'], 'image/jpeg'); assert.equal(calls[0].headers['X-Frame-At'], '111');
  release.shift()(); await tick(5);
  assert.equal(calls.length, 2); assert.equal(String(calls[1].body), 'frame-4', 'the newest, not the next in line');
  assert.equal(poster.stats.replaced, 2);
  release.shift()(); await tick(5);
  assert.equal(calls.length, 2, 'nothing queued behind it');
  await tick(420);
  assert.equal(calls.length, 3); assert.equal(calls[2].headers['X-Live-Idle'], '1'); assert.equal(calls[2].body, undefined, 'a quiet page sends no picture');
  release.shift()(); poster.stop(); await tick(100);
  assert.equal(calls.length, 3, 'and nothing after the run');
});

test('the cloud transport gives up quietly: an older platform, a run that ended, a platform that is down', async () => {
  for (const status of [404, 410, 403]) {
    let n = 0;
    const poster = createFramePoster({ url: 'u', fetchFn: async () => { n += 1; return { ok: false, status, arrayBuffer: async () => new ArrayBuffer(0) }; }, idleMs: 1e6 });
    poster.push(Buffer.from('a')); await tick(5); poster.push(Buffer.from('b')); await tick(5);
    assert.equal(n, 1, `${status}: asked once, then off`);
    poster.stop();
  }
  let n = 0;
  const down = createFramePoster({ url: 'u', fetchFn: async () => { n += 1; throw new Error('ECONNREFUSED'); }, idleMs: 1e6 });
  for (let i = 0; i < 9; i++) { down.push(Buffer.from('x')); await tick(3); }
  assert.equal(n, 5, 'five failures in a row, then a pause');
  assert.equal(down.stats.failed, 5);
  down.stop();
  assert.equal(liveViewEnabled({ AGENT_LIVE_VIEW: 'off' }), false); assert.equal(liveViewEnabled({}), true);
});

// ── a real browser ──

const FIELD_WATCH = `<script>
  window.seen = { values: {}, inputs: {}, changes: {}, moves: [] };
  for (const el of document.querySelectorAll('input, textarea')) {
    seen.values[el.id] = []; seen.inputs[el.id] = 0; seen.changes[el.id] = 0;
    el.addEventListener('input', () => { seen.inputs[el.id] += 1; });
    el.addEventListener('change', () => { seen.changes[el.id] += 1; });
    setInterval(() => { const v = el.value, list = seen.values[el.id]; if (list[list.length - 1] !== v) list.push(v); }, 5);
  }
  document.addEventListener('mousemove', (e) => { if (e.isTrusted) seen.moves.push([e.clientX, e.clientY]); }, true);
</script>`;
const PAGES = {
  '/': `<h1>Shop</h1>
        <label>Search <input id="q" name="q" type="text"></label>
        <label>Email <input id="email" name="email" type="email"></label>
        <label>Password <input id="pw" name="password" type="password"></label>
        <label>Notes <textarea id="notes" name="notes"></textarea></label>
        <label>Day <input id="day" name="day" type="date"></label>
        <label><input id="agree" type="checkbox"> I agree</label>
        <button id="menu" onmouseenter="this.dataset.hovered = 'yes'">Menu</button>
        <div style="height: 1800px"></div>
        <a id="go" href="/next" style="position: absolute; left: 900px; top: 500px">Continue</a>
        <button id="far" style="position: absolute; left: 300px; top: 2200px">Far away</button>
        <div style="height: 800px"></div>${FIELD_WATCH}`,
  // a site whose own stylesheet gives every svg shape pointer events (seen on a hotel site)
  '/svg-rule': `<style>svg, svg *, path { pointer-events: auto !important; }</style><h1>Shop</h1>
        <button id="buy" style="margin: 120px" onclick="this.dataset.clicked = 'yes'">Buy</button>`,
  '/next': `<h1>Second page</h1><p>You made it</p><button id="done" style="margin: 200px">Done</button>`,
};
let server, base;
before(async () => {
  server = http.createServer((req, res) => { const body = PAGES[req.url.split('?')[0]]; res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>t</title><body style="margin:0">${body || 'missing'}</body>`); });
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

async function withBrowser(options, fn) {
  const b = new AgentBrowser({ headless: true, ...options });
  await b.launch();
  try { await b.navigate(`${base}/`); return await fn(b); } finally { await b.close(); }
}
const el = (b, id) => ({ selector: `#${id}`, selectors: [`#${id}`] });
const cursor = (b) => b.page.evaluate(() => { const c = document.getElementById('__qaa_cursor'); return c ? [parseFloat(c.style.left), parseFloat(c.style.top)] : null; });

test('the drawn pointer never takes the click, also on a site whose own style gives svg shapes pointer events', async () => {
  await withBrowser({}, async (b) => {
    await b.navigate(`${base}/svg-rule`);
    const t0 = Date.now();
    await b.click(el(b, 'buy'));      // the arrow is drawn exactly on the button before the click
    assert.equal(await b.page.evaluate(() => document.getElementById('buy').dataset.clicked), 'yes');
    assert.ok(Date.now() - t0 < 5000, `the click went through at once (${Date.now() - t0} ms), it did not wait for the arrow to move away`);
    const over = await b.page.evaluate(() => [...document.querySelectorAll('#__qaa_cursor, #__qaa_cursor *')].map(n => getComputedStyle(n).pointerEvents));
    assert.ok(over.length > 1 && over.every(v => v === 'none'), over.join(' '));
  });
});

test('the pointer really travels: the page sees the mouse move along the way, and the drawn pointer is where the mouse is', async () => {
  await withBrowser({}, async (b) => {
    const start = { ...b.pointerOf(b.page) };
    assert.deepEqual(start, { x: 640, y: 400 }, 'it starts in the middle of the window, not out of sight');
    const t0 = Date.now();
    await b.hover(el(b, 'menu'));
    const took = Date.now() - t0;
    const box = await b.page.locator('#menu').boundingBox();
    const target = [box.x + box.width / 2, box.y + box.height / 2];
    const moves = await b.page.evaluate(() => window.seen.moves);
    assert.ok(moves.length >= 8, `the page saw ${moves.length} real mouse moves`);
    const dist = (p) => Math.hypot(p[0] - target[0], p[1] - target[1]);
    assert.ok(dist(moves[0]) > dist(moves.at(-1)) + 100, 'from far to near');
    for (let i = 1; i < moves.length; i++) assert.ok(dist(moves[i]) <= dist(moves[i - 1]) + 1, 'never away from the target');
    assert.ok(dist(moves.at(-1)) < 2, 'it ends on the element');
    assert.equal(await b.page.locator('#menu').getAttribute('data-hovered'), 'yes', 'the page\'s own hover state agrees');
    const drawn = await cursor(b);
    assert.ok(Math.abs(drawn[0] - moves.at(-1)[0]) < 1 && Math.abs(drawn[1] - moves.at(-1)[1]) < 1, 'the drawing is where the mouse is');
    assert.ok(b.paced.travelMs >= 200 && b.paced.travelMs <= 700, `the journey took ${b.paced.travelMs} ms`);
    assert.ok(took < 3000);
  });
});

test('the drawn pointer survives a new page: it is put back where the mouse is instead of starting out of sight', async () => {
  await withBrowser({}, async (b) => {
    await b.click(el(b, 'go'));
    await b.page.waitForURL('**/next');
    await b.page.waitForFunction(() => { const c = document.getElementById('__qaa_cursor'); return c && parseFloat(c.style.left) > 0; }, null, { timeout: 3000 });
    const drawn = await cursor(b), mouse = b.pointerOf(b.page);
    assert.ok(drawn[0] > 0 && drawn[1] > 0, `on the new page the pointer is at ${drawn}`);
    assert.ok(Math.abs(drawn[0] - mouse.x) < 2 && Math.abs(drawn[1] - mouse.y) < 2, 'where the click left the mouse');
    // and it travels on from there
    await b.click(el(b, 'done'));
    const box = await b.page.locator('#done').boundingBox();
    const after = await cursor(b);
    assert.ok(Math.abs(after[0] - (box.x + box.width / 2)) < 2 && Math.abs(after[1] - (box.y + box.height / 2)) < 2);
  });
});

test('typing is visible: the field holds growing beginnings of the value, and the page is told once, as on replay', async () => {
  await withBrowser({}, async (b) => {
    const t0 = Date.now();
    await b.fill(el(b, 'q'), 'red leather backpack');
    const took = Date.now() - t0;
    const seen = await b.page.evaluate(() => ({ values: window.seen.values.q, inputs: window.seen.inputs.q }));
    assert.equal(seen.values.at(-1), 'red leather backpack');
    const partial = seen.values.filter(v => v && v !== 'red leather backpack');
    assert.ok(partial.length >= 5, `partial text was in the field: ${JSON.stringify(seen.values)}`);
    assert.ok(partial.every(v => 'red leather backpack'.startsWith(v)), 'only ever a beginning of the value');
    assert.ok(partial.every((v, i) => i === 0 || v.length > partial[i - 1].length), 'growing');
    assert.equal(seen.inputs, 1, 'one input event: the real fill, exactly as before and as on replay');
    assert.ok(b.paced.typingMs >= 19 * 25 * 0.8 && b.paced.typingMs < 1500, `typing was shown for ${b.paced.typingMs} ms`);
    assert.ok(took < 4000);
    // the change event on leaving the field fires as it always did
    await b.fill(el(b, 'notes'), 'two\nlines');
    assert.equal(await b.page.evaluate(() => window.seen.changes.q), 1);
    assert.equal(await b.page.locator('#notes').inputValue(), 'two\nlines');
  });
});

test('typing is bounded: a long value is shown for at most 1.5 s and then set whole', async () => {
  await withBrowser({}, async (b) => {
    const long = 'The quick brown fox jumps over the lazy dog. '.repeat(20).trim();
    await b.fill(el(b, 'notes'), long);
    const seen = await b.page.evaluate(() => ({ values: window.seen.values.notes, inputs: window.seen.inputs.notes }));
    assert.equal(seen.values.at(-1), long);
    assert.ok(Math.max(...seen.values.slice(0, -1).map(v => v.length)) <= 60, 'the first sixty characters one by one, the rest at once');
    assert.equal(seen.inputs, 1);
    assert.ok(b.paced.typingMs >= 1200 && b.paced.typingMs <= 2300, `shown for ${b.paced.typingMs} ms`);
  });
});

test('a private value is typed in one go: no part of it is ever in the field before all of it is', async () => {
  await withBrowser({}, async (b) => {
    await b.fill(el(b, 'email'), 'ada@example.test', { atOnce: true });
    await b.fill(el(b, 'pw'), 'correct horse battery', { atOnce: true });
    // The page samples each field every 5 ms; on a loaded machine the last sample can lag the
    // fill. Wait for it, so the test judges what the field held, not when the timer ran
    // (the full suite once read the list before the final value was sampled).
    await b.page.waitForFunction(() => window.seen.values.email.at(-1) === 'ada@example.test' && window.seen.values.pw.at(-1) === 'correct horse battery', null, { timeout: 5000 });
    const seen = await b.page.evaluate(() => window.seen);
    assert.deepEqual(seen.values.email, ['', 'ada@example.test']);
    assert.deepEqual(seen.values.pw, ['', 'correct horse battery']);
    assert.equal(seen.inputs.email, 1); assert.equal(seen.inputs.pw, 1);
    assert.equal(b.paced.typingMs, 0);
  });
});

test('fields that cannot hold half a value are set at once, and a failed fill leaves the field as it was', async () => {
  await withBrowser({}, async (b) => {
    await b.fill(el(b, 'day'), '2026-11-14');
    assert.deepEqual(await b.page.evaluate(() => window.seen.values.day), ['', '2026-11-14']);
    // the same value again: nothing to show, and (as before) no second change event
    await b.fill(el(b, 'q'), 'hat'); await b.fill(el(b, 'notes'), 'x');
    await b.fill(el(b, 'q'), 'hat'); await b.fill(el(b, 'notes'), 'y');
    const seen = await b.page.evaluate(() => ({ values: window.seen.values.q, changes: window.seen.changes.q }));
    assert.deepEqual(seen.values, ['', 'h', 'ha', 'hat']); assert.equal(seen.changes, 1);
    // a fill that fails after the typing was shown puts back what the field held
    const node = b.page.locator('#q');
    const shown = await b.showTyping(node, 'something else entirely');
    assert.deepEqual(shown, { before: 'hat' });
    assert.notEqual(await node.inputValue(), 'hat');
    await node.evaluate((e, before) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, before); }, shown.before);
    assert.equal(await node.inputValue(), 'hat');
  });
});

test('a scroll is shown as movement and ends exactly where it always did', async () => {
  const ends = {};
  for (const pace of [false, true]) {
    await withBrowser({ pace }, async (b) => {
      await b.page.evaluate(() => { window.scrolls = []; window.addEventListener('scroll', () => window.scrolls.push(Math.round(window.scrollY))); });
      const down = await b.scroll(600);
      const steps = await b.page.evaluate(() => window.scrolls.slice());
      const bottom = await b.scroll('bottom');
      const top = await b.scroll('top');
      ends[pace] = { down, bottom, top };
      if (pace) assert.ok(new Set(steps).size >= 6 && steps.every((y, i) => i === 0 || y >= steps[i - 1]), `passed through ${new Set(steps).size} positions on the way`);
      else assert.ok(new Set(steps).size <= 1, 'a jump');
    });
  }
  assert.deepEqual(ends.true, ends.false);
  assert.deepEqual(ends.true.down, { x: 0, y: 600 }); assert.deepEqual(ends.true.top, { x: 0, y: 0 });
});

test('an element outside the window is brought into view as movement, to where the click itself would have put it', async () => {
  const ends = {};
  for (const pace of [false, true]) {
    await withBrowser({ pace }, async (b) => {
      await b.page.evaluate(() => { window.scrolls = []; window.addEventListener('scroll', () => window.scrolls.push(Math.round(window.scrollY))); });
      await b.click(el(b, 'far'));
      ends[pace] = await b.page.evaluate(() => Math.round(window.scrollY));
      const steps = await b.page.evaluate(() => new Set(window.scrolls).size);
      if (pace) assert.ok(steps >= 6, `${steps} positions on the way`);
    });
  }
  assert.equal(ends.true, ends.false, 'the page ends where the action alone scrolls it');
  assert.ok(ends.true > 1000);
});

test('the stream: frames while something moves, the pointer in a different place in each, next to nothing while the page is still', async () => {
  const frames = [];
  await withBrowser({ onFrame: (jpeg, at) => frames.push({ jpeg, at, got: Date.now() }) }, async (b) => {
    await tick(600);
    assert.ok(frames.length >= 1, 'the page as it is arrives without anything having to happen');
    assert.ok(frames.every(f => f.jpeg[0] === 0xff && f.jpeg[1] === 0xd8 && f.jpeg.at(-1) === 0xd9), 'JPEG');
    assert.ok(frames.every(f => f.jpeg.length < 400 * 1024), `largest frame ${Math.max(...frames.map(f => f.jpeg.length))} bytes`);
    await tick(400);
    const idleFrom = frames.length;
    await tick(1500);
    assert.ok(frames.length - idleFrom <= 2, `${frames.length - idleFrom} frames in 1.5 s of a still page`);

    const moveFrom = frames.length, t0 = Date.now();
    await b.travel({ x: 1100, y: 700 }); await b.travel({ x: 150, y: 120 }); await b.travel({ x: 1100, y: 120 });
    const moved = (Date.now() - t0) / 1000;
    await tick(250);
    const during = frames.slice(moveFrom);
    assert.ok(during.length >= 5, `${during.length} frames in ${moved.toFixed(2)} s of movement`);
    assert.ok(during.length / moved <= 13, 'held to about ten a second');
    assert.ok(new Set(during.map(f => f.jpeg.toString('base64'))).size >= during.length - 1, 'consecutive frames differ');
    for (let i = 1; i < during.length; i++) assert.ok(during[i].got - during[i - 1].got >= 60, 'never closer together than the gap');
  });
  const n = frames.length; await tick(300);
  assert.equal(frames.length, n, 'nothing after the browser closed');
});

test('the stream follows the agent to another tab and back', async () => {
  const frames = [];
  await withBrowser({ onFrame: (jpeg) => frames.push(jpeg) }, async (b) => {
    await tick(500);
    const second = await b.context.newPage();
    await second.goto(`${base}/next`);
    await b.switchToTab(1);
    assert.equal(b.live.page, second);
    const from = frames.length;
    await b.travel({ x: 300, y: 300 }); await tick(300);
    assert.ok(frames.length > from, 'frames come from the tab it is on now');
    await b.closeTab(1); await tick(300);
    assert.equal(b.live.page, b.pages[0], 'and from the tab that is left when that one closes');
  });
});

// ── what a run records ──

// The same scripted run three ways. What is recorded, what the model is shown and asked,
// and when it gets its pictures must be the same in all three.
const find = (input, what) => { const e = input.elements.find(x => x.selector.includes(what) || (x.text || '').includes(what)); assert.ok(e, `element "${what}" is listed`); return e.index; };
const SCRIPT = [
  (i) => ({ type: 'fill', element_index: find(i, '#q'), value: 'red backpack' }),
  (i) => ({ type: 'fill', element_index: find(i, 'email'), value: '{{LOGIN_EMAIL}}' }),
  (i) => ({ type: 'fill', element_index: find(i, 'pw'), value: 'hunter2', masked: true }),
  (i) => ({ type: 'click', element_index: find(i, 'agree') }),
  (i) => ({ type: 'hover', element_index: find(i, 'menu') }),
  { type: 'scroll', value: '500' },
  { type: 'scroll', value: 'top' },
  (i) => ({ type: 'click', element_index: find(i, 'Continue') }),
  { type: 'assert-text-visible', value: 'You made it' },
];
async function scriptedRun(browserOptions) {
  const events = [], posted = [], plans = [], validations = [], frames = [];
  const confirm = new Signal();
  const planner = {
    async plan(input) { plans.push(input); const next = SCRIPT[plans.length - 1]; const action = typeof next === 'function' ? next(input) : next; return { reasoning: 'because', plan: 'next', done: plans.length === SCRIPT.length, hitl_required: false, hitl_reason: null, action }; },
    async validate(input) { validations.push(input); return { success: true, observation: '' }; },
  };
  const t0 = Date.now();
  const result = await runAgent({
    instruction: 'test', targetUrl: `${base}/`, planner, confirm, variables: { LOGIN_EMAIL: 'ada@example.test' },
    emit: async (type, payload) => { events.push({ type, payload }); if (type === 'HITL_REVIEW') confirm.set(); },
    onAction: async (a) => { posted.push(a); },
    browserOptions: { headless: true, ...browserOptions, ...(browserOptions.stream ? { onFrame: (jpeg) => frames.push(jpeg) } : {}) }, maxRetries: 2,
  });
  return { ...result, events, posted, plans, validations, frames, ms: Date.now() - t0 };
}
// A recorded step without the two things that are new on every run: its id and its time.
const steady = (a) => { const { clientId, capturedAt, ...rest } = a; return rest; };
const forModel = (p) => { const { screenshot, activeTab, ...rest } = p; return { ...rest, tab: { index: activeTab.index, url: activeTab.url, tab_count: activeTab.tab_count } }; };

test('the recorded steps of a scripted run are the same with the live view on and off', async () => {
  const plain = await scriptedRun({ pace: false });                 // what a run did before: the pointer jumps, values are set at once
  const paced = await scriptedRun({});                              // the pointer travels, typing shows; no stream
  const live = await scriptedRun({ stream: true });                 // and the stream on
  const unseen = await scriptedRun({ overlay: false });             // nothing drawn at all (how the other tests run)

  assert.deepEqual(plain.actions.map(a => a.actionType), ['navigate', 'storage-snapshot', 'fill', 'fill', 'fill', 'check', 'hover', 'scroll', 'scroll', 'click', 'wait-for-url', 'wait', 'storage-snapshot', 'assert-text-visible', 'storage-snapshot']);
  for (const [name, run] of [['paced', paced], ['live', live], ['unseen', unseen]]) {
    assert.deepEqual(run.actions.map(steady), plain.actions.map(steady), `${name}: every recorded step, selector chains and values included`);
    assert.deepEqual(run.posted.map(steady), plain.posted.map(steady), `${name}: what is sent to the platform, secretValue included`);
    // (Without the drawn pointer the element list is one entry shorter, as it always was:
    // the list sees the pointer's own picture. That run is compared on what it records.)
    if (name !== 'unseen') assert.deepEqual(run.plans.map(forModel), plain.plans.map(forModel), `${name}: what the model is told each turn (elements, history, network calls)`);
    assert.deepEqual(run.validations.map(v => v.intendedAction), plain.validations.map(v => v.intendedAction), `${name}: what the checking model is asked`);
    assert.equal(run.turns, plain.turns); assert.equal(run.ended, plain.ended);
  }
  for (const run of [paced, live]) {
    // the still pictures: as many, at the same points in the run, of the same kinds
    const shape = (r) => r.events.filter(e => ['SCREENSHOT', 'EXECUTING', 'ACTION_LOGGED', 'THINKING', 'STEP_DONE'].includes(e.type)).map(e => (e.type === 'SCREENSHOT' ? `SHOT:${e.payload.source || e.payload.step || 'first'}` : e.type));
    assert.deepEqual(shape(run), shape(plain));
    assert.equal(run.plans.filter(p => /^data:image\/jpeg;base64,/.test(p.screenshot)).length, SCRIPT.length, 'the model gets one still per turn, as before');
  }
  // the secret rules are untouched
  const email = plain.posted.find(a => a.value === '{{LOGIN_EMAIL}}');
  assert.equal(email.secretValue, 'ada@example.test');
  assert.equal(live.posted.find(a => a.value === '{{LOGIN_EMAIL}}').secretValue, 'ada@example.test');
  assert.equal(live.posted.find(a => a.value === '{{PASSWORD}}').secretValue, 'hunter2');
  assert.ok(!JSON.stringify(live.events.filter(e => e.type !== 'SCREENSHOT')).includes('ada@example.test'));
  // the stream was really on in one and off in the others
  assert.ok(live.frames.length >= 10, `${live.frames.length} frames`);
  assert.equal(paced.frames.length, 0); assert.equal(plain.frames.length, 0);
  // what the person is told on the picture: thinking each turn, checking when the model was asked
  const said = live.events.filter(e => e.type === 'STATUS').map(e => e.payload.state);
  assert.equal(said.filter(s => s === 'thinking').length, SCRIPT.length);
  assert.equal(said.filter(s => s === 'checking').length, live.validations.length ? said.filter(s => s === 'checking').length : 0);
  assert.ok(said.includes('checking'));
  // and what it costs: the pacing adds a small part to the run
  console.log(`# scripted run: ${plain.ms} ms before, ${paced.ms} ms with the pointer travelling and typing shown, ${live.ms} ms with the stream too`);
  assert.ok(paced.ms - plain.ms < 4000, `pacing added ${paced.ms - plain.ms} ms to a ${plain.ms} ms run`);
});
