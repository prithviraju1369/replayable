import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expandIncludedTests, parseRunTest, usesOtherTests, namedTests, MAX_DEPTH } from './includedTests.js';

const A = '11111111-1111-4111-8111-111111111111', SIGNIN = '22222222-2222-4222-8222-222222222222', ORDER = '33333333-3333-4333-8333-333333333333', DEEP = '44444444-4444-4444-8444-444444444444', GONE = '99999999-9999-4999-8999-999999999999';
const step = (sequence, action_type, extra = {}) => ({ id: `${action_type}-${sequence}-${Math.random().toString(36).slice(2, 6)}`, sequence, action_type, url: 'https://shop.test/', value: null, ...extra });
const use = (sequence, sessionId, title) => step(sequence, 'run-test', { value: JSON.stringify({ sessionId, title }) });
const net = (sequence, anchorStep) => step(sequence, 'assert-network-request', { value: JSON.stringify({ urlPattern: '/api/*', anchorStep }) });
const tests = {
  [SIGNIN]: { id: SIGNIN, title: 'Sign in', actions: [step(1, 'navigate'), step(2, 'fill', { value: '{{PASSWORD}}' }), step(3, 'click'), net(4, 3)] },
  [ORDER]: { id: ORDER, title: 'Make an order', actions: [use(1, SIGNIN, 'Sign in'), step(2, 'click'), net(3, 2)] },
  [DEEP]: { id: DEEP, title: 'Deep', actions: [use(1, ORDER, 'Make an order'), step(2, 'click')] },
};
const load = async (id) => tests[id] || null;
const shape = (actions) => actions.map(a => `${a.sequence}:${a.action_type}${a.from_test ? `<${a.from_test.title}@${a.from_test.at}` : ''}`);

test('what a step names', () => {
  assert.deepEqual(parseRunTest(use(1, SIGNIN, 'Sign in')), { sessionId: SIGNIN, title: 'Sign in' });
  assert.deepEqual(parseRunTest(step(1, 'run-test', { value: '{"sessionId":"not an id"}' })), { sessionId: null, title: '' });
  assert.equal(parseRunTest(step(1, 'click')), null);
  assert.equal(usesOtherTests([step(1, 'click')]), false);
  assert.deepEqual(namedTests([use(1, SIGNIN, 'a'), use(2, SIGNIN, 'a'), use(3, ORDER, 'b')]), [SIGNIN, ORDER]);
});

test('a test that uses no other test is left exactly as it is', async () => {
  const own = [step(1, 'navigate'), step(2, 'click')];
  const out = await expandIncludedTests(A, own, async () => { throw new Error('nothing is loaded'); });
  assert.equal(out.actions, own);
  assert.deepEqual([out.expanded, out.includedSessionIds], [false, []]);
});

test('the other test\'s steps run in the step\'s place, the run is numbered 1..N, and each brought step says where it came from', async () => {
  const own = [step(1, 'navigate'), use(2, SIGNIN, 'Sign in'), step(3, 'click'), net(4, 3)];
  const out = await expandIncludedTests(A, own, load);
  assert.deepEqual(shape(out.actions), ['1:navigate', '2:navigate<Sign in@2', '3:fill<Sign in@2', '4:click<Sign in@2', '5:assert-network-request<Sign in@2', '6:click', '7:assert-network-request']);
  assert.deepEqual(out.includedSessionIds, [SIGNIN]);
  assert.equal(JSON.parse(out.actions[4].value).anchorStep, 4, 'the shared test\'s check still looks from ITS click, now step 4 of the run');
  assert.equal(JSON.parse(out.actions[6].value).anchorStep, 6, 'the test\'s own check looks from its own click, now step 6');
  assert.equal(out.actions[1].id, tests[SIGNIN].actions[0].id, 'a brought step keeps its own id');
  assert.equal(own[1].action_type, 'run-test', 'the test itself is not changed');
});

test('the same shared test twice: two blocks, each with its own numbers', async () => {
  const out = await expandIncludedTests(A, [use(1, SIGNIN, 'Sign in'), step(2, 'click'), use(3, SIGNIN, 'Sign in')], load);
  assert.deepEqual(shape(out.actions), ['1:navigate<Sign in@1', '2:fill<Sign in@1', '3:click<Sign in@1', '4:assert-network-request<Sign in@1', '5:click', '6:navigate<Sign in@3', '7:fill<Sign in@3', '8:click<Sign in@3', '9:assert-network-request<Sign in@3']);
  assert.deepEqual([JSON.parse(out.actions[3].value).anchorStep, JSON.parse(out.actions[8].value).anchorStep], [3, 8]);
  assert.deepEqual(out.includedSessionIds, [SIGNIN]);
});

test('a shared test that uses another: every step names the test it is from and the step of THIS test that brought it', async () => {
  const out = await expandIncludedTests(A, [step(1, 'navigate'), use(2, ORDER, 'Make an order')], load);
  assert.deepEqual(shape(out.actions), ['1:navigate', '2:navigate<Sign in@2', '3:fill<Sign in@2', '4:click<Sign in@2', '5:assert-network-request<Sign in@2', '6:click<Make an order@2', '7:assert-network-request<Make an order@2']);
  assert.equal(JSON.parse(out.actions[6].value).anchorStep, 6);
  assert.deepEqual(out.includedSessionIds.sort(), [SIGNIN, ORDER].sort());
});

test('refused, in words: a test that is gone, has no steps, names none, uses itself, or goes too deep', async () => {
  const code = async (actions, loader = load) => { try { await expandIncludedTests(A, actions, loader); return null; } catch (e) { return [e.status, e.code, e.message]; } };
  assert.deepEqual(await code([step(1, 'click'), use(2, GONE, 'Old sign in')]), [422, 'INCLUDED_TEST_MISSING', 'Step 2 runs the steps of “Old sign in”, which no longer exists in this workspace. Choose another test on the step, or remove the step.']);
  assert.deepEqual((await code([use(1, SIGNIN, 'Sign in')], async () => ({ id: SIGNIN, title: 'Sign in', actions: [] }))).slice(0, 2), [422, 'INCLUDED_TEST_EMPTY']);
  assert.deepEqual((await code([step(1, 'run-test', { value: '{}' })])).slice(1), ['INCLUDED_TEST_MISSING', 'Step 1 does not say which test\'s steps to run. Choose the test on the step, or remove the step.']);
  assert.deepEqual((await code([use(1, A, 'This test')])).slice(0, 2), [422, 'INCLUDED_TEST_LOOP']);
  const circle = { ...tests, [SIGNIN]: { id: SIGNIN, title: 'Sign in', actions: [use(1, ORDER, 'Make an order')] } };
  assert.deepEqual((await code([use(1, ORDER, 'Make an order')], async (id) => circle[id] || null)).slice(0, 2), [422, 'INCLUDED_TEST_LOOP']);
  assert.equal(MAX_DEPTH, 3);
  assert.equal(await code([use(1, ORDER, 'Make an order')]), null, 'three levels are run');
  assert.deepEqual((await code([use(1, DEEP, 'Deep')])).slice(0, 2), [422, 'INCLUDED_TOO_DEEP']);
});

test('a test of another organization is one that does not exist', async () => {
  // The loader is the one that knows the organization: it answers null, and nothing of the other test is in the refusal.
  let asked = null;
  try { await expandIncludedTests(A, [use(1, SIGNIN, 'Their sign in')], async (id) => { asked = id; return null; }); assert.fail('refused'); }
  catch (e) { assert.equal(e.code, 'INCLUDED_TEST_MISSING'); assert.equal(e.message.includes('Their sign in'), true, 'only the name the step itself carries'); }
  assert.equal(asked, SIGNIN);
});

test('a "run another test" step that is turned off: every step it brings is turned off, the others are not', async () => {
  const mine = [step(1, 'navigate'), { ...use(2, SIGNIN, 'Sign in'), turned_off: true }, step(3, 'click')];
  const out = await expandIncludedTests(A, mine, async (id) => (id === SIGNIN ? { id: SIGNIN, title: 'Sign in', actions: [step(1, 'fill'), step(2, 'click')] } : null));
  assert.deepEqual(out.actions.map(a => [a.sequence, a.action_type, a.turned_off === true]), [[1, 'navigate', false], [2, 'fill', true], [3, 'click', true], [4, 'click', false]]);
});
