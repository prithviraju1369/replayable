import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeByKind } from './byKind.js';
import { sanitizeInsertedAction } from '../services/sessionService.js';
import { ACTION_STEP_COLUMNS, buildActionsInsert } from '../services/actionColumns.js';
import { mapActionToExport, mapExportToAction } from '../services/exportImportService.js';

const KIND = {
  of: "//button[@aria-label='Open details for The Lindenhof']",
  selectors: ["//div[@data-testid='card']//button[starts-with(@aria-label, 'Open details for ')]"],
  where: [{ at: 0, fromEnd: 0, lists: 1 }], up: 3, names: ['The Lindenhof'], name: 'The Lindenhof', item: 'The Lindenhof',
  reads: { from: 'aria-label', start: 'Open details for ', end: '' }, nameAt: [0, 0],
};

test('what a recorder says of a step\'s kind is kept as it is', () => {
  assert.deepEqual(sanitizeByKind(KIND), KIND);
  assert.deepEqual(sanitizeByKind(JSON.stringify({ ...KIND, only: true })), { ...KIND, only: true });
});

test('what cannot find anything is no kind, and nothing else rides along', () => {
  for (const bad of [null, 'x', [], {}, { ...KIND, selectors: [] }, { ...KIND, of: '' }, { ...KIND, selectors: ['javascript:alert(1)', '#a', 5] }]) assert.equal(sanitizeByKind(bad), null);
  const out = sanitizeByKind({ ...KIND, extra: 'x', only: 'yes', reads: { from: 'onclick', start: 'a' }, up: -4, where: 'no', names: [1, 'Oak'], nameAt: 'x' });
  assert.deepEqual(Object.keys(out).sort(), ['item', 'name', 'names', 'of', 'selectors', 'up', 'where']);
  assert.deepEqual([out.up, out.where, out.names], [0, [{ at: 0, fromEnd: 0, lists: 1 }], ['Oak']]);
});

test('it goes where a step goes: pasted, copied, exported and imported', () => {
  assert.deepEqual(sanitizeInsertedAction({ actionType: 'click', locatorValues: [KIND.of], byKind: KIND }).byKind, KIND);
  assert.ok(ACTION_STEP_COLUMNS.includes('by_kind'));
  const { sql, params } = buildActionsInsert([{ src: { action_type: 'click', by_kind: KIND }, extra: { session_id: 's', sequence: 1 } }]);
  assert.equal(params[sql.match(/\(([^)]+)\) VALUES/)[1].split(', ').indexOf('by_kind')], JSON.stringify(KIND));
  const out = mapActionToExport({ sequence: 1, action_type: 'click', by_kind: KIND });
  assert.deepEqual(out.byKind, KIND);
  assert.deepEqual(mapExportToAction(out).by_kind, KIND);
  assert.equal(mapExportToAction({ actionType: 'click' }).by_kind, null);
});
