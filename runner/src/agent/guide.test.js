// The guided run (protocol 2) through the real loop and a real headless browser, with a
// scripted stand-in for the model: benchmark tasks to their end state and replayed by the
// replay engine, stall control, `done` held to the checklist, private values, and both
// directions of compatibility with a side that does not speak protocol 2.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { runAgent, Signal } from './loop.js';
import { runSession } from './session.js';
import { executeJob } from '../engine/testExecutor.js';
import { startBench } from '../../../scripts/validate/agent-bench/site.mjs';
import { TASKS, scriptedPlanner, verdict } from '../../../scripts/validate/agent-bench/tasks.mjs';

let site;
before(async () => { site = await startBench(); });
after(() => site.close());
const ORDINARY = new Set(['navigate', 'storage-snapshot', 'click', 'fill', 'select', 'check', 'press', 'wait-for-url', 'wait']);
const find = (i, what) => { const e = i.elements.find(x => x.kind !== 'content' && (x.text || '').includes(what)); assert.ok(e, `"${what}" is listed`); return e.index; };

// One run. `turns`: functions (input) → action; `goals`: the checklist the "model" answers.
async function go({ path, turns, goals = null, questions = [], run = {}, onPause = null, validate = async () => ({ success: true, observation: 'ok' }), instruction = 'test' }) {
  const events = [], pauses = [], seen = [];
  const confirm = new Signal(), stop = new Signal(), resume = new Signal();
  const notes = run.notes || [];
  let asked = 0;
  const planner = {
    async plan(input) { seen.push(input); const fn = turns[Math.min(seen.length, turns.length) - 1]; const { done, items_done, not_achievable, ...action } = fn(input); return { reasoning: 'r', plan: 'p', action, done: done ?? seen.length >= turns.length, hitl_required: false, ...(items_done ? { items_done } : {}), ...(not_achievable ? { not_achievable } : {}) }; },
    validate,
  };
  if (goals) planner.goals = async (input) => { asked += 1; planner.goalsInput = input; return { items: goals, questions: asked === 1 ? questions : [] }; };
  const result = await runAgent({ instruction, targetUrl: `${site.url}${path}`, planner, confirm, stop, resume, notes, maxSteps: 20, browserOptions: { headless: true, overlay: false }, ...run,
    emit: async (type, payload) => { events.push({ type, payload }); if (type === 'HITL_REVIEW') confirm.set(); if (type === 'HITL_MID') { pauses.push(payload.reason); (onPause || (() => stop.set()))({ resume, stop, notes }); } } });
  const lists = events.filter(e => e.type === 'CHECKLIST').map(e => e.payload.items);
  return { ...result, events, pauses, seen, planner, goalsAsked: asked, checklist: lists.at(-1) || [], types: result.actions.map(a => a.actionType) };
}

async function replay(actions) {
  const failed = [];
  const reporter = { stepResult: async (_r, res) => { if (res.status === 'failed') failed.push(`${res.sequence}: ${String(res.error || '').split('\n')[0]}`); }, runStatus: async () => {}, networkLog: async () => {} };
  const steps = actions.map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, action_type: a.actionType, url: a.url, value: a.value, input_type: a.inputType, locator_type: a.locatorType, ...Object.fromEntries((a.locatorValues || []).map((s, k) => [`locator_value_${k + 1}`, s])) }));
  await executeJob({ runId: `guide-test-${Date.now()}`, actions: steps, variables: {} }, { reporter });
  return failed;
}

for (const id of ['hotel-a', 'shop']) {
  test(`benchmark ${id}: the task reaches its end state, every item is ticked from the page, the steps are ordinary and replay to the same end state`, async () => {
    const task = TASKS.find(t => t.id === id), now = new Date();
    site.reset();
    const planner = scriptedPlanner(task, { now });
    const confirm = new Signal(); let list = [];
    const r = await runAgent({ instruction: task.instruction(now), targetUrl: `${site.url}${task.path}`, planner, confirm, maxSteps: 20, browserOptions: { headless: true, overlay: false },
      emit: async (type, p) => { if (type === 'HITL_REVIEW') confirm.set(); if (type === 'CHECKLIST') list = p.items; if (type === 'HITL_MID') assert.fail(`paused: ${p.reason}`); } });
    assert.deepEqual(verdict(task, site.ends(), now), { pass: true, why: '' });
    assert.equal(r.ended, 'done');
    assert.ok(list.length >= 6 && list.every(i => i.state === 'done' && i.evidence), JSON.stringify(list));
    const kinds = [...new Set(r.actions.map(a => a.actionType))];
    assert.ok(kinds.every(k => ORDINARY.has(k)), `only ordinary step kinds are recorded: ${kinds.join()}`);
    assert.ok(r.actions.filter(a => a.actionType === 'click' || a.actionType === 'press').every(a => a.locatorValues.length >= 1 || a.value === 'Escape'), 'each press of a skill carries a normal locator chain');
    assert.equal(planner.stats.goals, 1); assert.equal(planner.stats.plans, task.script(now).length, 'one plan per turn');
    if (id === 'hotel-a') assert.equal(planner.stats.validations, 0, 'the page itself showed every effect: no second opinion was asked');
    // the saved test is what the replay engine runs
    site.reset();
    assert.deepEqual(await replay(r.actions), []);
    assert.deepEqual(verdict(task, site.ends(), now), { pass: true, why: '' }, 'the replay reached the same end state');
  });
}

test('an element under an open panel is not attempted: the planner is told what covers it and how to close it; a third try hands over', async () => {
  const t0 = Date.now();
  const tick = (i) => ({ type: 'check', element_index: find(i, 'Use points'), value: 'true' });
  const r = await go({ path: '/hotel-a', goals: [{ text: 'Use points = on', check: { type: 'checked', label: 'use points', equals: true } }],
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Guest') }), tick, tick, tick, tick] });
  assert.ok(Date.now() - t0 < 60000, 'no 20-second wait on a covered element');
  assert.match(r.seen[2].lastResult, /^check on "Use points" \(true\): FAILED, nothing was recorded\. The element cannot be used now: it is covered by the open panel/);
  assert.match(r.seen[2].notices.join(' '), /changed nothing\. Do not repeat it\. Try instead: the element is covered by the open panel .*dismiss-layer \(its control is \[\d+\] "Done"\)/);
  assert.match(r.seen[3].notices.join(' '), /REFUSED while the page is in this state/);
  assert.equal(r.pauses.length, 1);
  assert.match(r.pauses[0], /^The agent is stuck: it tried "check on "Use points" \(true\)" three times and nothing changed\..*covered by the open panel/);
  assert.ok(!r.types.includes('check'), 'nothing was recorded for it');
  assert.equal(r.checklist[0].state, 'open'); assert.equal(r.checklist[0].evidence, 'Use points is off');
  // closing the panel first: the same action works
  const ok = await go({ path: '/hotel-a', goals: [{ text: 'Use points = on', check: { type: 'checked', label: 'use points', equals: true } }],
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Guest') }), tick, () => ({ type: 'dismiss-layer' }), tick] });
  assert.deepEqual(ok.pauses, []); assert.equal(ok.ended, 'done');
  assert.match(ok.seen[3].lastResult, /dismiss-layer: succeeded\. closed the panel with "Done"\. 1 step recorded\. What changed: the panel .* closed; .*"Use points" is no longer covered/);
  assert.equal(ok.checklist[0].state, 'done'); assert.equal(ok.checklist[0].evidence, 'Use points is on');
});

test('going back and forth on a counter is noticed, then handed over; the result says what each press did', async () => {
  const press = (name) => (i) => ({ type: 'click', element_index: i.elements.find(e => new RegExp(`^${name} `).test(e.text) && i.observation.elements[e.index].group === 'Child 1 age').index });
  const r = await go({ path: '/hotel-a', goals: [{ text: 'Child age = 3', check: { type: 'value', label: 'child age', equals: '3' } }],
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Guest') }), () => ({ type: 'set-counter', label: 'children', value: '1' }), press('Add'), press('Add'), press('Remove'), press('Add'), press('Remove'), press('Add'), press('Remove'), press('Add')] });
  assert.match(r.seen[3].lastResult, /click on "Add Age": succeeded\. What changed: counter "Child 1 age": empty → 1/);
  assert.equal(r.seen[3].observation.elements[r.seen[3].elements.find(e => e.text === 'Add 1').index].value, '1', 'the button named "Add 1" carries the value it controls');
  const flagged = r.seen.findIndex(s => s.notices.some(n => /alternating between two actions that undo each other/.test(n)));
  assert.ok(flagged > 0, 'the planner is told it is flipping');
  assert.equal(r.pauses.length, 1); assert.match(r.pauses[0], /keeps going back and forth between the same two actions/);
});

test('done is taken only when the checklist allows it: open items keep the run going, a reported item lets it end', async () => {
  const goals = [{ text: 'Rooms = 2', check: { type: 'value', label: 'rooms', equals: '2' } }, { text: 'Pets = 1', check: { type: 'value', label: 'pets', equals: '1' } }];
  const r = await go({ path: '/hotel-native', goals, turns: [
    () => ({ type: 'wait', value: '10', done: true }),
    () => ({ type: 'set-counter', label: 'rooms', value: '2', done: true }),
    () => ({ type: 'wait', value: '10', done: true, not_achievable: [{ id: 2, reason: 'The page has no field for pets.' }] })] });
  assert.equal(r.turns, 3); assert.equal(r.ended, 'done');
  assert.match(r.seen[1].notices.join(' '), /You answered done, but these items are still open: 1 "Rooms = 2" \(Rooms reads 1\); 2 "Pets = 1"/);
  assert.match(r.seen[2].notices.join(' '), /still open: 2 "Pets = 1"/);
  assert.deepEqual(r.checklist.map(i => [i.state, i.evidence]), [['done', 'Rooms reads 2'], ['failed', 'The page has no field for pets.']]);
  assert.equal(r.events.filter(e => e.type === 'CHECKLIST').at(-1).type, 'CHECKLIST');
  assert.ok(r.events.findIndex(e => e.type === 'CHECKLIST') < r.events.findIndex(e => e.type === 'THINKING'), 'the list is shown before the first turn');
  // an item the planner calls done while the page reads otherwise is not taken
  const lie = await go({ path: '/hotel-native', goals: goals.slice(0, 1), turns: [() => ({ type: 'wait', value: '10', done: true, items_done: [1] }), () => ({ type: 'wait', value: '10', done: true }), () => ({ type: 'wait', value: '10', done: true })] });
  assert.equal(lie.checklist[0].state, 'open'); assert.match(lie.seen[1].notices.join(' '), /Item 1 is not done: Rooms reads 1/);
  assert.equal(lie.pauses.length, 1); assert.match(lie.pauses[0], /thinks it has finished, but it cannot show that this is done: Rooms = 2/);
});

test('a question about the instruction is asked once, before the first turn, and the answer makes the list', async () => {
  const r = await go({ path: '/hotel-native', goals: [{ text: 'Rooms = 2', check: { type: 'value', label: 'rooms', equals: '2' } }], questions: ['Which city should be chosen?'],
    onPause: ({ resume, notes }) => { notes.push('Boston'); resume.set(); }, turns: [() => ({ type: 'set-counter', label: 'rooms', value: '2' })] });
  assert.equal(r.pauses.length, 1); assert.match(r.pauses[0], /^Before it starts, the agent needs to know: Which city should be chosen\?/);
  assert.equal(r.goalsAsked, 2, 'asked again with the answer, and not a third time');
  assert.deepEqual(r.planner.goalsInput.operatorNotes, ['Boston']); assert.equal(r.planner.goalsInput.phase, 'goals');
  assert.equal(r.ended, 'done');
});

test('private values stay out of the richer view too: no value, no result text, no checklist evidence holds them', async () => {
  const r = await go({ path: '/shop', instruction: 'Apply {{COUPON}}', run: { variables: { COUPON: 'SAVE10-SECRET' } },
    goals: [{ text: 'Coupon typed', check: { type: 'value', label: 'coupon code', equals: '{{COUPON}}' } }],
    turns: [(i) => ({ type: 'click', element_index: find(i, 'Have a coupon') }), (i) => ({ type: 'fill', element_index: find(i, 'Coupon code'), value: '{{COUPON}}' }), () => ({ type: 'wait', value: '10' })] });
  const fill = r.actions.find(a => a.actionType === 'fill');
  assert.equal(fill.value, '{{COUPON}}');
  assert.ok(!JSON.stringify([r.seen.map(s => ({ ...s, screenshot: '' })), r.events.filter(e => e.type !== 'SCREENSHOT'), r.actions]).includes('SAVE10-SECRET'), 'the value is in nothing sent to the model, shown or kept');
  assert.equal(r.seen[2].observation.elements[find(r.seen[2], 'Coupon code')].value, undefined, 'a field that received a private value has no value in the view');
  assert.deepEqual(r.checklist.map(i => [i.state, i.evidence]), [['done', '{{COUPON}} was typed']]);
});

test('an easy task records the same steps with the guide as without it', async () => {
  const turns = [(i) => ({ type: 'fill', element_index: find(i, 'Coupon code'), value: 'SAVE10' }), (i) => ({ type: 'click', element_index: find(i, 'Apply coupon') }), () => ({ type: 'assert-text-visible', value: 'Coupon applied' }), (i) => ({ type: 'click', element_index: find(i, 'Check out') })];
  const opener = (i) => ({ type: 'click', element_index: find(i, 'Have a coupon') });
  const plain = await go({ path: '/shop', turns: [opener, ...turns] });
  const guided = await go({ path: '/shop', turns: [opener, ...turns], goals: [{ text: 'Coupon applied', check: { type: 'text-visible', value: 'Coupon applied' } }, { text: 'Checked out', check: { type: 'url-contains', value: '/shop/done' } }] });
  const shape = (r) => r.actions.map(a => [a.actionType, a.actionType === 'storage-snapshot' ? null : a.value, a.locatorValues, a.inputType]);
  assert.deepEqual(shape(guided), shape(plain));
  assert.deepEqual(guided.types, ['navigate', 'storage-snapshot', 'click', 'fill', 'click', 'assert-text-visible', 'click', 'wait-for-url', 'wait', 'storage-snapshot', 'storage-snapshot']);
  assert.ok(plain.seen.every(s => !('protocol' in s) && !('observation' in s) && !('checklist' in s)), 'without the guide the planner is sent exactly what it was sent before');
  assert.deepEqual(guided.checklist.map(i => i.state), ['done', 'done']);
});

test('compatibility: a platform that does not say protocol 2 gets the old questions only; one that does is asked for the checklist through the plan call', async () => {
  const run = async (start) => {
    const calls = [];
    const platform = {
      agentStart: async () => ({ agentRunId: 'r1', stepCap: 5, ...start }),
      plan: async (_id, input) => { calls.push(input); if (input.phase === 'goals') return { items: [{ text: 'Rooms = 2', check: { type: 'value', label: 'rooms', equals: '2' } }], questions: [], tokens: 5 }; return { reasoning: '', plan: '', action: { type: 'fill', element_index: input.elements.find(e => e.text === 'Rooms').index, value: '2' }, done: true, tokens: 7 }; },
      validate: async () => ({ success: true, observation: '', tokens: 1 }),
      agentSteps: async () => ({}), agentFinish: async () => ({}), createSession: async () => 's1', tagSession: async () => ({}), postActions: async (_id, a) => a.map((x, i) => ({ id: `a${i}`, clientId: x.clientId })), completeSession: async () => ({}), deleteAction: async () => ({}), deleteSession: async () => ({}), dashboardUrl: async () => null, figmaNode: async () => ({}),
    };
    const events = []; const controls = { confirm: new Signal(), reject: new Signal(), resume: new Signal(), stop: new Signal() };
    const out = await runSession({ platform, instruction: 'two rooms', targetUrl: `${site.url}/hotel-native`, projectId: 'p', controls, browserOptions: { headless: true, overlay: false },
      emit: async (type, payload) => { events.push({ type, payload }); if (type === 'HITL_REVIEW') controls.confirm.set(); } });
    return { out, calls, events };
  };
  const old = await run({});
  assert.equal(old.out.status, 'committed');
  assert.equal(old.calls.length, 1); assert.ok(!('protocol' in old.calls[0]) && !('observation' in old.calls[0]) && !('phase' in old.calls[0]));
  assert.deepEqual(Object.keys(old.calls[0]).sort(), ['activeTab', 'elements', 'history', 'instruction', 'networkCalls', 'operatorNotes', 'screenshot', 'storageContext', 'variables']);
  assert.ok(!old.events.some(e => e.type === 'CHECKLIST'));
  const now = await run({ protocol: 2 });
  assert.equal(now.out.status, 'committed');
  assert.deepEqual(now.calls.map(c => [c.protocol, c.phase || 'plan']), [[2, 'goals'], [2, 'plan']]);
  assert.ok(Array.isArray(now.calls[1].observation.widgets) && now.calls[1].checklist[0].state === 'open');
  assert.deepEqual(now.events.filter(e => e.type === 'CHECKLIST').at(-1).payload.items.map(i => [i.state, i.evidence]), [['done', 'Rooms reads 2']]);
  assert.equal(now.events.find(e => e.type === 'HITL_REVIEW').payload.summary.tokens, 12, 'the checklist call is counted with the others');
});

test('an item the planner calls done in the same answer as an action is judged after that action has run', async () => {
  const judged = [];
  const r = await go({ path: '/hotel-native', goals: [{ text: 'Rooms = 2 is chosen', check: {} }],
    validate: async (input) => { judged.push((input.engineLog || []).join(' | ')); return { success: true, observation: 'rooms reads 2' }; },
    turns: [() => ({ type: 'set-counter', label: 'rooms', value: '2', items_done: [1] }), () => ({ type: 'wait', value: '10', done: true })] });
  assert.equal(judged.length, 1, 'judged once');
  assert.match(judged[0], /rooms/i, 'the judge saw the engine log with the action of that same turn');
  assert.equal(r.checklist[0].state, 'done');
});

// Actions the planner is sure of beyond the first ("then"): done without asking it again while
// the page goes as expected, and dropped at the first surprise.
async function queuedRun(path, answers) {
  const seen = [], confirm = new Signal(), stop = new Signal(), pauses = [];
  const planner = {
    async plan(input) { seen.push(input); const a = answers[Math.min(seen.length, answers.length) - 1](input); return { reasoning: 'r', plan: 'p', hitl_required: false, done: false, ...a }; },
    validate: async () => ({ success: true, observation: 'ok' }),
    goals: async () => ({ items: [{ text: 'Coupon applied', check: { type: 'judge' } }], questions: [] }),
    // (the judge says yes: the item ticks once the coupon is applied, so "done" is accepted)
  };
  const r = await runAgent({ instruction: 'test', targetUrl: `${site.url}${path}`, planner, confirm, stop, maxSteps: 8, browserOptions: { headless: true, overlay: false },
    emit: async (type, p) => { if (type === 'HITL_REVIEW') confirm.set(); if (type === 'HITL_MID') { pauses.push(p.reason); stop.set(); } } });
  return { ...r, seen, pauses, types: r.actions.map(a => a.actionType) };
}

const FINISH = () => ({ action: { type: 'none' }, items_done: [1], done: true });
test('queued actions: the planner is asked once for "fill, then press its button", and is told it may queue', async () => {
  const r = await queuedRun('/shop', [
    (i) => ({ action: { type: 'click', element_index: find(i, 'Have a coupon') } }),
    (i) => ({ action: { type: 'fill', element_index: find(i, 'Coupon code'), value: 'SAVE10' }, then: [{ type: 'click', element_index: find(i, 'Apply coupon') }] }),
    FINISH,
  ]);
  assert.equal(r.seen[0].canQueue, true);
  assert.deepEqual(r.types.filter(t => ['click', 'fill'].includes(t)), ['click', 'fill', 'click'], r.types.join());
  assert.equal(r.seen.length, 3, 'three answers for three actions and the finish: the queued click needed none');
  assert.match(r.seen[2].lastResult, /^click on "Apply coupon": succeeded/);
  assert.equal(r.ended, 'done');
});

test('queued actions: a new page ends the queue, and the planner is asked again', async () => {
  const r = await queuedRun('/shop', [
    (i) => ({ action: { type: 'click', element_index: find(i, 'Check out') }, then: [{ type: 'click', element_index: find(i, 'Have a coupon') }] }),
    FINISH,
  ]);
  assert.equal(r.seen.length, 2, 'asked again after the page load');
  assert.equal(r.types.filter(t => t === 'click').length, 1, `the queued click was not done on the new page: ${r.types.join()}`);
  assert.equal(r.ended, 'done');
});
