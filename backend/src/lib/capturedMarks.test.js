// APP-SIDE.md 10a to 10d and 12 (2026-12-06): the marks the recorder will capture (typing over, where a
// drag took hold and let go, dropped files, "shown" a person can see) and a scroll by a distance. Each
// is a plain step field; a step holding one needs desktop app 1.1.39 and, in the person's own browser,
// recorder 1.0.30. Steps of today hold none and need nothing new.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { neededApp, neededAppFor, plainMark5, CODE_APP_3, CODE_APP_4, CODE_APP_5 } from './stepVersions.js';
import { recorderNeeds, browserNeeds, browserRefusal, RECORDER_5 } from './codeImport/stepCode.js';
import { typedFill, typedOverFill, typedSets, dropsTypingOver, withoutTypingOver, sanitizeClickPoint, sanitizeInsertedAction } from '../services/sessionService.js';
import { ACTION_STEP_COLUMNS, buildActionsInsert } from '../services/actionColumns.js';
import { SNAPSHOT_FIELDS, snapshotFromAction, withSnapshot } from '../services/runService.js';
import { mapActionToExport, mapExportToAction } from '../services/exportImportService.js';

const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const fill = (more = {}) => ({ action_type: 'fill', locator_value_1: '#name', value: 'Janet', ...more });
const drag = (type, clickPoint) => ({ action_type: type, locator_value_1: '#card', value: type === 'drag' ? '#list' : JSON.stringify({ dx: 40, dy: 0 }), ...(clickPoint !== undefined ? { click_point: clickPoint } : {}) });
const upload = (spec) => ({ action_type: 'upload', locator_value_1: '#drop', value: JSON.stringify({ files: [{ name: 'evening.png', type: 'image/png', size: 10 }], ...spec }) });
const has = (rules) => ({ action_type: 'assert-element-has', locator_value_1: '#card', value: JSON.stringify({ target: 'Product card', rules }) });
const scroll = (spec) => ({ action_type: 'scroll', value: JSON.stringify(spec) });
const either = (checks) => ({ action_type: 'assert-any', value: JSON.stringify({ checks }) });

// Every step that holds one of the new marks, and the same steps as they are stored today.
const MARKED = [
  ['typed over', fill({ typed: true, typed_over: true })],
  ['a drag with where it took hold and let go', drag('drag', { x: 0.1, y: 0.2, to: { x: 0.5, y: 0.05 } })],
  ['a drag with where it took hold', drag('drag', { x: 0.1, y: 0.2 })],
  ['a drag by a distance with where it was pressed', drag('drag-offset', { x: 0.9, y: 0.5 })],
  ['a drag point as stored text', drag('drag', '{"x":0,"y":1}')],
  ['dropped files', upload({ dropped: true })],
  ['"is visible" as a person sees it', has([{ kind: 'state', name: 'visible', seen: true }])],
  ['"is hidden" as a person sees it', has([{ kind: 'text', op: 'equals', value: 'x' }, { kind: 'state', name: 'hidden', seen: true }])],
  ['a scroll by a distance', scroll({ direction: 'down', amount: 300, by: true })],
  ['a scroll up by a distance', scroll({ direction: 'up', amount: 0, by: true })],
];
const TODAY = [
  ['a typed fill', fill({ typed: true })],
  ['a fill set in one go that says typed_over', fill({ typed: false, typed_over: true })],
  ['a click with where it landed', { action_type: 'click', locator_value_1: '#a', click_point: { x: 0.1, y: 0.2 } }],
  ['a drag', drag('drag')],
  ['a drag with a point that is no fraction', drag('drag', { x: 2, y: 0.5 })],
  ['a drag with no point at all', drag('drag', null)],
  ['a drag by a distance', drag('drag-offset')],
  ['an upload', upload({})],
  ['an upload that says dropped as a word', upload({ dropped: 'true' })],
  ['"is visible"', has([{ kind: 'state', name: 'visible' }])],
  ['"is hidden"', has([{ kind: 'state', name: 'hidden' }])],
  ['"is enabled" with the word', has([{ kind: 'state', name: 'enabled', seen: true }])],
  ['a text check that says "seen"', has([{ kind: 'text', op: 'equals', value: 'seen' }])],
  ['a scroll made on the test page', scroll({ direction: 'down', amount: 300 })],
  ['a recorded scroll', scroll({ x: 0, y: 1200 })],
  ['a scroll that says by as a word', scroll({ direction: 'down', amount: 300, by: 'true' })],
];

test('a step with a new mark needs desktop app 1.1.39; the same step as stored today needs nothing new', () => {
  assert.equal(CODE_APP_5, '1.1.39');
  for (const [what, step] of MARKED) assert.equal(neededApp([step]), CODE_APP_5, what);
  for (const [what, step] of TODAY) assert.equal(neededApp([step]), null, what);
  // Both places that pick a computer ask neededAppFor: it counts them as well.
  assert.equal(neededAppFor([MARKED[0][1]], { filled: true }), CODE_APP_5);
  assert.equal(CODE_APP_4, '1.1.38', 'never raised');
});

test('"shown" a person can see is one clause for the code\'s word and the rule\'s, also inside "Either … or …"', () => {
  // A step from code (batch 2) keeps its word.
  assert.equal(neededApp([{ action_type: 'assert-element-visible', code: { locator: { css: '.a' }, always: true, seen: true } }]), CODE_APP_5);
  // A recorded rule, as the value is stored (text) and as one check of an "Either … or …" holds it.
  assert.equal(neededApp([either([{ action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind: 'state', name: 'hidden', seen: true }] }) }, { action_type: 'assert-text-visible', value: 'Saved' }])]), CODE_APP_5);
  assert.equal(neededApp([either([{ action_type: 'assert-element-has', value: { rules: [{ kind: 'state', name: 'visible', seen: true }] } }, { action_type: 'assert-text-visible', value: 'Saved' }])]), CODE_APP_5);
  assert.equal(neededApp([either([{ action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind: 'state', name: 'hidden' }], target: 'seen' }) }, { action_type: 'assert-text-visible', value: 'seen' }])]), CODE_APP_3, 'what "Either … or …" needs by itself');
});

test('in the person\'s own browser a marked step needs recorder 1.0.30, and is refused with the one family of sentences', () => {
  assert.equal(RECORDER_5, '1.0.30');
  for (const [what, step] of MARKED) {
    assert.equal(recorderNeeds(step), RECORDER_5, what);
    assert.equal(plainMark5(step), true, what);
    assert.equal(browserNeeds(step), null, `${what}: never a step only a computer runs`);
  }
  for (const [what, step] of TODAY) { assert.equal(recorderNeeds(step), null, what); assert.equal(plainMark5(step), false, what); }
  // The row as the platform reads it (snake case) and as a recorder sends it (camel case).
  assert.equal(plainMark5({ actionType: 'fill', typed: true, typedOver: true }), true);
  const steps = [{ sequence: 1, action_type: 'navigate', url: 'https://x.test/' }, { sequence: 2, ...MARKED[0][1] }, { sequence: 3, ...MARKED[5][1] }];
  const refused = browserRefusal(steps, { recorder: '1.0.29' });
  assert.equal(refused.code, 'RECORDER_TOO_OLD');
  assert.deepEqual(refused.steps, [2, 3]);
  assert.match(refused.message, /^Step 2 of this test needs a newer Replayable Recorder \(1\.0\.30 or newer\) than the one in this Chrome \(1\.0\.29\)/);
  assert.equal(browserRefusal(steps, { recorder: '1.0.30' }), null);
  // The code's word is never done in the own browser, as batch 2 made it.
  assert.equal(browserNeeds({ action_type: 'assert-element-visible', code: { locator: { css: '.a' }, always: true, seen: true } }), 'never');
});

test('typing over is only ever said of a typed fill, in every shape the server takes', () => {
  assert.equal(typedOverFill({ actionType: 'fill', typed: true, typedOver: true }), true);
  assert.equal(typedOverFill({ action_type: 'fill', typed: true, typed_over: true }), true);
  assert.equal(typedOverFill({ actionType: 'fill', typed: false, typedOver: true }), false);
  assert.equal(typedOverFill({ actionType: 'click', typed: true, typedOver: true }), false);
  assert.equal(typedOverFill({ actionType: 'fill', typed: true, typedOver: 'true' }), false);
  assert.equal(typedFill({ actionType: 'fill', typed: true }), true);
  // A step pasted or inserted (the step clipboard's `typedOver`).
  assert.equal(sanitizeInsertedAction({ actionType: 'fill', locatorValues: ['#a'], value: 'x', typed: true, typedOver: true }).typedOver, true);
  assert.equal(sanitizeInsertedAction({ actionType: 'fill', locatorValues: ['#a'], value: 'x', typedOver: true }).typedOver, false);
});

test('the column is in every list a step goes through: copies, the recorder\'s insert, the steps of a run\'s job, the change, the run\'s snapshot', () => {
  assert.ok(ACTION_STEP_COLUMNS.includes('typed_over'));
  const { sql, params } = buildActionsInsert([{ src: { action_type: 'fill', typed: true, typed_over: true }, extra: { session_id: 's', sequence: 1 } }, { src: { action_type: 'click' }, extra: { session_id: 's', sequence: 2 } }]);
  const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(', ');
  const at = columns.indexOf('typed_over');
  assert.deepEqual([params[at], params[columns.length + at]], [true, false], 'a step copied keeps it; one without it is false, never null');
  const service = src('../services/sessionService.js');
  // getActionsBySession: what every run's job carries as its steps (includedTestsService.actionsForRun).
  assert.match(service, /input_type, value, visual_check_data, warn_only, only_if_shown, typed, typed_over, turned_off, extra_headers, frame_chain, click_point, code, known_fault, created_at, captured_at\n\s+FROM actions\n\s+WHERE session_id = \$1/);
  assert.match(src('../services/includedTestsService.js'), /sessionService\.getActionsBySession\(sessionId\)/);
  // The recorder's insert and the insert of pasted steps, each with a value for it.
  assert.match(service, /click_point, typed, typed_over\)/);
  assert.match(service, /typedFill\(action\),\s+typedOverFill\(action\)/);
  assert.match(service, /typed, code, typed_over\n/);
  // The change: only on a fill that is (or becomes) typed; RETURNING gives it back.
  const change = (fields) => { const sets = [], params = ['id']; const next = typedSets(fields, sets, params, 2); return { sets, params, next }; };
  assert.deepEqual(change({ typed_over: true }), { sets: ["typed_over = (action_type = 'fill' AND typed AND $2::boolean)"], params: ['id', true], next: 3 });
  assert.deepEqual(change({ typedOver: false }).params, ['id', false]);
  assert.deepEqual(change({ typed: true, typed_over: true }), { sets: ["typed = (action_type = 'fill' AND $2::boolean)", "typed_over = (action_type = 'fill' AND (action_type = 'fill' AND $2::boolean) AND $3::boolean)"], params: ['id', true, true], next: 4 });
  assert.deepEqual(change({ typed: false }).sets, ["typed = (action_type = 'fill' AND $2::boolean)", "typed_over = (typed_over AND (action_type = 'fill' AND $2::boolean))"], '"Enter the text in one go" takes the mark away');
  assert.deepEqual(change({ value: 'x' }), { sets: [], params: ['id'], next: 2 }, 'any other change leaves both alone');
  assert.match(service, /idx = typedSets\(fields, sets, params, idx\);/);
  assert.match(service, /warn_only, only_if_shown, typed, typed_over, turned_off, extra_headers, frame_chain, code, known_fault`/);
  // The run's snapshot: what the step was when it ran.
  assert.ok(SNAPSHOT_FIELDS.includes('typed_over'));
  assert.equal(snapshotFromAction(fill({ typed: true, typed_over: true })).typed_over, true);
  assert.equal(snapshotFromAction(fill()).typed_over, false);
  assert.equal(withSnapshot({ action_snapshot: snapshotFromAction(fill({ typed: true, typed_over: true })) }).typed_over, true);
  const runs = src('../services/runService.js');
  assert.equal(runs.match(/a\.typed, a\.typed_over/g).length, 2, 'the matrix and the results read it next to typed');
});

// A step from code says "over" in the code's own words (code.how.existing), which every engine obeys
// like the mark. The test page's switch once took only the mark away, so such a step went on typing
// over the field (routes/stepMarks.e2e.js does it against the database).
test('what takes typing over away takes the code\'s own word for it away too, and nothing else does', () => {
  for (const fields of [{ typed_over: false }, { typedOver: false }, { typed: false }, { typed: false, typed_over: true }, { typed: true, typed_over: false }, { typed_over: null }]) assert.equal(dropsTypingOver(fields), true, JSON.stringify(fields));
  for (const fields of [{ typed_over: true }, { typedOver: true }, { typed: true }, { typed: true, typed_over: true }, { value: 'x' }, { which: 2 }, {}, undefined]) assert.equal(dropsTypingOver(fields), false, JSON.stringify(fields));
  // Only that word leaves the code: a `how` it empties goes with it, any other word of `how` stays.
  const sql = withoutTypingOver('code');
  assert.match(sql, /c #>> '\{how,existing\}' IS DISTINCT FROM 'typedOver' THEN c /, 'a step that does not say it stays as it is, a recorded step\'s null included');
  assert.match(sql, /c -> 'how' = '\{"existing":"typedOver"\}'::jsonb THEN c - 'how' ELSE c #- '\{how,existing\}'/);
  assert.match(withoutTypingOver('$4'), /\(SELECT \(\$4\)::jsonb AS c\)/, 'on top of another change of the code in the same save');
  const service = src('../services/sessionService.js');
  assert.match(service, /if \(dropsTypingOver\(fields\)\) \{\n\s+const at = sets\.findIndex\(s => s\.startsWith\('code = '\)\);/);
});

test('a stored hash moves only for a step that holds the mark', () => {
  const hash = src('./stepHash.js');
  assert.match(hash, /CASE WHEN a\.typed_over THEN '\["over"\]'::jsonb ELSE '\[\]'::jsonb END/);
  assert.match(hash, /\|\| \$\{LATER\}`;/);
});

test('export and import carry typing over; a bundle of today imports as today', () => {
  const row = { sequence: 1, action_type: 'fill', locator_value_1: '#a', value: 'x', typed: true, typed_over: true };
  const back = mapExportToAction(mapActionToExport(row));
  assert.deepEqual([back.typed, back.typed_over], [true, true]);
  assert.equal(mapExportToAction({ sequence: 1, actionType: 'fill', locatorValue1: '#a', typed: true }).typed_over, false);
  assert.equal(mapExportToAction({ sequence: 1, actionType: 'fill', locatorValue1: '#a', typed: false, typedOver: true }).typed_over, false);
  assert.match(src('../services/exportService.js'), /\.\.\.\(a\.typed && a\.typed_over \? \{ typedOver: true \} : \{\}\)/);
});

test('where a drag let go is kept only as fractions, next to where it took hold', () => {
  assert.deepEqual(sanitizeClickPoint({ x: 0.1234, y: 0.5, w: 120, h: 40, to: { x: 0.5, y: 0.05 } }), { x: 0.123, y: 0.5, w: 120, h: 40, to: { x: 0.5, y: 0.05 } });
  assert.deepEqual(sanitizeClickPoint({ x: 0.1, y: 0.5, to: { x: 1.5, y: 0.05 } }), { x: 0.1, y: 0.5 });
  assert.deepEqual(sanitizeClickPoint({ x: 0.1, y: 0.5, to: { x: true, y: 0 } }), { x: 0.1, y: 0.5 });
  assert.deepEqual(sanitizeClickPoint({ x: 0.1, y: 0.5, to: { x: '', y: 0 } }), { x: 0.1, y: 0.5 });
  assert.deepEqual(sanitizeClickPoint({ x: 0.1, y: 0.5, to: 'there' }), { x: 0.1, y: 0.5 });
  assert.deepEqual(sanitizeClickPoint({ x: 0.1, y: 0.5, w: 30, h: 10 }), { x: 0.1, y: 0.5, w: 30, h: 10 }, 'a click as today');
  assert.equal(sanitizeClickPoint({ x: 2, y: 0.5, to: { x: 0.5, y: 0.5 } }), null);
});
