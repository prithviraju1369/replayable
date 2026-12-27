// Loops and conditions. A BLOCK is the steps between two marker steps of a test:
//
//   block-start { kind: 'repeat', times: 3 }                      "Repeat 3 times"
//   block-start { kind: 'if',    when: 'shown' | 'notShown' | 'text' | 'notText', text? }
//                                                                 "Only if … " (the element is the step's own locators)
//   block-start { kind: 'if',    when: 'value', left: '{{STATUS}}', op, value: '201' }
//                                                                 "Only if STATUS is “201”": a value the run remembered
//                                                                 (or a setting that is not secret), compared once
//   block-start { kind: 'while', when: …, text?, max: 10 }        "Repeat while …, at most 10 times"
//   … the steps it holds …
//   block-end
//
// The SERVER unrolls blocks when a run is made, after the steps of used tests are in place
// (lib/includedTests.js), so a run is still ONE FLAT LIST numbered 1..N and the markers
// never reach an engine:
//   - repeat: the steps are there N times. `{{REPEAT_NUMBER}}` in them is 1, 2, 3 …
//   - if: one `condition` step (it looks at the page and decides), then the steps, each
//     carrying the condition's key (`when_keys`): an engine runs them only when it held.
//   - while: that, `max` times over; each round's condition also needs the round before
//     it to have held, so the first time it does not hold is the end of the loop.
// What an engine has to know is small: the `condition` step, and "a step whose condition
// did not hold is skipped". An engine older than this fails at the `condition` step (a
// kind it does not know), so it can never pass a test it did not understand.
//
// A block inside a block works (three levels). Each step says which round of which block
// it is in (`in_block`), kept with its result so the run page can say so.
import { guessSecret } from './variables.js';
import { fillNode, fillPlaces } from './selectorVariables.js';

export const MAX_REPEAT = 50;
export const MAX_WHILE = 20;
export const MAX_BLOCK_DEPTH = 3;
export const MAX_UNROLLED_STEPS = 3000;
const WHENS = ['shown', 'notShown', 'text', 'notText', 'value'];
const typeOf = (a) => a?.action_type ?? a?.actionType ?? '';
// How a remembered value is compared (runner engine/conditions.js VALUE_CONDITION_OPS, valueCompare.js).
export const VALUE_CONDITION_OPS = ['equals', 'notEquals', 'contains', 'numEquals', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'];
const ONE_NAME = /^\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}\s*$/;
const NAMES = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

// An "only if" on a remembered value: { left, op, value, name } or the refusal in words. The value
// is one {{NAME}}; nothing secret decides (whether the steps ran would tell something of it).
function valueCondition(spec, where) {
  const left = String(spec.left ?? '');
  const name = left.match(ONE_NAME)?.[1];
  if (!name) throw refuse('BLOCK_INVALID', `${where} looks at a remembered value and does not say which: choose it in "Only if… a remembered value".`);
  if (!VALUE_CONDITION_OPS.includes(spec.op)) throw refuse('BLOCK_INVALID', `${where} does not say how to compare ${name}.`);
  const value = spec.value == null ? '' : String(spec.value);
  if (spec.op !== 'empty' && spec.op !== 'notEmpty' && !value.trim()) throw refuse('BLOCK_INVALID', `${where} does not say what ${name} should be.`);
  const secret = [name, ...[...value.matchAll(NAMES)].map(m => m[1])].find(n => guessSecret(n));
  if (secret) throw refuse('BLOCK_INVALID', `${where} decides by ${secret}, which is kept secret: whether its steps ran would tell something of it. Choose a value that is not secret.`);
  return { left: `{{${name}}}`, op: spec.op, value: spec.op === 'empty' || spec.op === 'notEmpty' ? '' : value.trim(), name };
}

// The secrets of THIS run (lib/browserRunSecrets.js SOURCE): a recorded value, an environment's
// secret variable, a dataset's secret column. valueCondition only guesses from a name; a secret
// named plainly ({{X}}) is known only when the run is made (services/runVariables.js prepareRun).
const SECRET_SOURCES = new Set(['recorded', 'environment_secret', 'dataset_secret']);
// The first "only if a remembered value" step of an unrolled run that decides by a secret, as the
// refusal in words, or null. `sources`: name → where the run's value comes from (layerSources).
export function secretConditionRefusal(actions, sources = {}) {
  for (const a of actions || []) {
    if (typeOf(a) !== 'condition') continue;
    let spec = a.value;
    if (typeof spec === 'string') { try { spec = JSON.parse(spec); } catch { continue; } }
    if (!spec || spec.when !== 'value') continue;
    const names = [...`${spec.left ?? ''} ${spec.value ?? ''}`.matchAll(NAMES)].map(m => m[1]);
    const secret = names.find(n => Object.prototype.hasOwnProperty.call(sources, n) && SECRET_SOURCES.has(sources[n]));
    if (secret) return refuse('BLOCK_INVALID', `An “Only if” step of this test decides by ${secret}, which is kept secret: whether its steps ran would tell something of it. Choose a value that is not secret.`);
  }
  return null;
}

export function refuse(code, message) { return Object.assign(new Error(message), { status: 422, code }); }
export const usesBlocks = (actions) => (actions || []).some(a => typeOf(a) === 'block-start' || typeOf(a) === 'block-end');

// What a block-start says, or throws the refusal in words. `n`: the step's number, for the words.
export function parseBlock(action, n) {
  let spec = action.value;
  if (typeof spec === 'string') { try { spec = JSON.parse(spec); } catch { spec = null; } }
  const where = `Step ${n}`;
  if (!spec || typeof spec !== 'object') throw refuse('BLOCK_INVALID', `${where} starts a block but does not say what kind: choose "Repeat", "Only if" or "Repeat while" on the step.`);
  if (spec.kind === 'repeat') {
    const times = Number(spec.times);
    if (!(Number.isInteger(times) && times >= 1 && times <= MAX_REPEAT)) throw refuse('BLOCK_INVALID', `${where} repeats its steps a number of times from 1 to ${MAX_REPEAT}.`);
    return { kind: 'repeat', times };
  }
  if (spec.kind === 'if' || spec.kind === 'while') {
    if (!WHENS.includes(spec.when)) throw refuse('BLOCK_INVALID', `${where} does not say what to look for on the page.`);
    if (spec.when === 'value') {
      if (spec.kind === 'while') throw refuse('BLOCK_INVALID', `${where} repeats while a remembered value is so, and that value does not change while the steps repeat: use "Only if…".`);
      return { kind: 'if', when: 'value', text: '', ...valueCondition(spec, where) };
    }
    const text = String(spec.text == null ? '' : spec.text).trim();
    // Selectors, or the locator of the code the test came from (lib/codeImport).
    const locators = [...[1, 2, 3, 4, 5, 6, 7].map(i => action[`locator_value_${i}`]), action.code && typeof action.code === 'object' ? action.code.locator : null].filter(Boolean);
    if ((spec.when === 'text' || spec.when === 'notText') && !text) throw refuse('BLOCK_INVALID', `${where} looks for a text on the page, and none is given.`);
    if ((spec.when === 'shown' || spec.when === 'notShown') && !locators.length) throw refuse('BLOCK_INVALID', `${where} looks for an element on the page, and none is given.`);
    if (spec.kind === 'if') return { kind: 'if', when: spec.when, text };
    const max = spec.max == null || spec.max === '' ? 10 : Number(spec.max);
    if (!(Number.isInteger(max) && max >= 1 && max <= MAX_WHILE)) throw refuse('BLOCK_INVALID', `${where} repeats at most a number of times from 1 to ${MAX_WHILE}.`);
    return { kind: 'while', when: spec.when, text, max };
  }
  throw refuse('BLOCK_INVALID', `${where} starts a block of a kind this version does not know.`);
}

// The markers as a tree: [{ step } | { start, spec, body: [...] }], or the refusal.
function toTree(actions) {
  const root = [];
  const stack = [{ body: root, start: null }];
  for (const a of actions) {
    const t = typeOf(a);
    if (t === 'block-start') {
      if (stack.length > MAX_BLOCK_DEPTH) throw refuse('BLOCK_TOO_DEEP', `Step ${a.sequence} starts a block inside a block inside a block inside a block: at most ${MAX_BLOCK_DEPTH} levels are run.`);
      const node = { start: a, spec: parseBlock(a, a.sequence), body: [] };
      stack[stack.length - 1].body.push(node);
      stack.push(node);
    } else if (t === 'block-end') {
      if (stack.length === 1) throw refuse('BLOCK_UNBALANCED', `Step ${a.sequence} ends a block that no step before it starts. Remove it, or put the start of the block before it.`);
      const done = stack.pop();
      if (!done.body.length) throw refuse('BLOCK_EMPTY', `The block that starts at step ${done.start.sequence} holds no steps.`);
    } else stack[stack.length - 1].body.push({ step: a });
  }
  if (stack.length > 1) throw refuse('BLOCK_UNBALANCED', `Step ${stack[stack.length - 1].start.sequence} starts a block that never ends. Add an "End of block" step after the last step it should hold.`);
  return root;
}

const NUMBER = /\{\{\s*REPEAT_NUMBER\s*\}\}/g;
const holdsNumber = (v) => typeof v === 'string' && v.includes('REPEAT_NUMBER');
// The round's number, everywhere a step can say {{REPEAT_NUMBER}}: what it types or opens, and what
// it looks for on the page (row {{REPEAT_NUMBER}} of a table), filled in as any variable is.
const withNumber = (a, n) => {
  if (!holdsNumber(JSON.stringify(a))) return a;
  const number = { REPEAT_NUMBER: String(n) };
  const swap = (v) => (holdsNumber(v) ? v.replace(NUMBER, number.REPEAT_NUMBER) : v);
  const inSettings = (v) => {
    if (!holdsNumber(v) || typeOf(a) === 'fill' || !/^\s*[{[]/.test(v)) return swap(v);
    try { return JSON.stringify(fillNode(JSON.parse(v), number, swap)); } catch { return swap(v); }
  };
  const code = a.code && holdsNumber(JSON.stringify(a.code)) ? { code: fillNode(a.code, number, swap) } : {};
  return { ...a, ...fillPlaces(a, number), ...code, value: inSettings(a.value), url: swap(a.url) };
};

// → { actions, unrolled }. `actions` is the same array when the list has no markers.
// Numbers a network check carries (`anchorStep`) are moved by `moveAnchors` (the caller's,
// lib/includedTests.js has the same need): for each copy of a step, where the steps of ITS
// round are.
export function unrollBlocks(actions) {
  const list = Array.isArray(actions) ? actions : [];
  if (!usesBlocks(list)) return { actions: list, unrolled: false };
  const tree = toTree(list);
  const out = [];
  let keys = 0;
  const push = (a) => { if (out.length >= MAX_UNROLLED_STEPS) throw refuse('BLOCK_TOO_LONG', `With its repeats, this test has more than ${MAX_UNROLLED_STEPS} steps. Repeat fewer times, or hold fewer steps in the block.`); out.push(a); };
  // `whenKeys`: the conditions that must have held for these steps to run. `rounds`: the
  // repeat rounds we are inside, outermost first (the innermost gives REPEAT_NUMBER).
  const walk = (nodes, whenKeys, rounds, map) => {
    for (const node of nodes) {
      if (node.step) {
        const round = rounds[rounds.length - 1];
        let a = round ? withNumber(node.step, round.n) : node.step;
        a = { ...a, ...(whenKeys.length ? { when_keys: [...whenKeys] } : {}), ...(round ? { in_block: { at: round.at, kind: round.kind, n: round.n, of: round.of } } : {}), block_source: node.step.sequence };
        push(a);
        map.set(node.step.sequence, out.length);
        continue;
      }
      const { start, spec, body } = node;
      const at = Number(start.sequence);
      if (spec.kind === 'repeat') {
        for (let n = 1; n <= spec.times; n++) walk(body, whenKeys, [...rounds, { at, kind: 'repeat', n, of: spec.times }], new Map(map));
        continue;
      }
      // `round`: this block's own round (a while); `label`: the round the step is shown in
      // (its own, or the one of a repeat around it).
      const condition = (key, needs, round, label) => (label ? (c) => withNumber(c, label.n) : (c) => c)({
        ...start, action_type: 'condition',
        value: JSON.stringify({ key, when: spec.when, ...(spec.text ? { text: spec.text } : {}), ...(spec.when === 'value' ? { left: spec.left, op: spec.op, value: spec.value, name: spec.name } : {}), kind: spec.kind, ...(round ? { round: round.n, of: round.of } : {}) }),
        ...(needs.length ? { when_keys: [...needs] } : {}),
        ...(label ? { in_block: { at: label.at, kind: label.kind, n: label.n, of: label.of } } : {}),
        block_source: start.sequence,
      });
      if (spec.kind === 'if') {
        const key = `c${++keys}`;
        push(condition(key, whenKeys, null, rounds[rounds.length - 1] || null));
        walk(body, [...whenKeys, key], rounds, map);
        continue;
      }
      // while: each round's condition needs the round before it to have held.
      let needs = whenKeys;
      for (let n = 1; n <= spec.max; n++) {
        const key = `c${++keys}`;
        const round = { at, kind: 'while', n, of: spec.max };
        push(condition(key, needs, round, round));
        needs = [...whenKeys, key];
        walk(body, needs, [...rounds, round], new Map(map));
      }
    }
  };
  walk(tree, [], [], new Map());
  // Number the run 1..N; a network check looks from where its own round's step is.
  const placed = new Map();   // index in `out` → (its source test's step number → run number), built per step below
  const numbered = out.map((a, i) => ({ ...a, sequence: i + 1 }));
  // For each step: the nearest EARLIER copy of the step its anchor names is its own round's.
  for (let i = 0; i < numbered.length; i++) {
    const a = numbered[i];
    const t = typeOf(a);
    if ((t !== 'assert-network-request' && t !== 'assert-network-not-called') || typeof a.value !== 'string' || !a.value.includes('anchorStep')) continue;
    try {
      const spec = JSON.parse(a.value);
      if (spec.anchorStep == null) continue;
      let moved = null;
      for (let k = i - 1; k >= 0; k--) if (numbered[k].block_source === Number(spec.anchorStep)) { moved = numbered[k].sequence; break; }
      if (moved != null && moved !== spec.anchorStep) numbered[i] = { ...a, value: JSON.stringify({ ...spec, anchorStep: moved }) };
    } catch { /* an unreadable spec fails as its own step */ }
  }
  void placed;
  return { actions: numbered.map(({ block_source, ...a }) => a), unrolled: true };
}
