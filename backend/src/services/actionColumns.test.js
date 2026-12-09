import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTION_STEP_COLUMNS, buildActionsInsert } from './actionColumns.js';
import { mapActionToExport, mapExportToAction } from './exportImportService.js';

const src = {
  id: 'a1', session_id: 'old', sequence: 7, action_type: 'assert-text-visible', url: 'https://x', locator_type: 'css',
  locator_value_1: '#a', locator_value_2: null, input_type: null, value: 'Hello',
  visual_check_data: { label: 'Card' }, warn_only: true, extra_headers: { 'X-Step': '1' },
  client_id: 'c-1', created_at: 'then',
};

test('every derived session copies warn_only and extra_headers (shared column list)', () => {
  assert.ok(ACTION_STEP_COLUMNS.includes('warn_only') && ACTION_STEP_COLUMNS.includes('extra_headers'));
  const { sql, params } = buildActionsInsert([{ src, extra: { session_id: 'new', sequence: 1, source_action_id: src.id } }]);
  const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(', ');
  const row = Object.fromEntries(columns.map((c, i) => [c, params[i]]));
  assert.equal(row.session_id, 'new');
  assert.equal(row.sequence, 1);
  assert.equal(row.source_action_id, 'a1');
  assert.equal(row.warn_only, true);
  assert.equal(row.extra_headers, '{"X-Step":"1"}');
  assert.equal(row.visual_check_data, '{"label":"Card"}');
  assert.equal(row.value, 'Hello');
  // The recorder's idempotency key and the original's identity are not carried over.
  assert.ok(!columns.includes('client_id') && !columns.includes('id') && !columns.includes('created_at'));
  assert.equal(params.length, columns.length);
  assert.match(sql, /RETURNING id$/);
});

test('buildActionsInsert: overrides replace step columns, several rows share one statement, missing flags default', () => {
  const plain = { action_type: 'click', locator_value_1: '#b' };
  const { sql, params } = buildActionsInsert([
    { src, extra: { session_id: 's', sequence: 1, value: '{{NAME}}', url: 'https://staging/x' } },
    { src: plain, extra: { session_id: 's', sequence: 2, value: null, url: null } },
  ], { returning: null });
  const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(', ');
  assert.equal(params.length, columns.length * 2);
  const first = Object.fromEntries(columns.map((c, i) => [c, params[i]]));
  const second = Object.fromEntries(columns.map((c, i) => [c, params[columns.length + i]]));
  assert.equal(first.value, '{{NAME}}');
  assert.equal(first.url, 'https://staging/x');
  assert.equal(second.warn_only, false);
  assert.equal(second.extra_headers, null);
  assert.equal(columns.filter(c => c === 'value').length, 1);
  assert.ok(!/RETURNING/.test(sql));
});

test('export and import round-trip warnOnly and extraHeaders; older bundles import with the defaults', () => {
  const exported = mapActionToExport(src);
  assert.equal(exported.warnOnly, true);
  assert.deepEqual(exported.extraHeaders, { 'X-Step': '1' });
  assert.equal(exported.actionType, 'assert-text-visible');
  const back = mapExportToAction(exported);
  assert.equal(back.warn_only, true);
  assert.deepEqual(back.extra_headers, { 'X-Step': '1' });
  const legacy = mapExportToAction({ sequence: 1, actionType: 'click', locatorValue1: '#a' });
  const { sql, params } = buildActionsInsert([{ src: legacy, extra: { session_id: 's', sequence: 1 } }]);
  const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(', ');
  assert.equal(params[columns.indexOf('warn_only')], false);
  assert.equal(params[columns.indexOf('extra_headers')], null);
});

test('a known fault goes wherever the step goes: a copy and an export take it along, an import keeps only what it is made of', () => {
  const marked = { ...src, known_fault: { why: 'Sorting does nothing for problem_user (BUG-123)' } };
  const { sql, params } = buildActionsInsert([{ src: marked, extra: { session_id: 'new', sequence: 1 } }, { src, extra: { session_id: 'new', sequence: 2 } }]);
  const columns = sql.match(/\(([^)]+)\) VALUES/)[1].split(', ');
  assert.equal(params[columns.indexOf('known_fault')], '{"why":"Sorting does nothing for problem_user (BUG-123)"}');
  assert.equal(params[columns.length + columns.indexOf('known_fault')], null, 'a step without one stays without');
  const exported = mapActionToExport(marked);
  assert.deepEqual(exported.knownFault, { why: 'Sorting does nothing for problem_user (BUG-123)' });
  assert.deepEqual(mapExportToAction(exported).known_fault, { why: 'Sorting does nothing for problem_user (BUG-123)' });
  // A file written by hand: only what a known fault is made of, on one line; a key in it, or too few words, is none.
  assert.deepEqual(mapExportToAction({ ...exported, knownFault: { why: 'Sorting  does\nnothing', extra: '<script>', mayPass: true } }).known_fault, { why: 'Sorting does nothing', mayPass: true });
  for (const bad of [{ why: 'short' }, { why: 'fails with ghp_abcdefghijklmnopqrstuvwxyz0123456789' }, 'text', [1]]) assert.equal(mapExportToAction({ ...exported, knownFault: bad }).known_fault, null, JSON.stringify(bad));
  assert.equal(mapExportToAction({ sequence: 1, actionType: 'click' }).known_fault, null, 'an older bundle has none');
});
