// The person correcting the agent while it works, through the real loop, the real command
// path (commands.js) and a real headless browser: undo, reopen, rewind (the state restored
// by the replay engine), continue after the review, a replay's verdicts before saving, and
// taking control (clicks and typing recorded with the recorder's selector chains).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { runAgent } from './loop.js';
import { createRunControls } from './commands.js';

let claims = 0;
const PAGES = {
  // The count lives in the page only: a fresh context starts at 0, so "Count 2" after a
  // rewind can only come from replaying two clicks.
  '/': `<h1>Counter</h1><button id="add" onclick="document.getElementById('count').textContent = 'Count ' + (++window.n)">Add one</button>
        <p id="count">Count 0</p><script>window.n = 0;</script>`,
  // Laid out at known places, for clicks given as fractions of the window (1280 × 800).
  '/form': `<div style="position:relative">
        <label for="email" style="position:absolute;left:20px;top:60px">Email</label><input id="email" name="email" style="position:absolute;left:100px;top:100px;width:200px;height:30px">
        <label for="pw" style="position:absolute;left:20px;top:160px">Password</label><input id="pw" name="password" type="password" style="position:absolute;left:100px;top:200px;width:200px;height:30px">
        <button id="save" style="position:absolute;left:100px;top:300px;width:200px;height:40px" onclick="document.getElementById('out').textContent = 'Saved ' + document.getElementById('email').value">Save</button>
        <p id="out" style="position:absolute;left:100px;top:400px">Nothing yet</p></div>`,
};
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const path = req.url.split('?')[0];
    // A button that is only there the first time the page is served: a replay cannot press it.
    if (path === '/once') { claims += 1; res.writeHead(200, { 'content-type': 'text/html' }); return res.end(`<!doctype html><title>t</title><body>${claims === 1 ? '<button id="claim" onclick="this.textContent=\'Claimed\'">Claim</button>' : '<p>Already claimed</p>'}</body>`); }
    const body = PAGES[path];
    res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(`<!doctype html><title>t</title><body>${body || 'missing'}</body>`);
  });
  await new Promise(r => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

const find = (input, what) => { const e = input.elements.find(x => (x.text || '').includes(what) || x.selector.includes(what)); assert.ok(e, `"${what}" is listed`); return e.index; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const VIEW = { width: 1280, height: 800 };
const at = (x, y) => ({ x: x / VIEW.width, y: y / VIEW.height });

// One run driven like the product drives it: the person's commands go through
// createRunControls, exactly as they arrive from stdin or the platform. `turns[i](input, h)`
// answers the i-th plan call; `h` can send commands and wait for events. `onEvent` sees every event.
async function go({ path = '/', turns, goals = null, onEvent = () => {}, run = {}, validate = async () => ({ success: true, observation: 'ok' }) }) {
  const events = [], posted = [], removed = [], seen = [];
  const waiters = [];
  const emitted = (type, payload) => { events.push({ type, payload }); for (const w of [...waiters]) if (w.type === type && w.pred(payload)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(payload); } };
  const controls = createRunControls((type, payload) => emitted(type, payload));
  const h = {
    send: (cmd) => controls.apply(cmd),
    next: (type, pred = () => true, ms = 30000) => new Promise((resolve, reject) => { const t = setTimeout(() => reject(new Error(`no ${type} within ${ms} ms`)), ms); waiters.push({ type, pred, resolve: (p) => { clearTimeout(t); resolve(p); } }); }),
    events, controls,
  };
  const planner = {
    async plan(input) { seen.push(input); const fn = turns[Math.min(seen.length, turns.length) - 1]; const out = await fn(input, h); const { done = false, items_done, ...action } = out; return { reasoning: 'r', plan: 'p', action, done, hitl_required: !!out.hitl, hitl_reason: out.hitl || null, ...(items_done ? { items_done } : {}) }; },
    validate,
  };
  if (goals) planner.goals = async () => ({ items: goals, questions: [] });
  const result = await runAgent({ instruction: 'test', targetUrl: `${base}${path}`, planner, ...controls.signals, notes: controls.notes, maxSteps: 12,
    onAction: async (a) => { posted.push(a); }, onRemove: async (ids) => { removed.push(...ids); },
    browserOptions: { headless: true, overlay: false, viewport: VIEW }, ...run,
    emit: async (type, payload) => { emitted(type, payload); await onEvent(type, payload, h); } });
  return { ...result, events, posted, removed, seen, h, types: result.actions.map(a => a.actionType), of: (type) => events.filter(e => e.type === type).map(e => e.payload) };
}

test('undo takes the last turn out (here and on the platform) and tells the planner; continue after the review goes on with the steps kept; a replay gives each step its verdict', async () => {
  let reviews = 0;
  const r = await go({
    turns: [
      (i) => ({ type: 'click', element_index: find(i, 'Add one') }),
      async (i, h) => { h.send({ cmd: 'undo' }); await h.next('ACTIONS_REMOVED'); return { type: 'wait', value: '10', done: true }; },
      (i) => { assert.match(i.operatorNotes.join(' '), /note from the person/); return { type: 'click', element_index: find(i, 'Add one'), done: true }; },
    ],
    onEvent: async (type, p, h) => {
      if (type !== 'HITL_REVIEW') return;
      reviews += 1;
      if (reviews === 1) {
        assert.equal(p.summary.ended, 'done');
        // only in the review
        setTimeout(() => h.send({ cmd: 'continue', note: 'note from the person: add one more' }), 10);
      } else {
        setTimeout(async () => { h.send({ cmd: 'replay' }); await h.next('REPLAY_DONE'); h.send({ cmd: 'confirm', exclude: [] }); }, 10);
      }
    },
  });
  assert.equal(r.saved, true); assert.equal(reviews, 2);
  const removed = r.of('ACTIONS_REMOVED');
  assert.equal(removed[0].reason, 'undo');
  const undone = r.events.filter(e => e.type === 'ACTION_LOGGED' && removed[0].clientIds.includes(e.payload.clientId)).map(e => e.payload.actionType);
  assert.deepEqual(undone, ['click'], 'the turn\'s click went');
  assert.match(r.seen[1].operatorNotes.join(' ') + r.seen[2].operatorNotes.join(' '), /The person undid your last step \(click "Add one"\): it is not in the test/);
  assert.equal(removed[1].reason, 'continue', 'the first closing snapshot is not the end any more');
  assert.ok(removed.flatMap(x => x.clientIds).every(id => r.removed.includes(id)), 'the platform was told');
  assert.deepEqual(r.types, ['navigate', 'storage-snapshot', 'wait', 'click', 'storage-snapshot']);
  const cont = r.of('CONTINUED')[0];
  assert.equal(cont.step_limit, 12, 'the budget left (9 turns) is at least 10 more → 2 + 10');
  assert.ok(r.of('COMMAND_REFUSED').length === 0);
  // the replay before saving
  const steps = r.of('REPLAY_STEP');
  assert.equal(r.of('REPLAY_STARTED')[0].total, 5);
  assert.deepEqual(steps.map(s => s.status), ['passed', 'passed', 'passed', 'passed', 'passed']);
  assert.deepEqual(steps.map(s => s.clientId), r.actions.map(a => a.clientId));
  assert.ok(steps.some(s => /^data:image\/jpeg;base64,/.test(s.shot || '') && s.shot.length < 90000), 'each step carries a small picture');
  assert.deepEqual(r.of('REPLAY_DONE')[0], { passed: 5, failed: 0 });
  // each recorded step's event carries its picture; a snapshot does not
  const logged = r.of('ACTION_LOGGED');
  assert.ok(logged.filter(a => a.actionType === 'click').every(a => /^data:image\/jpeg/.test(a.shot) && a.shot.length < 90000));
  assert.ok(logged.filter(a => a.actionType === 'storage-snapshot').every(a => !a.shot));
  assert.ok(!r.posted.some(a => 'shot' in a), 'the picture is not part of the step sent to the platform');
});

test('commands that do not fit where the run is are refused with a sentence', async () => {
  const r = await go({
    turns: [async (i, h) => {
      h.send({ cmd: 'continue' }); h.send({ cmd: 'replay' }); h.send({ cmd: 'handback' }); h.send({ cmd: 'input', kind: 'click', x: 0.5, y: 0.5 });
      h.send({ cmd: 'undo' }); h.send({ cmd: 'reopen', item: 1 });
      await wait(200);
      return { type: 'wait', value: '10', done: true };
    }],
    onEvent: (type, p, h) => { if (type === 'HITL_REVIEW') h.send({ cmd: 'reject' }); },
  });
  const refused = [...r.of('COMMAND_REFUSED'), ...r.of('INPUT_REFUSED')].map(x => [x.cmd, x.message]);
  assert.deepEqual(refused.map(x => x[0]).sort(), ['continue', 'handback', 'input', 'reopen', 'replay', 'undo'].sort());
  assert.match(refused.find(x => x[0] === 'continue')[1], /ready for review/);
  assert.match(refused.find(x => x[0] === 'undo')[1], /no step to undo/);
  assert.match(refused.find(x => x[0] === 'input')[1], /Take control/);
  assert.match(refused.find(x => x[0] === 'reopen')[1], /no checklist/);
  assert.equal(r.saved, false);
});

test('rewind: the step and every later one go, and the browser is put back by REPLAYING the kept steps in a fresh context', async () => {
  let third = null;
  const r = await go({
    turns: [
      (i) => ({ type: 'click', element_index: find(i, 'Add one') }),
      (i) => ({ type: 'click', element_index: find(i, 'Add one') }),
      (i) => ({ type: 'click', element_index: find(i, 'Add one') }),
      async (i, h) => {
        assert.ok(i.elements.some(e => e.text === 'Count 3'));
        third = h.events.filter(e => e.type === 'ACTION_LOGGED' && e.payload.actionType === 'click')[2].payload.clientId;
        h.send({ cmd: 'rewind', to: third, note: 'press it only twice' });
        await h.next('REWOUND');
        return { type: 'navigate', value: `${base}/never` };      // the cut turn's answer is not acted on
      },
      (i) => {
        assert.ok(i.elements.some(e => e.text === 'Count 2'), `the page is the one two replayed clicks give: ${i.elements.map(e => e.text).join(' | ')}`);
        assert.match(i.operatorNotes.join(' '), /press it only twice/);
        assert.match(i.operatorNotes.join(' '), /The person rewound the test: step 5 \(click "Add one"\) was wrong/);
        return { type: 'wait', value: '10', done: true };
      },
    ],
    onEvent: (type, p, h) => { if (type === 'HITL_REVIEW') h.send({ cmd: 'confirm' }); },
  });
  const rewinding = r.of('REWINDING')[0], rewound = r.of('REWOUND')[0];
  assert.equal(rewinding.to, third); assert.equal(rewinding.kept, 4, 'navigate, snapshot, two clicks');
  assert.equal(rewound.kept, 4); assert.ok(rewound.clientIds.includes(third));
  assert.ok(rewound.clientIds.every(id => r.removed.includes(id)));
  assert.equal(r.types.filter(t => t === 'click').length, 2);
  assert.ok(!r.actions.some(a => /never/.test(a.url || a.value || '')));
  assert.equal(r.of('REWIND_FAILED').length, 0);
  assert.equal(r.saved, true);
});

test('a rewind whose replay fails changes nothing: the steps stay and the run pauses for the person', async () => {
  claims = 0;
  const r = await go({
    path: '/once',
    turns: [
      (i) => ({ type: 'click', element_index: find(i, 'Claim') }),
      (i) => ({ type: 'wait', value: '10' }),
      async (i, h) => {
        const wait1 = h.events.filter(e => e.type === 'ACTION_LOGGED' && e.payload.actionType === 'wait')[0].payload.clientId;
        h.send({ cmd: 'rewind', to: wait1 });
        await h.next('REWIND_FAILED');
        return { type: 'wait', value: '10' };
      },
      (i) => ({ type: 'wait', value: '10', done: true }),
    ],
    onEvent: (type, p, h) => { if (type === 'HITL_MID') setTimeout(() => h.send({ cmd: 'resume' }), 10); if (type === 'HITL_REVIEW') h.send({ cmd: 'confirm' }); },
  });
  const failed = r.of('REWIND_FAILED')[0];
  assert.match(failed.message, /^The browser could not be put back: step 3 \(click "Claim"\) did not replay: .*The steps are as they were\.$/);
  assert.equal(r.of('HITL_MID').at(-1).kind, 'rewind_failed');
  assert.ok(r.types.includes('click') && r.types.filter(t => t === 'wait').length >= 2, 'nothing was taken out');
  assert.equal(r.of('REWOUND').length, 0);
});

test('a replay before saving says which step would fail', async () => {
  claims = 0;
  const r = await go({
    path: '/once',
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Claim'), done: true })],
    onEvent: (type, p, h) => { if (type === 'HITL_REVIEW') setTimeout(async () => { h.send({ cmd: 'replay' }); await h.next('REPLAY_DONE'); h.send({ cmd: 'reject' }); }, 10); },
  });
  const click = r.actions.find(a => a.actionType === 'click');
  const verdicts = Object.fromEntries(r.of('REPLAY_STEP').map(s => [s.clientId, s]));
  assert.equal(verdicts[click.clientId].status, 'failed'); assert.ok(verdicts[click.clientId].error);
  assert.equal(verdicts[r.actions[0].clientId].status, 'passed');
  assert.equal(r.of('REPLAY_DONE')[0].failed, 1);
  assert.equal(r.saved, false);
});

test('a replay is cancelled by any other command', async () => {
  const r = await go({
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Add one'), done: true })],
    onEvent: (type, p, h) => { if (type === 'REPLAY_STARTED') h.send({ cmd: 'confirm' }); if (type === 'HITL_REVIEW') setTimeout(() => h.send({ cmd: 'replay' }), 10); },
  });
  assert.equal(r.saved, true);
  assert.equal(r.of('REPLAY_DONE')[0]?.cancelled, true);
});

test('take control: clicks and typing are recorded like agent steps, with the recorder\'s selectors; secrets stay private; the planner is told what the person did', async () => {
  const r = await go({
    path: '/form',
    turns: [
      async (i, h) => {
        h.send({ cmd: 'takeover' });
        await h.next('HITL_MID', p => p.kind === 'takeover');
        const done = () => h.next('INPUT_DONE');
        h.send({ cmd: 'input', kind: 'click', ...at(200, 115) }); await done();
        h.send({ cmd: 'input', kind: 'type', text: 'ada@' }); await done();
        h.send({ cmd: 'input', kind: 'type', text: 'example.test' }); await done();
        h.send({ cmd: 'input', kind: 'click', ...at(200, 215) }); await done();
        h.send({ cmd: 'input', kind: 'type', text: 'hunter2' }); await done();
        h.send({ cmd: 'input', kind: 'click', ...at(5, 790) });      // nothing there
        await h.next('INPUT_FAILED');
        h.send({ cmd: 'input', kind: 'click', ...at(200, 320) }); await done();
        h.send({ cmd: 'handback' });
        await h.next('RESUMED');
        return { type: 'wait', value: '10' };
      },
      (i) => {
        const told = i.operatorNotes.join(' ');
        assert.match(told, /The person took control of the browser and did these steps themselves .*1\) click "Email"; 2\) typed into "Email"; 3\) typed into "Email"; 4\) click "Password"; 5\) typed into "Password"; 6\) click "Save"/);
        assert.ok(i.elements.some(e => e.text === 'Saved ada@example.test'), 'the clicks really happened on the page');
        return { type: 'wait', value: '10', done: true };
      },
    ],
    onEvent: (type, p, h) => { if (type === 'HITL_REVIEW') h.send({ cmd: 'confirm' }); },
  });
  const mine = r.of('ACTION_LOGGED').filter(a => a.by === 'person');
  assert.deepEqual(mine.map(a => a.actionType), ['click', 'fill', 'fill', 'click', 'fill', 'click']);
  // the second piece of typing replaced the first: one fill with the whole value
  const fills = r.actions.filter(a => a.actionType === 'fill');
  assert.deepEqual(fills.map(a => a.value), ['ada@example.test', '{{PASSWORD}}']);
  assert.ok(r.of('ACTIONS_REMOVED').some(x => x.reason === 'merged'));
  const email = r.actions.find(a => a.actionType === 'click');
  assert.ok(email.locatorValues.length >= 1 && email.locatorValues.some(s => /email/.test(s)), `the recorder's chain: ${email.locatorValues}`);
  assert.equal(email.inputType, 'text');
  assert.equal(r.actions.filter(a => a.actionType === 'click').at(-1).inputType, 'button');
  assert.equal(r.posted.find(a => a.value === '{{PASSWORD}}').secretValue, 'hunter2');
  assert.ok(!JSON.stringify([r.actions, r.events.filter(e => !['SCREENSHOT', 'HITL_MID'].includes(e.type))]).includes('hunter2'), 'the typed secret is in no step and no event');
  assert.match(r.of('INPUT_FAILED')[0].message, /nothing there/);
  assert.equal(r.saved, true);
});

test('show me: during a pause a click is recorded and the planner is told it is the right element for the open item; undo takes only that click out', async () => {
  const r = await go({
    path: '/form',
    goals: [{ text: 'Save the form', check: { type: 'judge' } }],
    turns: [
      () => ({ type: 'wait', value: '10', hitl: 'Which button saves?' }),
      (i) => {
        assert.match(i.notices.join(' '), /The person did click "Save": that is the right element for item 1 "Save the form"/);
        return { type: 'none', done: true, items_done: [1] };
      },
    ],
    onEvent: (type, p, h) => {
      if (type === 'HITL_MID') setTimeout(async () => { h.send({ cmd: 'input', kind: 'click', ...at(200, 320), show: true }); await h.next('INPUT_DONE'); h.send({ cmd: 'resume' }); }, 10);
      if (type === 'HITL_REVIEW') setTimeout(async () => { h.send({ cmd: 'undo' }); await h.next('ACTIONS_REMOVED'); h.send({ cmd: 'confirm' }); }, 10);
    },
  });
  const removed = r.of('ACTIONS_REMOVED')[0].clientIds;
  const click = r.of('ACTION_LOGGED').find(a => a.actionType === 'click' && a.by === 'person');
  assert.ok(click, 'recorded as the person\'s');
  assert.deepEqual(removed, [click.clientId], 'undo in the review took the person\'s click');
  assert.ok(!r.types.includes('click'));
});

test('reopen: a ticked item is open again, the page does not tick it back by itself, and done waits for it', async () => {
  const r = await go({
    goals: [{ text: 'The count is shown', check: { type: 'text-visible', value: 'Count' } }],
    turns: [
      async (i, h) => {
        assert.equal(i.checklist[0].state, 'done');
        h.send({ cmd: 'reopen', item: 1, reason: 'it must show 1' });
        await h.next('CHECKLIST', p => p.items[0].state === 'open');
        return { type: 'click', element_index: find(i, 'Add one'), done: true };
      },
      (i) => {
        assert.equal(i.checklist[0].state, 'open', 'not ticked back by the page');
        assert.match(i.notices.join(' '), /The person reopened item 1 "The count is shown": it is NOT done \(it must show 1\)/);
        assert.match(i.notices.join(' '), /You answered done, but these items are still open: 1 "The count is shown" \(Reopened by you: it must show 1\)/);
        return { type: 'wait', value: '10', done: true, items_done: [1] };
      },
    ],
    onEvent: (type, p, h) => { if (type === 'HITL_REVIEW') h.send({ cmd: 'confirm' }); },
  });
  assert.equal(r.ended, 'done');
  const last = r.of('CHECKLIST').at(-1).items[0];
  assert.equal(last.state, 'done', 'ticked by the planner\'s claim, judged by a look');
  const refusals = r.of('COMMAND_REFUSED');
  assert.equal(refusals.length, 0);
});
