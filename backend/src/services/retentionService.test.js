import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodsFor } from './retentionService.js';
import { capabilities } from '../lib/capabilities.js';

test('periodsFor: the plan\'s periods; heavy data never outlives the results it belongs to', () => {
  assert.deepEqual(periodsFor(capabilities({})), { results: null, networkLogs: 90, screenshots: 365 }, 'nothing set: results kept');
  assert.deepEqual(periodsFor(capabilities({ KEEP_RESULTS_DAYS: '60' })), { results: 60, networkLogs: 60, screenshots: 60 });
  assert.deepEqual(periodsFor(capabilities({ KEEP_NETWORK_LOGS_DAYS: '7', KEEP_SCREENSHOTS_DAYS: '30' })), { results: null, networkLogs: 7, screenshots: 30 });
  assert.deepEqual(periodsFor({ keep: { results: 10, networkLogs: 30, screenshots: null } }), { results: 10, networkLogs: 10, screenshots: 10 });
  assert.deepEqual(periodsFor({ keep: { results: null, networkLogs: null, screenshots: null } }), { results: null, networkLogs: null, screenshots: null });
  assert.deepEqual(periodsFor({}), { results: null, networkLogs: null, screenshots: null }, 'a plan that says nothing keeps everything');
});
