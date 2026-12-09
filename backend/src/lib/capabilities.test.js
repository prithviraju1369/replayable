// Replayable has no plans: every workspace has every feature, and the only limits are the
// operator's own settings in .env.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capabilities, hasFeature, FEATURES, hostedCapParams, hostedCapSql } from './capabilities.js';

test('every feature is on for every workspace, with no counts', () => {
  const c = capabilities({});
  for (const f of FEATURES) { assert.equal(c.features[f], true, f); assert.equal(hasFeature('any', f), true, f); }
  assert.equal(hasFeature('any', 'no-such-feature'), false);
  assert.deepEqual([c.caps.seats, c.caps.projects, c.caps.batchSize], [null, null, null]);
});

test('what is kept and how many cloud runs at once come from the operator\'s settings', () => {
  assert.deepEqual(capabilities({}).keep, { results: null, networkLogs: 90, screenshots: 365 });
  const set = capabilities({ KEEP_RESULTS_DAYS: '30', KEEP_NETWORK_LOGS_DAYS: '7', KEEP_SCREENSHOTS_DAYS: '14', CLOUD_RUNS_AT_ONCE: '3' });
  assert.deepEqual(set.keep, { results: 30, networkLogs: 7, screenshots: 14 });
  assert.equal(set.caps.concurrentHostedRuns, 3);
  assert.equal(hostedCapParams({ CLOUD_RUNS_AT_ONCE: '3' }).cap, 3);
  assert.ok(hostedCapParams({}).cap >= 1000, 'unset: no practical limit');
  assert.equal(hostedCapSql('o.id', '$2'), "(($2::jsonb ->> 'cap')::int)");
});
