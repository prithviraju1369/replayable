// The tests list row: the last finished run is nested, the flat columns stay inside.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toSessionListRow } from './sessionService.js';

test('toSessionListRow: a test that never finished a run has last_run null', () => {
  const row = toSessionListRow({ id: 's1', title: 'Checkout', tags: null, last_run_id: null, last_run_status: null, last_run_at: null });
  assert.equal(row.last_run, null);
  assert.deepEqual(row.tags, []);
  assert.equal('last_run_id' in row, false);
  assert.equal('last_run_status' in row, false);
  assert.equal('last_run_at' in row, false);
});

test('toSessionListRow: the last finished run is nested with its status and time', () => {
  const at = new Date('2026-11-14T10:00:00Z');
  const row = toSessionListRow({ id: 's1', tags: ['smoke'], last_run_id: 'r9', last_run_status: 'failed', last_run_at: at });
  assert.deepEqual(row.last_run, { id: 'r9', status: 'failed', at });
  assert.deepEqual(row.tags, ['smoke']);
});

test('toSessionListRow: the last run says how many of its steps were checks, and the flat column does not leave', () => {
  const row = toSessionListRow({ id: 's1', last_run_id: 'r9', last_run_status: 'completed', last_run_at: null, last_run_check_count: 0 });
  assert.deepEqual(row.last_run, { id: 'r9', status: 'completed', at: null, check_count: 0 });
  assert.equal('last_run_check_count' in row, false);
});

test('toSessionListRow: lineage flags are booleans whatever the aggregate returned', () => {
  const row = toSessionListRow({ id: 's1', is_split_child: true, is_merge_child: null, has_split_children: null, has_merge_children: true });
  assert.deepEqual(row.lineage, { isSplitChild: true, isMergeChild: false, hasSplitChildren: false, hasMergeChildren: true });
});
