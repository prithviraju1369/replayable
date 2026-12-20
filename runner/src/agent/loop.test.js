// The agent loop against a real (headless) browser and small local pages. The planner is
// scripted: each test says what the "model" answers turn by turn, by element text.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runAgent, Signal, webAddress, scrubber, cleanElements, normalise, figmaNodeId, figmaFileKey, classifyFailure, classifyError, failureMessage, historyForPlanner, calendar, resolveElement } from './loop.js';

const PAGES = {
  '/': `<h1>Shop</h1><a id="go" href="/next">Continue</a>
        <label>Email <input id="email" name="email" type="email"></label>
        <label>Password <input id="pw" name="password" type="password"></label>
        <label><input id="agree" type="checkbox"> I agree</label>
        <button id="hello" onclick="alert('Saved!')">Say hello</button>
        <button id="load" onclick="fetch('/api/orders/42').then(r => r.text()).then(t => document.getElementById('out').textContent = t)">Load order</button>
        <button id="dead">Does nothing</button>
        <p id="out"></p>`,
  '/next': `<h1>Second page</h1><p>You made it</p>`,
  '/login': `<h1>Sign in</h1><input id="user" name="user"><input id="pass" name="pass" type="password">
        <button id="in" onclick="if (document.getElementById('pass').value === 'hunter2-secret') { sessionStorage.setItem('who', document.getElementById('user').value); location.href = '/account'; } else document.getElementById('err').textContent = 'Wrong password'">Sign in</button><p id="err"></p>`,
  '/account': `<h1>Account</h1><p id="who"></p><a id="orders" href="/next">Orders</a>
        <script>document.getElementById('who').textContent = 'Signed in as ' + (sessionStorage.getItem('who') || 'nobody')</script>`,
};
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    if (req.url.startsWith('/api/orders/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"order":42}'); }
    const body = PAGES[req.url.split('?')[0]];
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>t</title><body>${body || 'missing'}</body>`);
  });
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

// A planner that answers from a script. `turns` entries are functions (input) → action
// (or a plain action); `find` picks an element index by text or selector.
const find = (input, what) => { const e = input.elements.find(x => x.selector.includes(what) || (x.text || '').includes(what)); assert.ok(e, `element "${what}" is listed`); return e.index; };
function scripted(turns, { validate = async () => ({ success: true, observation: '' }) } = {}) {
  const seen = [];
  return {
    seen, validations: [],
    async plan(input) {
      seen.push(input);
      const next = turns[seen.length - 1];
      const answer = typeof next === 'function' ? next(input) : next;
      const last = seen.length === turns.length;
      return { reasoning: 'because', plan: 'next', done: last, hitl_required: false, hitl_reason: null, ...(answer.action ? answer : { action: answer }) };
    },
    async validate(input) { this.validations.push(input); return validate(input); },
  };
}
async function go(turns, extra = {}) {
  const events = [], posted = [];
  const confirm = new Signal(), reject = new Signal(), resume = new Signal(), stop = new Signal();
  const planner = extra.planner || scripted(turns, extra);
  const emit = async (type, payload) => {
    events.push({ type, payload });
    if (type === 'HITL_REVIEW') (extra.discard ? reject : confirm).set();
    if (type === 'HITL_MID') (extra.onPause || (() => resume.set()))({ resume, stop, payload });
  };
  const result = await runAgent({ instruction: 'test', targetUrl: `${base}/`, planner, emit, resume, confirm, reject, stop, onAction: async (a) => { posted.push(a); },
    browserOptions: { headless: true, overlay: false }, maxRetries: 2, ...(extra.run || {}) });
  return { ...result, events, posted, planner, types: result.actions.map(a => a.actionType) };
}

test('pure helpers', () => {
  assert.deepEqual(normalise({ type: 'click' }, { tag: 'input', type: 'checkbox', checked: false }), { type: 'check', value: 'true' });
  assert.deepEqual(normalise({ type: 'click' }, { tag: 'input', type: 'checkbox', checked: true }), { type: 'check', value: 'false' });
  assert.deepEqual(normalise({ type: 'check', value: 'false' }, { tag: 'input', type: 'radio' }), { type: 'check', value: 'true' });
  assert.deepEqual(normalise({ type: 'check', value: 'true' }, { tag: 'button' }), { type: 'click', value: null });
  assert.equal(figmaNodeId('12-345'), '12:345');
  assert.equal(figmaNodeId('https://www.figma.com/design/abc/File?node-id=12-345&t=x'), '12:345');
  assert.equal(figmaNodeId('https://www.figma.com/design/abc/File'), null);
  // The file a link names; an id alone names none.
  assert.equal(figmaFileKey('https://www.figma.com/design/abc123XYZ/File?node-id=12-345&t=x'), 'abc123XYZ');
  assert.equal(figmaFileKey('https://www.figma.com/file/abc123XYZ/File'), 'abc123XYZ');
  assert.equal(figmaFileKey('https://www.figma.com/design/abc123XYZ/branch/br4nch/File?node-id=1-2'), 'br4nch');
  assert.equal(figmaFileKey('12:345'), null);
  assert.equal(classifyFailure('A reCAPTCHA is shown'), 'captcha_mfa');
  assert.equal(classifyFailure('button not found'), 'element_not_found');
  assert.equal(classifyFailure('nothing changed'), 'unexpected_state');
  assert.equal(resolveElement('1', [{ a: 1 }, { a: 2 }]).a, 2);
  assert.equal(resolveElement(5, [{}]), null); assert.equal(resolveElement(null, [{}]), null);
  assert.deepEqual(calendar(new Date(2026, 10, 13)), { today: '2026-11-13', next_weekend_checkin: 'Friday, November 20, 2026', next_weekend_checkout: 'Sunday, November 22, 2026' });
  const h = historyForPlanner([{ sequence: 2, actionType: 'storage-snapshot', url: 'u', value: '{"cookies":[{"value":"SESSION-SECRET"}]}', locatorValues: [] }, { sequence: 3, actionType: 'fill', url: 'u', value: '{{PASSWORD}}', locatorValues: ['#pw', '//x'] }]);
  assert.ok(!JSON.stringify(h).includes('SESSION-SECRET'));
  assert.deepEqual(h[1], { sequence: 3, actionType: 'fill', url: 'u', selector: '#pw', value: '{{PASSWORD}}' });
});

test('a run starts with navigate and a storage snapshot, and a click that loads a page records wait-for-url', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Continue') }), { type: 'assert-text-visible', value: 'You made it' }]);
  assert.equal(r.saved, true); assert.equal(r.ended, 'done'); assert.equal(r.turns, 2);
  assert.deepEqual(r.types, ['navigate', 'storage-snapshot', 'click', 'wait-for-url', 'wait', 'storage-snapshot', 'assert-text-visible', 'storage-snapshot']);
  assert.deepEqual(r.actions.map(a => a.sequence), [1, 2, 3, 4, 5, 6, 7, 8]);
  const [nav, , click, waitUrl, wait] = r.actions;
  assert.equal(nav.url, `${base}/`); assert.equal(nav.value, null);
  assert.equal(click.url, `${base}/`, 'a step is recorded on the page it happened on');
  assert.ok(click.locatorValues.length >= 1 && click.locatorValues.length <= 7); assert.equal(click.inputType, 'link');
  assert.equal(waitUrl.value, '/next'); assert.equal(waitUrl.url, `${base}/next`); assert.equal(wait.value, '2000');
  assert.ok(r.actions.every((a, i) => i === 0 || a.capturedAt >= r.actions[i - 1].capturedAt), 'capture times never go back');
  assert.equal(new Set(r.actions.map(a => a.clientId)).size, r.actions.length);
  assert.equal(r.planner.validations.length, 0, 'a changed address needs no second opinion');
  assert.deepEqual(r.events.filter(e => ['RUN_STARTED', 'HITL_REVIEW'].includes(e.type)).map(e => e.type), ['RUN_STARTED', 'HITL_REVIEW']);
});

test('a password is typed but never kept: the step holds a placeholder, the secret rides once to the platform', async () => {
  const r = await go([(i) => { const e = i.elements.find(x => x.selector.includes('pw')); assert.equal(e.secret_name, 'PASSWORD'); return { type: 'fill', element_index: e.index, value: 'hunter2', masked: true }; }]);
  const fill = r.actions.find(a => a.actionType === 'fill');
  assert.equal(fill.value, '{{PASSWORD}}'); assert.equal(fill.inputType, 'password');
  assert.ok(!('secretValue' in fill));
  assert.equal(r.posted.find(a => a.actionType === 'fill').secretValue, 'hunter2');
  const shown = JSON.stringify(r.events.filter(e => e.type !== 'SCREENSHOT' && e.type !== 'HITL_MID'));
  assert.ok(!shown.includes('hunter2'), 'no event carries the secret');
  assert.ok(!JSON.stringify(r.planner.validations.map(v => v.intendedAction)).includes('hunter2'), 'the validator never sees it');
  assert.equal(r.events.find(e => e.type === 'EXECUTING').payload.value, '[MASKED]');
});

test('a value given by name is typed for real, recorded as {{NAME}}, and never shown to the model', async () => {
  const r = await go([(i) => { assert.deepEqual(i.variables, ['LOGIN_EMAIL']); return { type: 'fill', element_index: find(i, 'email'), value: '{{LOGIN_EMAIL}}' }; },
    (i) => ({ type: 'assert-element-visible', element_index: find(i, 'email') })], { run: { variables: { LOGIN_EMAIL: 'ada@example.test' } } });
  const fill = r.actions.find(a => a.actionType === 'fill');
  assert.equal(fill.value, '{{LOGIN_EMAIL}}');
  assert.equal(r.posted.find(a => a.actionType === 'fill').secretValue, 'ada@example.test');
  assert.equal(r.actions.find(a => a.actionType === 'assert-element-visible').value, null, 'a check on that field keeps nothing read back from it');
  assert.ok(!JSON.stringify([r.actions, r.events.filter(e => e.type !== 'SCREENSHOT')]).includes('ada@example.test'), 'the value is in no recorded step and no event');
  assert.ok(!JSON.stringify(r.planner.seen.map(s => ({ ...s, screenshot: '' }))).includes('ada@example.test'));
});

test('a name nobody supplied pauses the run instead of typing the placeholder', async () => {
  const pauses = [];
  const r = await go([(i) => ({ type: 'fill', element_index: find(i, 'email'), value: '{{MISSING}}' }), { type: 'wait', value: '10' }], { onPause: ({ resume, payload }) => { pauses.push(payload); resume.set(); } });
  assert.equal(pauses.length, 1); assert.match(pauses[0].reason, /\{\{MISSING\}\}/); assert.equal(pauses[0].kind, 'blocked');
  assert.ok(!r.types.includes('fill'));
});

test('a click on a checkbox is recorded as check with the state it ended in', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'agree') })]);
  const check = r.actions.find(a => a.actionType === 'check');
  assert.equal(check.value, 'true'); assert.equal(check.inputType, 'checkbox');
});

test('a native dialog the step opened is answered and recorded right after it', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Say hello') })]);
  const i = r.types.indexOf('click');
  assert.equal(r.types[i + 1], 'dialog');
  assert.deepEqual(JSON.parse(r.actions[i + 1].value), { type: 'alert', accepted: true, promptText: null, message: 'Saved!' });
});

test('a network check is recorded for a call the page made, anchored to the step that caused it', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Load order') }), { type: 'wait', value: '300' },
    (i) => { const c = i.networkCalls.find(x => x.url_pattern.includes('/api/orders')); assert.ok(c, 'the call is shown to the planner'); assert.equal(c.url_pattern, '*/api/orders/**'); return { type: 'assert-network-request', request_index: c.index }; },
    { type: 'assert-network-not-called', value: '*/api/payments*' }]);
  const click = r.actions.find(a => a.actionType === 'click');
  const check = r.actions.find(a => a.actionType === 'assert-network-request');
  const spec = JSON.parse(check.value);
  assert.deepEqual(spec, { urlPattern: '*/api/orders/**', method: 'GET', anchorStep: click.sequence, checks: [{ field: 'status', op: 'equals', value: '200' }] });
  assert.equal(check.capturedAt, click.capturedAt + 1, 'stamped just after its trigger');
  assert.deepEqual(JSON.parse(r.actions.find(a => a.actionType === 'assert-network-not-called').value), { urlPattern: '*/api/payments*', method: null, anchorStep: click.sequence });
});

test('a check that is not true now is not recorded: the run pauses and the operator decides', async () => {
  const pauses = [];
  const r = await go([{ type: 'assert-text-visible', value: 'Order shipped' }, { type: 'assert-url-contains', value: '/nowhere' }, { type: 'assert-text-not-visible', value: 'Order shipped' }],
    { onPause: ({ resume, payload }) => { pauses.push(payload); resume.set(); } });
  assert.deepEqual(pauses.map(p => p.kind), ['check', 'check']);
  assert.match(pauses[0].reason, /^The text “Order shipped” was not on the page \(waited 10 s\)$/, "the replay engine's own sentence");
  assert.deepEqual(r.types.filter(t => t.startsWith('assert-')), ['assert-text-not-visible']);
});

test('a step the validator says did nothing pauses the run and records nothing', async () => {
  const pauses = [];
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Does nothing') }), { type: 'wait', value: '10' }],
    { validate: async (v) => ({ success: v.intendedAction.type !== 'click', observation: 'the page is identical' }), onPause: ({ resume, payload }) => { pauses.push(payload); resume.set(); } });
  assert.equal(pauses.length, 1); assert.equal(pauses[0].kind, 'step_failed');
  assert.match(pauses[0].reason, /^The action did not have the effect the agent expected\. What the agent saw afterwards: the page is identical\.$/, 'what the validator saw is shown, not thrown away');
  assert.ok(!r.types.includes('click'));
  assert.equal(r.planner.validations.filter(v => v.intendedAction.type === 'click').length, 2, 'asked as often as allowed, no more');
});

test('stop ends the run at the next turn and still goes to review; discard saves nothing', async () => {
  const r = await go([{ type: 'wait', value: '10' }, { type: 'wait', value: '10' }, { type: 'wait', value: '10' }],
    { discard: true, planner: (() => { const p = scripted([{ type: 'wait', value: '10' }, { type: 'wait', value: '10' }, { type: 'wait', value: '10' }]); return p; })(), run: {} });
  assert.equal(r.saved, false);
  const stop = new Signal(); let turns = 0;
  const events = [];
  const confirm = new Signal();
  const res = await runAgent({ instruction: 'x', targetUrl: `${base}/`, stop, confirm, browserOptions: { headless: true, overlay: false },
    planner: { plan: async () => { turns += 1; stop.set(); return { reasoning: '', plan: '', action: { type: 'wait', value: '10' }, done: false }; }, validate: async () => ({ success: true }) },
    emit: async (type, payload) => { events.push(type); if (type === 'HITL_REVIEW') { assert.equal(payload.summary.ended, 'stopped'); confirm.set(); } } });
  assert.equal(turns, 1); assert.equal(res.ended, 'stopped'); assert.equal(res.saved, true);
});

test('the step limit ends the run; the planner sees operator notes and no stored values', async () => {
  const notes = ['use the blue button'];
  const r = await go([{ type: 'wait', value: '10' }, { type: 'wait', value: '10' }, { type: 'wait', value: '10' }], { run: { maxSteps: 2, notes } });
  assert.equal(r.ended, 'step_limit'); assert.equal(r.turns, 2);
  assert.deepEqual(r.planner.seen[0].operatorNotes, notes);
  assert.ok(r.planner.seen[1].history.every(h => h.actionType !== 'storage-snapshot' || !('value' in h)));
  assert.match(r.planner.seen[0].screenshot, /^data:image\/jpeg;base64,/);
});

test('the agent opens web pages only, whatever the model asks for', async () => {
  assert.equal(webAddress(' https://shop.example/a?b=1 '), 'https://shop.example/a?b=1');
  assert.equal(webAddress('http://192.168.1.20:8080/'), 'http://192.168.1.20:8080/', "the person's own network is allowed");
  for (const bad of ['file:///etc/passwd', 'chrome://settings', 'javascript:alert(1)', 'data:text/html,<h1>x</h1>', 'shop.example', '']) assert.throws(() => webAddress(bad), /web/);
  const pauses = [];
  const r = await go([{ type: 'navigate', value: 'file:///etc/passwd' }, { type: 'wait', value: '10' }], { onPause: ({ resume, payload }) => { pauses.push(payload); resume.set(); } });
  assert.equal(pauses.length, 1); assert.equal(pauses[0].kind, 'step_failed');
  assert.match(pauses[0].reason, /^The agent could not carry out the step\. The browser reported: .*web/, 'the real error, not "could not find the element"');
  assert.deepEqual(r.types.filter(t => t === 'navigate').length, 1, 'only the opening navigation was recorded');
  await assert.rejects(runAgent({ instruction: 'x', targetUrl: 'file:///etc/passwd', planner: {}, browserOptions: { headless: true, overlay: false } }), /web pages/);
});

test('a pause for a failed step says the sentence, the real error and what the validator saw', () => {
  assert.equal(failureMessage({ failure: 'element_not_found', error: 'locator.click: Timeout 5000ms exceeded.\n  at stack line', observation: '' }), 'The agent could not find or use the element it chose. The browser reported: locator.click: Timeout 5000ms exceeded.');
  assert.equal(failureMessage({ failure: 'unexpected_state', observation: 'A red banner says "Card declined"' }), 'The action did not have the effect the agent expected. What the agent saw afterwards: A red banner says "Card declined".');
  assert.equal(failureMessage({ failure: 'captcha_mfa', error: 'e', observation: 'o' }), 'The page is asking for a captcha or a sign-in code. The browser reported: e. What the agent saw afterwards: o.');
  assert.equal(failureMessage({ failure: 'made-up' }), 'The action did not have the effect the agent expected.');
  // Private values are replaced, and a long text is cut.
  const scrub = scrubber({ LOGIN_PASSWORD: 'hunter2-long' });
  assert.match(failureMessage({ failure: 'action_failed', error: 'could not type hunter2-long', observation: 'the field shows hunter2-long' }, scrub), /could not type \{\{LOGIN_PASSWORD\}\}\. What the agent saw afterwards: the field shows \{\{LOGIN_PASSWORD\}\}\.$/);
  assert.ok(failureMessage({ failure: 'action_failed', error: 'x'.repeat(2000) }).length < 400);
  assert.equal(classifyError('Element not found within 15000ms'), 'element_not_found');
  assert.equal(classifyError('locator.fill: Timeout 5000ms exceeded'), 'element_not_found');
  assert.equal(classifyError('The agent only opens web pages (http or https)'), 'action_failed');
  assert.equal(classifyError('Please verify you are human'), 'captcha_mfa');
  assert.equal(classifyError(''), 'action_failed');
});

test('a private value never survives in text that is kept or shown', () => {
  const scrub = scrubber({ LOGIN_EMAIL: 'ada@example.test', LOGIN_PASSWORD: 'hunter2-long', PIN: '12' });
  assert.equal(scrub('Signed in as ada@example.test (hunter2-long)'), 'Signed in as {{LOGIN_EMAIL}} ({{LOGIN_PASSWORD}})');
  assert.equal(scrub('room 12'), 'room 12', 'a value too short to be told from ordinary text is left alone');
  assert.equal(scrub(null), null); assert.equal(scrubber({})('x'), 'x');
});

test('a selector that spells out a private value is dropped; the element keeps its place and its other selectors', () => {
  const scrub = scrubber({ LOGIN_EMAIL: 'ada@example.test' });
  const out = cleanElements([
    { index: 0, tag: 'a', text: 'Signed in as ada@example.test', selector: 'text="Signed in as ada@example.test"', selectors: ['text="Signed in as ada@example.test"', '#account', '//header//a[2]'] },
    { index: 1, tag: 'button', text: 'Save', selector: '#save', selectors: ['#save'] },
    { index: 2, tag: 'span', text: 'ada@example.test', selector: "//span[.='ada@example.test']", selectors: ["//span[.='ada@example.test']"] },
  ], scrub);
  assert.deepEqual(out.map(e => e.index), [0, 1, 2]);
  assert.equal(out[0].text, 'Signed in as {{LOGIN_EMAIL}}'); assert.deepEqual(out[0].selectors, ['#account', '//header//a[2]']); assert.equal(out[0].selector, '#account');
  assert.deepEqual(out[1], { index: 1, tag: 'button', text: 'Save', selector: '#save', selectors: ['#save'] });
  // escaped, upper-cased and cut-short forms count too; so do the element's other texts
  assert.equal(scrub.mentions('#user-ada\\@example\\.test'), true); assert.equal(scrub.mentions('[title="ADA@EXAMPLE.TEST"]'), true);
  assert.equal(scrub.mentions('text="ada@exam"'), true); assert.equal(scrub.mentions('#save'), false);
  const [el] = cleanElements([{ index: 0, tag: 'input', text: 'Email', id: 'f', name: 'ada@example.test', aria_label: 'Account ada@example.test', placeholder: 'x', checked: false, selector: '#f', selectors: ['#f', '[name="ada\\@example\\.test"]'] }], scrub);
  assert.deepEqual(el, { index: 0, tag: 'input', text: 'Email', id: 'f', name: '{{LOGIN_EMAIL}}', aria_label: 'Account {{LOGIN_EMAIL}}', placeholder: 'x', checked: false, selector: '#f', selectors: ['#f'] });
  assert.equal(out[2].selector, null, 'an element only its private text can name cannot be acted on');
  assert.ok(!JSON.stringify(out).includes('ada@example.test'));
});

test('Stop is obeyed at once, even while the model is still thinking, and the cut turn records nothing', async () => {
  const stop = new Signal(), confirm = new Signal(); const events = []; let plans = 0;
  const t0 = Date.now();
  const planner = {
    plan: async () => { plans += 1; if (plans === 1) return { reasoning: '', plan: '', action: { type: 'wait', value: '10' }, done: false };
      await new Promise(r => setTimeout(r, 4000));                        // a model that takes its time
      return { reasoning: '', plan: '', action: { type: 'navigate', value: 'https://example.com/late' }, done: false }; },
    validate: async () => ({ success: true }),
  };
  const res = await runAgent({ instruction: 'x', targetUrl: `${base}/`, planner, stop, confirm, browserOptions: { headless: true, overlay: false },
    emit: async (type, payload) => { events.push(type); if (type === 'THINKING' && payload.step === 1) setTimeout(() => stop.set(), 600); if (type === 'HITL_REVIEW') confirm.set(); } });
  assert.ok(Date.now() - t0 < 3500, `ended ${Date.now() - t0} ms after starting, without waiting for the model`);
  assert.equal(res.ended, 'stopped'); assert.equal(res.saved, true);
  assert.deepEqual(res.actions.map(a => a.actionType), ['navigate', 'storage-snapshot', 'wait', 'storage-snapshot'], 'the first turn stays, the cut one adds nothing, the closing snapshot is there');
  assert.ok(events.includes('HITL_REVIEW'));
});

test('after Stop, the turn still waiting for the model neither acts on the page nor shows anything while the review is open', async () => {
  const stop = new Signal(), confirm = new Signal(); const after = []; let plans = 0, reviewing = false, lateUrl = null;
  const planner = {
    plan: async () => { plans += 1; if (plans === 1) return { reasoning: '', plan: '', action: { type: 'wait', value: '10' }, done: false };
      await new Promise(r => setTimeout(r, 1500));                        // answers after Stop, while the review is open
      return { reasoning: 'late', plan: '', action: { type: 'navigate', value: `${base}/late-after-stop` }, done: false }; },
    validate: async () => ({ success: true }),
  };
  const res = await runAgent({ instruction: 'x', targetUrl: `${base}/`, planner, stop, confirm, browserOptions: { headless: true, overlay: false },
    emit: async (type, payload) => {
      if (reviewing) after.push(type);
      if (type === 'SCREENSHOT' && /late-after-stop/.test(String(payload?.url || ''))) lateUrl = payload.url;
      if (type === 'THINKING' && payload.step === 1) setTimeout(() => stop.set(), 300);
      if (type === 'HITL_REVIEW') { reviewing = true; setTimeout(() => confirm.set(), 3000); }      // the person looks at the review for a while
    } });
  assert.equal(res.ended, 'stopped');
  assert.deepEqual(after.filter(t => ['THINKING', 'SCREENSHOT', 'STATUS'].includes(t)), [], `nothing more is shown after Stop: ${after.join(', ')}`);
  assert.equal(lateUrl, null, 'the late answer was not carried out on the page');
  assert.ok(!res.actions.some(a => /late-after-stop/.test(a.url || a.value || '')), 'nor recorded');
});

// "Start after a test": what the platform hands over (services/agentStartAfterService.js forRun).
const preStep = (sequence, action_type, extra = {}) => ({ id: `pre-${sequence}`, sequence, action_type, url: `${base}/login`, value: null, input_type: null, locator_type: 'css', ...extra });
const signIn = (over = {}) => ({
  sessionId: '11111111-2222-4333-8444-555555555555', title: 'Sign in',
  steps: [
    preStep(1, 'navigate', { locator_type: null }),
    preStep(2, 'fill', { locator_value_1: '#user', value: 'ann', input_type: 'text' }),
    preStep(3, 'fill', { locator_value_1: '#pass', value: '{{LOGIN_PASSWORD}}', input_type: 'password' }),
    preStep(4, 'click', { locator_value_1: '#in' }),
    preStep(5, 'assert-text-visible', { url: `${base}/account`, locator_type: null, value: 'Signed in as ann' }),
  ],
  variables: { LOGIN_PASSWORD: 'hunter2-secret' }, privateNames: ['LOGIN_PASSWORD'], ...over,
});

test('start after a test: its steps run first, the recording keeps ONE step for it and only what the assistant did after', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Orders') }), { type: 'assert-text-visible', value: 'You made it' }],
    { run: { targetUrl: null, startAfter: signIn() } });
  assert.equal(r.saved, true); assert.equal(r.ended, 'done');
  assert.deepEqual(r.types, ['run-test', 'storage-snapshot', 'click', 'wait-for-url', 'wait', 'storage-snapshot', 'assert-text-visible', 'storage-snapshot'], 'no step of Sign in is copied, and nothing opens an address');
  const [first, , click] = r.actions;
  assert.deepEqual(JSON.parse(first.value), { sessionId: '11111111-2222-4333-8444-555555555555', title: 'Sign in' });
  assert.equal(first.sequence, 1); assert.equal(first.url, null);
  assert.equal(click.url, `${base}/account`, 'the assistant went on from the page Sign in ended on');
  // The person watching is told, step by step.
  const told = r.events.filter(e => e.type.startsWith('PRETEST_')).map(e => e.type);
  assert.deepEqual(told, ['PRETEST_STARTED', ...Array(5).fill('PRETEST_STEP'), 'PRETEST_DONE']);
  assert.deepEqual(r.events.filter(e => e.type === 'PRETEST_STEP').map(e => [e.payload.n, e.payload.of, e.payload.status]), [1, 2, 3, 4, 5].map(n => [n, 5, 'passed']));
  assert.equal(r.events.find(e => e.type === 'PRETEST_DONE').payload.url, `${base}/account`);
  assert.equal(r.events.find(e => e.type === 'RUN_STARTED').payload.start_after, 'Sign in');
  // The model: told the first part is done and not to do it again; the signed-in page is what it sees.
  const seen = r.planner.seen[0];
  assert.match(seen.instruction, /^test\n\n\[Already done in this browser before you started: the 5 steps of the existing test "Sign in"/);
  assert.match(seen.instruction, /Do NOT do those steps again/);
  assert.ok(seen.elements.some(e => (e.text || '').includes('Orders')));
  assert.match(JSON.stringify(seen.history), /already done before you started: the steps of the test \\"Sign in\\"/);
  // Its saved password was typed by the replay and is nowhere in what the model or the person got.
  assert.ok(!JSON.stringify(r.planner.seen).includes('hunter2-secret'));
  assert.ok(!JSON.stringify(r.events).includes('hunter2-secret'));
  assert.ok(!JSON.stringify(r.posted).includes('hunter2-secret'));
});

test('start after a test that does not get through: the run ends before anything is recorded, with the step and the reason', async () => {
  const events = [];
  const stop = new Signal(), confirm = new Signal(), reject = new Signal(), resume = new Signal();
  const posted = [];
  let plans = 0;
  await assert.rejects(runAgent({
    instruction: 'test', targetUrl: null, startAfter: signIn({ variables: { LOGIN_PASSWORD: 'wrong-pass-1' } }),
    planner: { plan: async () => { plans += 1; return { reasoning: '', plan: '', action: { type: 'wait', value: '10' }, done: true }; }, validate: async () => ({ success: true }) },
    emit: async (type, payload) => { events.push({ type, payload }); }, resume, confirm, reject, stop, onAction: async (a) => { posted.push(a); },
    browserOptions: { headless: true, overlay: false }, maxRetries: 1,
  }), (err) => {
    assert.match(err.message, /^The test “Sign in” did not get through, so nothing was recorded: its check at step 5 was not true/);
    assert.match(err.message, /Run that test on its own to see why, or choose another start\.$/);
    assert.ok(!err.message.includes('wrong-pass-1'));
    return true;
  });
  assert.equal(plans, 0, 'the model is never asked');
  assert.deepEqual(posted, [], 'nothing was recorded');
  assert.ok(!events.some(e => e.type === 'PRETEST_DONE'));
});

test('start after a test: the recording replays from a clean browser with that test\'s steps in the place of its one step', async () => {
  const r = await go([(i) => ({ type: 'click', element_index: find(i, 'Orders') }), { type: 'assert-text-visible', value: 'You made it' }],
    { run: { targetUrl: null, startAfter: signIn() } });
  const { replaySteps } = await import('./replay.js');
  const { chromium } = await import('playwright');
  const browser = await chromium.launch({ headless: true });
  try {
    const pre = signIn();
    const parts = [];
    const expand = { [r.actions[0].clientId]: { title: pre.title, steps: pre.steps, variables: pre.variables } };
    const out = await replaySteps(r.actions, { browser, variables: {}, keep: false, expand, onPart: (p) => { parts.push(p.k); } });
    assert.deepEqual(parts, [1, 2, 3, 4, 5]);
    const mine = out.results.filter(x => x.clientId === r.actions[0].clientId);
    assert.deepEqual(mine.map(x => x.status), ['passed'], 'one verdict for the one step');
    assert.deepEqual(out.results.filter(x => x.status === 'failed'), []);
    // Without the test's steps the same recording cannot start: nothing opens a page.
    const bare = await replaySteps(r.actions, { browser, variables: pre.variables, keep: false });
    assert.ok(bare.results.some(x => x.status === 'failed'));
    // That test's saved password is for ITS steps only: a step of the run itself that names it is
    // not given it (it fails as a name nobody supplied), and the value is typed nowhere else.
    const own = { ...r.actions[2], clientId: 'sneak', actionType: 'fill', value: '{{LOGIN_PASSWORD}}', locatorType: 'css', locatorValues: ['#orders'], capturedAt: r.actions[1].capturedAt + 1, arrivalIndex: 99 };
    const sneaky = await replaySteps([r.actions[0], r.actions[1], own], { browser, variables: {}, keep: false, expand });
    const verdict = sneaky.results.find(x => x.clientId === 'sneak');
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.error, /LOGIN_PASSWORD/);
    assert.ok(!JSON.stringify(sneaky.results).includes('hunter2-secret'));
  } finally { await browser.close(); }
});
