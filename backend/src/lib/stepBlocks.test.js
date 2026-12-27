import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unrollBlocks, parseBlock, usesBlocks, MAX_REPEAT } from './stepBlocks.js';

const step = (sequence, action_type, extra = {}) => ({ id: `${action_type}-${sequence}`, sequence, action_type, url: 'https://shop.test/', value: null, ...extra });
const start = (sequence, spec, extra = {}) => step(sequence, 'block-start', { value: JSON.stringify(spec), ...extra });
const end = (sequence) => step(sequence, 'block-end');
const shape = (actions) => actions.map(a => `${a.sequence}:${a.action_type}${a.when_keys ? `[${a.when_keys.join(',')}]` : ''}${a.in_block ? `#${a.in_block.n}/${a.in_block.of}` : ''}`);
const cond = (a) => JSON.parse(a.value);

test('a test without blocks is left exactly as it is', () => {
  const own = [step(1, 'navigate'), step(2, 'click')];
  const out = unrollBlocks(own);
  assert.equal(out.actions, own);
  assert.equal(out.unrolled, false);
  assert.equal(usesBlocks(own), false);
});

test('repeat: the steps are there N times, numbered 1..N, each saying its round; REPEAT_NUMBER is the round', () => {
  const out = unrollBlocks([step(1, 'navigate'), start(2, { kind: 'repeat', times: 3 }), step(3, 'fill', { value: 'Item {{REPEAT_NUMBER}}' }), step(4, 'click'), end(5), step(6, 'click')]);
  assert.deepEqual(shape(out.actions), ['1:navigate', '2:fill#1/3', '3:click#1/3', '4:fill#2/3', '5:click#2/3', '6:fill#3/3', '7:click#3/3', '8:click']);
  assert.deepEqual(out.actions.filter(a => a.action_type === 'fill').map(a => a.value), ['Item 1', 'Item 2', 'Item 3']);
  assert.equal(out.actions.some(a => a.action_type.startsWith('block-')), false, 'the markers never reach an engine');
  assert.equal(out.actions[1].in_block.at, 2, 'which step of the test the block starts at');
  assert.equal(out.actions[1].block_source, undefined);
});

test('if: one condition step, then the steps, each carrying its key', () => {
  const out = unrollBlocks([step(1, 'navigate'), start(2, { kind: 'if', when: 'shown' }, { locator_value_1: '#cookie-banner' }), step(3, 'click', { locator_value_1: '#accept' }), end(4), step(5, 'click')]);
  assert.deepEqual(shape(out.actions), ['1:navigate', '2:condition', '3:click[c1]', '4:click']);
  assert.deepEqual(cond(out.actions[1]), { key: 'c1', when: 'shown', kind: 'if' });
  assert.equal(out.actions[1].locator_value_1, '#cookie-banner', 'the condition looks at the element the block names');
});

test('while: a condition and the steps, max times; each round needs the one before it', () => {
  const out = unrollBlocks([start(1, { kind: 'while', when: 'text', text: 'Load more', max: 3 }), step(2, 'click', { locator_value_1: '#more' }), end(3)]);
  assert.deepEqual(shape(out.actions), ['1:condition#1/3', '2:click[c1]#1/3', '3:condition[c1]#2/3', '4:click[c2]#2/3', '5:condition[c2]#3/3', '6:click[c3]#3/3']);
  assert.deepEqual(cond(out.actions[2]), { key: 'c2', when: 'text', text: 'Load more', kind: 'while', round: 2, of: 3 });
});

test('a block inside a block: conditions add up, rounds multiply', () => {
  const out = unrollBlocks([
    start(1, { kind: 'repeat', times: 2 }),
    step(2, 'click', { value: 'row {{REPEAT_NUMBER}}' }),
    start(3, { kind: 'if', when: 'notText', text: 'Sold out' }),
    step(4, 'click'),
    end(5),
    end(6),
  ]);
  assert.deepEqual(shape(out.actions), ['1:click#1/2', '2:condition#1/2', '3:click[c1]#1/2', '4:click#2/2', '5:condition#2/2', '6:click[c2]#2/2']);
  const nested = unrollBlocks([start(1, { kind: 'if', when: 'text', text: 'A' }), start(2, { kind: 'if', when: 'text', text: 'B' }), step(3, 'click'), end(4), end(5)]);
  assert.deepEqual(shape(nested.actions), ['1:condition', '2:condition[c1]', '3:click[c1,c2]'], 'an inner condition is only looked at when the outer one held');
});

test('a network check inside a repeat looks from ITS round\'s step', () => {
  const net = (sequence, anchorStep) => step(sequence, 'assert-network-request', { value: JSON.stringify({ urlPattern: '/api/*', anchorStep }) });
  const out = unrollBlocks([step(1, 'navigate'), start(2, { kind: 'repeat', times: 2 }), step(3, 'click'), net(4, 3), end(5), net(6, 1)]);
  assert.deepEqual(shape(out.actions), ['1:navigate', '2:click#1/2', '3:assert-network-request#1/2', '4:click#2/2', '5:assert-network-request#2/2', '6:assert-network-request']);
  assert.deepEqual([JSON.parse(out.actions[2].value).anchorStep, JSON.parse(out.actions[4].value).anchorStep, JSON.parse(out.actions[5].value).anchorStep], [2, 4, 1]);
});

test('refused, in words', () => {
  const code = (actions) => { try { unrollBlocks(actions); return null; } catch (e) { return [e.status, e.code, e.message]; } };
  assert.deepEqual(code([step(1, 'click'), end(2)]), [422, 'BLOCK_UNBALANCED', 'Step 2 ends a block that no step before it starts. Remove it, or put the start of the block before it.']);
  assert.deepEqual(code([start(1, { kind: 'repeat', times: 2 }), step(2, 'click')]), [422, 'BLOCK_UNBALANCED', 'Step 1 starts a block that never ends. Add an "End of block" step after the last step it should hold.']);
  assert.deepEqual(code([start(1, { kind: 'repeat', times: 2 }), end(2)]).slice(0, 2), [422, 'BLOCK_EMPTY']);
  assert.deepEqual(code([start(1, { kind: 'repeat', times: MAX_REPEAT + 1 }), step(2, 'click'), end(3)]).slice(0, 2), [422, 'BLOCK_INVALID']);
  assert.deepEqual(code([start(1, { kind: 'if', when: 'shown' }), step(2, 'click'), end(3)]).slice(1), ['BLOCK_INVALID', 'Step 1 looks for an element on the page, and none is given.']);
  assert.deepEqual(code([start(1, { kind: 'while', when: 'text', text: ' ', max: 3 }), step(2, 'click'), end(3)]).slice(1), ['BLOCK_INVALID', 'Step 1 looks for a text on the page, and none is given.']);
  assert.deepEqual(code([start(1, { kind: 'until' }), step(2, 'click'), end(3)]).slice(0, 2), [422, 'BLOCK_INVALID']);
  const deep = [start(1, { kind: 'repeat', times: 1 }), start(2, { kind: 'repeat', times: 1 }), start(3, { kind: 'repeat', times: 1 }), start(4, { kind: 'repeat', times: 1 }), step(5, 'click'), end(6), end(7), end(8), end(9)];
  assert.deepEqual(code(deep).slice(0, 2), [422, 'BLOCK_TOO_DEEP']);
  const long = [start(1, { kind: 'repeat', times: 50 }), start(2, { kind: 'repeat', times: 50 }), step(3, 'click'), step(4, 'click'), end(5), end(6)];
  assert.deepEqual(code(long).slice(0, 2), [422, 'BLOCK_TOO_LONG']);
  assert.deepEqual(parseBlock(start(7, { kind: 'while', when: 'notShown' }, { locator_value_1: '#done' }), 7), { kind: 'while', when: 'notShown', text: '', max: 10 });
});

// "Only if… a remembered value" (APP-SIDE.md feature 11).
test('only if a remembered value is so: one condition that carries the name, how and what, never a value of the run', () => {
  const out = unrollBlocks([step(1, 'api-call'), start(2, { kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: ' 201 ' }), step(3, 'click', { locator_value_1: '#a' }), end(4), step(5, 'click')]);
  assert.deepEqual(shape(out.actions), ['1:api-call', '2:condition', '3:click[c1]', '4:click']);
  assert.deepEqual(cond(out.actions[1]), { key: 'c1', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201', name: 'STATUS', kind: 'if' });
  // A sum of remembered values and numbers stays as written; the run fills the names in as the step starts.
  const sum = unrollBlocks([start(1, { kind: 'if', when: 'value', left: '{{TOTAL}}', op: 'gt', value: '{{SHOWN}} + 1' }), step(2, 'click'), end(3)]);
  assert.deepEqual(cond(sum.actions[0]), { key: 'c1', when: 'value', left: '{{TOTAL}}', op: 'gt', value: '{{SHOWN}} + 1', name: 'TOTAL', kind: 'if' });
  const empty = unrollBlocks([start(1, { kind: 'if', when: 'value', left: '{{COUPON}}', op: 'notEmpty', value: 'ignored' }), step(2, 'click'), end(3)]);
  assert.equal(cond(empty.actions[0]).value, '', 'empty and not empty compare with nothing');
  // Inside a repeat, every round looks again, and needs the round before it as any block does.
  const rounds = unrollBlocks([start(1, { kind: 'repeat', times: 2 }), start(2, { kind: 'if', when: 'value', left: '{{N}}', op: 'lt', value: '3' }), step(3, 'click'), end(4), end(5)]);
  assert.deepEqual(rounds.actions.filter(a => a.action_type === 'condition').map(a => cond(a).name), ['N', 'N']);
  // A block of the page is unrolled exactly as before: no new keys.
  assert.deepEqual(cond(unrollBlocks([start(1, { kind: 'if', when: 'text', text: 'Sale', left: '{{X}}', op: 'equals' }), step(2, 'click'), end(3)]).actions[0]), { key: 'c1', when: 'text', text: 'Sale', kind: 'if' });
});

test('only if a remembered value is so: refused, in words', () => {
  const code = (spec) => { try { unrollBlocks([step(1, 'navigate'), start(2, spec), step(3, 'click'), end(4)]); return null; } catch (e) { return [e.status, e.code, e.message]; } };
  assert.deepEqual(code({ kind: 'if', when: 'value', op: 'equals', value: '201' }), [422, 'BLOCK_INVALID', 'Step 2 looks at a remembered value and does not say which: choose it in "Only if… a remembered value".']);
  assert.equal(code({ kind: 'if', when: 'value', left: 'STATUS', op: 'equals', value: '201' })?.[1], 'BLOCK_INVALID', 'a name, not a typed value');
  assert.equal(code({ kind: 'if', when: 'value', left: '{{A}}{{B}}', op: 'equals', value: '1' })?.[1], 'BLOCK_INVALID', 'one name');
  assert.deepEqual(code({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'matches', value: '2..' }), [422, 'BLOCK_INVALID', 'Step 2 does not say how to compare STATUS.']);
  assert.deepEqual(code({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '  ' }), [422, 'BLOCK_INVALID', 'Step 2 does not say what STATUS should be.']);
  assert.deepEqual(code({ kind: 'while', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201', max: 3 }), [422, 'BLOCK_INVALID', 'Step 2 repeats while a remembered value is so, and that value does not change while the steps repeat: use "Only if…".']);
  // Nothing secret decides: whether the steps ran would tell something of it.
  assert.deepEqual(code({ kind: 'if', when: 'value', left: '{{API_TOKEN}}', op: 'notEmpty' }), [422, 'BLOCK_INVALID', 'Step 2 decides by API_TOKEN, which is kept secret: whether its steps ran would tell something of it. Choose a value that is not secret.']);
  assert.equal(code({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '{{ADMIN_PASSWORD}}' })?.[2], 'Step 2 decides by ADMIN_PASSWORD, which is kept secret: whether its steps ran would tell something of it. Choose a value that is not secret.');
  assert.equal(code({ kind: 'if', when: 'value', left: '{{TOKEN_URL}}', op: 'notEmpty' }), null, 'an address named after a token is not one');
  assert.equal(code({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'empty' }), null);
});

test('REPEAT_NUMBER is the round in what a step looks for too: selectors, settings, frames, code, and a condition inside', () => {
  const step = (sequence, action_type, o = {}) => ({ sequence, action_type, value: null, url: null, ...o });
  const { actions } = unrollBlocks([
    step(1, 'block-start', { value: JSON.stringify({ kind: 'repeat', times: 2 }) }),
    step(2, 'click', { locator_value_1: '#row-{{REPEAT_NUMBER}} button', locator_value_2: '//li[1]', frame_chain: [{ locators: ['#f{{ REPEAT_NUMBER }}'] }], code: { locator: { css: '.r{{REPEAT_NUMBER}}' } } }),
    step(3, 'assert-element-has', { locator_value_1: '#row-1', value: JSON.stringify({ rules: [{ kind: 'text', op: 'equals', value: 'Row {{REPEAT_NUMBER}}' }], other: { locators: ['#o{{REPEAT_NUMBER}}'] } }) }),
    step(4, 'fill', { value: '{"n":  {{REPEAT_NUMBER}}}' }),
    step(5, 'block-start', { locator_value_1: '#extra-{{REPEAT_NUMBER}}', value: JSON.stringify({ kind: 'if', when: 'shown' }) }),
    step(6, 'click', { locator_value_1: '#plain' }),
    step(7, 'block-end'), step(8, 'block-end'),
  ]);
  const of = (type) => actions.filter(a => a.action_type === type);
  const rows = of('click').filter(a => a.locator_value_1 !== '#plain');
  assert.deepEqual(rows.map(a => a.locator_value_1), ['#row-1 button', '#row-2 button']);
  assert.deepEqual(rows.map(a => a.locator_value_2), [null, null], 'a selector recorded for one row does not outvote the round');
  assert.deepEqual(rows.map(a => a.frame_chain[0].locators), [['#f1'], ['#f2']]);
  assert.deepEqual(rows.map(a => a.code.locator.css), ['.r1', '.r2']);
  assert.deepEqual(of('assert-element-has').map(a => { const s = JSON.parse(a.value); return [s.rules[0].value, s.other.locators[0], a.locator_value_1]; }), [['Row 1', '#o1', '#row-1'], ['Row 2', '#o2', '#row-1']]);
  assert.deepEqual(of('fill').map(a => a.value), ['{"n":  1}', '{"n":  2}'], 'what is typed keeps its spaces');
  assert.deepEqual(of('condition').map(a => a.locator_value_1), ['#extra-1', '#extra-2']);
});
