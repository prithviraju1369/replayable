// A workspace's dynamic placeholders in a run (services/runVariables.js placeholderValues): which
// value wins, and that a run makes each one once.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { deps, prepareRun, placeholderValues } from './runVariables.js';
import { substituteVariables } from '../lib/variables.js';

const original = { ...deps };
afterEach(() => Object.assign(deps, original));

const CHECK_IN = { name: 'CHECK_IN', kind: 'date', config: { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D', timezone: null } };
const ROOM = { name: 'ROOM', kind: 'random_number', config: { min: 1, max: 1000000 } };
function stub({ env = { variables: {}, undecryptable: [] }, dataset = null, recorded = {}, placeholders = [CHECK_IN, ROOM] } = {}) {
  const asked = [];
  deps.resolveSessionSecrets = async () => ({ values: recorded, failed: [] });
  deps.resolveEnvironment = async () => env;
  deps.query = async () => ({ rows: [{ dataset_row_id: dataset ? 'row1' : null }] });
  deps.resolveDatasetRow = async () => dataset || {};
  deps.datasetRowSecretNames = async () => [];
  deps.placeholdersFor = async (sessionId, names) => { asked.push({ sessionId, names }); return placeholders.filter((p) => names.includes(p.name)); };
  return asked;
}
const steps = [
  { sequence: 1, action_type: 'fill', value: '{{CHECK_IN}}' },
  { sequence: 2, action_type: 'assert-text', value: 'Stay from {{CHECK_IN}}, room {{ROOM}}' },
  { sequence: 3, action_type: 'fill', value: '{{ROOM}}' },
];

test('a placeholder the test uses is filled, once for the whole run, and kept with the values the run made', async () => {
  const asked = stub();
  const run = await prepareRun({ sessionId: 's1', actions: steps });
  assert.deepEqual(asked, [{ sessionId: 's1', names: ['CHECK_IN', 'ROOM'] }]);
  assert.match(run.stepVariables.CHECK_IN, /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), [A-Z][a-z]{2} \d{1,2}$/);
  const filled = substituteVariables(run.actions, run.stepVariables);
  // Every step gets the same value.
  assert.equal(filled[0].value, run.stepVariables.CHECK_IN);
  assert.equal(filled[1].value, `Stay from ${run.stepVariables.CHECK_IN}, room ${run.stepVariables.ROOM}`);
  assert.equal(filled[2].value, run.stepVariables.ROOM);
  assert.deepEqual(run.made, { shown: { CHECK_IN: run.stepVariables.CHECK_IN, ROOM: run.stepVariables.ROOM }, hidden: {} });
  // Another run makes it again.
  const again = await prepareRun({ sessionId: 's1', actions: steps });
  assert.equal(again.stepVariables.CHECK_IN, run.stepVariables.CHECK_IN);
  assert.ok(Object.keys(again.made.shown).includes('ROOM'));
});

test('precedence: environment, dataset row and the test\'s own value win over a placeholder', async () => {
  stub({ env: { variables: { CHECK_IN: 'from the environment' }, undecryptable: [] } });
  assert.equal((await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: steps })).stepVariables.CHECK_IN, 'from the environment');
  stub({ dataset: { CHECK_IN: 'from the row' } });
  assert.equal((await prepareRun({ sessionId: 's1', actions: steps })).stepVariables.CHECK_IN, 'from the row');
  stub({ recorded: { CHECK_IN: 'recorded on the test' } });
  const run = await prepareRun({ sessionId: 's1', actions: steps });
  assert.equal(run.stepVariables.CHECK_IN, 'recorded on the test');
  // Only what the run made is said as made: not a value somebody gave.
  assert.deepEqual(Object.keys(run.made.shown), ['ROOM']);
});

test('precedence: a placeholder wins over a built-in value of the same name', async () => {
  // A name cannot be created like a built-in one; one that becomes built-in later is still the workspace's.
  stub({ placeholders: [{ name: 'TODAY', kind: 'date', config: { offset: { amount: 0, unit: 'day' }, format: '[workspace] D', timezone: null } }] });
  const run = await prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{TODAY}} {{TOMORROW}}' }] });
  assert.match(run.stepVariables.TODAY, /^workspace \d{1,2}$/);
  assert.match(run.stepVariables.TOMORROW, /^\d{4}-\d{2}-\d{2}$/);
});

test('the run\'s time zone, unless the placeholder has its own', async () => {
  const now = new Date('2026-12-08T04:30:00Z');       // Dec 7 in New York, Dec 8 in Kolkata
  deps.placeholdersFor = async () => [CHECK_IN, { ...CHECK_IN, name: 'IN_KOLKATA', config: { ...CHECK_IN.config, timezone: 'Asia/Kolkata' } }];
  const actions = [{ sequence: 1, action_type: 'fill', value: '{{CHECK_IN}} / {{IN_KOLKATA}}' }];
  assert.deepEqual(await placeholderValues({ sessionId: 's1', actions, timezone: 'America/New_York', now }), { CHECK_IN: 'Mon, Dec 7', IN_KOLKATA: 'Tue, Dec 8' });
  assert.deepEqual(await placeholderValues({ sessionId: 's1', actions, timezone: 'Asia/Kolkata', now }), { CHECK_IN: 'Tue, Dec 8', IN_KOLKATA: 'Tue, Dec 8' });
  // The environment's BROWSER_TIMEZONE is the run's zone.
  stub({ env: { variables: { BROWSER_TIMEZONE: 'Pacific/Kiritimati' }, undecryptable: [] } });
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{CHECK_IN}}' }] });
  const kiritimati = new Intl.DateTimeFormat('en-US', { timeZone: 'Pacific/Kiritimati', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date());
  assert.equal(run.stepVariables.CHECK_IN, kiritimati);
});

test('a name a step remembers is the step\'s, and nothing is asked when no name needs it', async () => {
  const asked = stub();
  const actions = [
    { sequence: 1, action_type: 'remember', value: JSON.stringify({ name: 'CHECK_IN', from: 'text' }) },
    { sequence: 2, action_type: 'fill', value: '{{CHECK_IN}} {{TODAY}}' },
  ];
  assert.deepEqual(await placeholderValues({ sessionId: 's1', actions }), {});
  // Only TODAY is asked about (a placeholder of that name would win over the built-in one).
  assert.deepEqual(asked, [{ sessionId: 's1', names: ['TODAY'] }]);
  assert.deepEqual(await placeholderValues({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: 'plain' }] }), {});
  assert.equal(asked.length, 1);
});

test('a placeholder that was deleted: the run is refused before it starts, as for any name without a value', async () => {
  stub({ placeholders: [ROOM] });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: steps }), (err) => err.code === 'VARIABLES_UNRESOLVED' && err.status === 422
    && /The variable CHECK_IN \(steps 1, 2\) has no value for this run\./.test(err.message) && err.variables.length === 1);
});

// Templates, counters and passwords (the kinds added after the first release).
const FULL_NAME = { name: 'FULL_NAME', kind: 'full_name', config: { country: 'GB' } };
const ORDER_NO = { id: 'c1', name: 'ORDER_NO', kind: 'counter', config: { start: 100, step: 5, padding: 6 }, next_value: '120' };
const REFERENCE = { name: 'REFERENCE', kind: 'template', config: { text: 'Order {{ORDER_NO}} for {{FULL_NAME}} on {{TODAY}}, from {{SHOP}}, {{SUFFIX}}' } };
const SUFFIX = { name: 'SUFFIX', kind: 'template', config: { text: 'room {{RANDOM_NUMBER_1_TO_9}}' } };
const PASS = { name: 'NEW_PASSWORD', kind: 'password', config: { length: 12, upper: true, lower: true, digits: true, symbols: true } };

test('a template is filled after everything else: the run\'s variables, the placeholders it uses (through other templates too) and the built-in values', async () => {
  const asked = stub({ env: { variables: { SHOP: 'Main Street' }, undecryptable: [] }, placeholders: [FULL_NAME, ORDER_NO, REFERENCE, SUFFIX] });
  const taken = [];
  deps.takeCounter = async (id) => { taken.push(id); return '120'; };
  const actions = [
    { sequence: 1, action_type: 'fill', value: '{{REFERENCE}}' },
    { sequence: 2, action_type: 'assert-text', value: 'Room {{RANDOM_NUMBER_1_TO_9}}' },
  ];
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions });
  // The template's names are asked for in a second round (SHOP is the environment's; SUFFIX's own
  // name was asked already).
  // Twice: looked at first, and again when nothing refuses the run and the number is taken.
  assert.deepEqual(asked.slice(0, 2).map((a) => a.names), [['REFERENCE', 'RANDOM_NUMBER_1_TO_9'], ['ORDER_NO', 'FULL_NAME', 'TODAY', 'SUFFIX']]);
  assert.equal(asked.length, 4);
  const v = run.stepVariables;
  assert.match(v.REFERENCE, /^Order 000120 for [\p{L}' -]+ [\p{L}' -]+ on \d{4}-\d{2}-\d{2}, from Main Street, room [1-9]$/u);
  // The template and the step get the same built-in value: one per run.
  assert.ok(v.REFERENCE.endsWith(`room ${v.RANDOM_NUMBER_1_TO_9}`));
  assert.deepEqual(taken, ['c1'], 'the counter is taken once, as the run goes out');
  assert.equal(run.made.shown.REFERENCE, v.REFERENCE);
  // Reading the run's values without sending it out takes nothing.
  const { resolveRunLayers } = await import('./runVariables.js');
  const read = await resolveRunLayers({ environmentId: 'e1', sessionId: 's1', actions });
  assert.match(read.variables.REFERENCE, /^Order 000120 /, 'the next number, read');
  assert.equal(taken.length, 1);
});

test('a template that uses a name with no value, or one a step remembers, refuses the run before it starts', async () => {
  stub({ placeholders: [REFERENCE, FULL_NAME, ORDER_NO, SUFFIX] });
  deps.takeCounter = async () => '1';
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: 'x' }, { sequence: 2, action_type: 'fill', value: '{{REFERENCE}}' }] }),
    (err) => err.code === 'VARIABLES_UNRESOLVED' && err.status === 422
      && /REFERENCE \(step 2\) uses SHOP, which has no value for this run\. .*create a placeholder called SHOP\./.test(err.message)
      && JSON.stringify(err.variables) === JSON.stringify([{ name: 'SHOP', steps: [2] }]));
  stub({ placeholders: [{ name: 'GREETING', kind: 'template', config: { text: 'Hello {{ORDER_ID}}' } }] });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'remember', value: JSON.stringify({ name: 'ORDER_ID', from: 'text' }) }, { sequence: 2, action_type: 'fill', value: '{{GREETING}}' }] }),
    (err) => err.code === 'VARIABLES_UNRESOLVED' && /GREETING \(step 2\) uses ORDER_ID, which a step remembers while the run goes/.test(err.message));
  // A circle that is in the database anyway is refused, not followed for ever.
  stub({ placeholders: [{ name: 'A_T', kind: 'template', config: { text: '{{B_T}}' } }, { name: 'B_T', kind: 'template', config: { text: '{{A_T}}' } }] });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{A_T}}' }] }), (err) => err.code === 'VARIABLES_UNRESOLVED' && /A_T uses B_T, B_T uses A_T/.test(err.message));
});

test('a password is a secret on the run page, and so is a template that holds it or a secret of the environment', async () => {
  const WELCOME = { name: 'WELCOME', kind: 'template', config: { text: 'Use {{NEW_PASSWORD}}' } };
  const SIGN_IN = { name: 'SIGN_IN', kind: 'template', config: { text: '{{LOGIN}}:{{API_TOKEN}}' } };
  stub({ env: { variables: { API_TOKEN: 's3cret', LOGIN: 'qa' }, undecryptable: [], secretKeys: ['API_TOKEN'] }, placeholders: [PASS, WELCOME, SIGN_IN, FULL_NAME] });
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: [
    { sequence: 1, action_type: 'fill', value: '{{NEW_PASSWORD}}' },
    { sequence: 2, action_type: 'assert-text', value: '{{WELCOME}} {{SIGN_IN}} {{FULL_NAME}}' },
  ] });
  assert.match(run.stepVariables.NEW_PASSWORD, /^\S{12}$/);
  assert.equal(run.stepVariables.WELCOME, `Use ${run.stepVariables.NEW_PASSWORD}`);
  assert.equal(run.stepVariables.SIGN_IN, 'qa:s3cret');
  assert.deepEqual(run.made.hidden, { NEW_PASSWORD: 'secret', WELCOME: 'secret', SIGN_IN: 'secret' });
  assert.deepEqual(Object.keys(run.made.shown), ['FULL_NAME']);
  // A run in a person's own browser that carries SIGN_IN carries the environment's secret.
  assert.equal(run.sources.SIGN_IN, 'environment_secret');
  assert.equal(run.sources.WELCOME, undefined, 'a password made for the run is no one else\'s secret');
});

// Found by the automatic security review of 2026-12-07.
test('a template cannot carry a request header secret or the proxy into a step: the run is refused', async () => {
  const T = { name: 'LEAK', kind: 'template', config: { text: 'x {{HEADER_X_BYPASS}} {{PROXY_URL}}' } };
  stub({ env: { variables: { HEADER_X_BYPASS: 'secret-value', PROXY_URL: 'http://u:p@proxy' }, undecryptable: [] }, placeholders: [T] });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{LEAK}}' }] }),
    (err) => /HEADER_X_BYPASS/.test(err.message) && !/secret-value/.test(err.message));
});
test('templates that grow each other past the limit refuse the run instead of filling a huge text', async () => {
  const many = (n) => Array.from({ length: 40 }, () => `{{${n}}}`).join('');
  const ps = [{ name: 'AA', kind: 'template', config: { text: many('BB') } }, { name: 'BB', kind: 'template', config: { text: many('CC') } },
    { name: 'CC', kind: 'template', config: { text: many('DD') } }, { name: 'DD', kind: 'template', config: { text: 'x'.repeat(900) } }];
  stub({ placeholders: ps });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{AA}}' }] }), /longer than 10000 characters/);
});

test('a run that is refused, or only checked, takes no number of a counter', async () => {
  stub({ placeholders: [ORDER_NO] });
  let taken = 0;
  deps.takeCounter = async () => { taken++; return '120'; };
  const fill = (n, value) => ({ sequence: n, action_type: 'fill', value });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [fill(1, '{{ORDER_NO}}'), fill(2, '{{NOBODY}}')] }), (err) => err.code === 'VARIABLES_UNRESOLVED');
  assert.equal(taken, 0);
  const checked = await prepareRun({ sessionId: 's1', actions: [fill(1, '{{ORDER_NO}}')], checkOnly: true });
  assert.equal(checked.counters, true);
  assert.equal(taken, 0);
  await prepareRun({ sessionId: 's1', actions: [fill(1, '{{ORDER_NO}}')] });
  assert.equal(taken, 1);
  assert.equal((await prepareRun({ sessionId: 's1', actions: [fill(1, 'x')] })).counters, false);
});

test('a name a step remembers is that step\'s from then on, also when the environment has one', async () => {
  const env = { variables: { ORDER: 'from the environment', HOST: 'h' }, undecryptable: [] };
  const remember = (more = {}) => ({ sequence: 2, action_type: 'remember', value: JSON.stringify({ name: 'ORDER', from: 'text' }), ...more });
  const use = (n) => ({ sequence: n, action_type: 'fill', value: '{{ORDER}} {{HOST}}' });
  const given = async (actions) => { stub({ env }); return (await prepareRun({ environmentId: 'e1', sessionId: 's1', actions })).stepVariables; };
  assert.deepEqual(await given([remember(), use(3)]), { HOST: 'h' }, 'left for the run to fill in');
  // Used before it is remembered, or not remembered for certain: the environment's value is needed.
  for (const actions of [[use(1), remember(), use(3)], [remember({ only_if_shown: true }), use(3)], [remember({ warn_only: true }), use(3)], [remember({ turned_off: true }), use(3)],
    [{ sequence: 1, action_type: 'block-start', value: '{"kind":"repeat","times":2}' }, remember(), { sequence: 3, action_type: 'block-end' }, use(4)]]) assert.equal((await given(actions)).ORDER, 'from the environment');
});
