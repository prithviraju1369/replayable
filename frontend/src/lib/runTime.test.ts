import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTookMs, runsTookMs } from './runTime.ts';
import { formatDuration } from './utils.ts';

const at = (s: number) => new Date(Date.UTC(2026, 11, 30, 10, 0, s)).toISOString();
const run = (from: number | null, to: number | null) => ({ started_at: from == null ? null : at(from), completed_at: to == null ? null : at(to) });

test('a run took the time from its start to its end; one that did not start or end has none', () => {
  assert.equal(runTookMs(run(5, 54)), 49_000);
  assert.equal(runTookMs(run(5, null)), null);
  assert.equal(runTookMs(run(null, 54)), null);
});

test('runs side by side are not added up, and one that never started does not count', () => {
  assert.equal(runsTookMs([run(0, 30), run(10, 45), run(null, 300)]), 45_000);
  assert.equal(runsTookMs([]), null);
});

test('a time reads in whole words of seconds, minutes and hours', () => {
  assert.deepEqual([320, 4_900, 49_000, 59_700, 119_600, 125_000, 3_600_000, 4_320_000].map(formatDuration),
    ['320 ms', '4.9 s', '49 s', '1 min', '2 min', '2 min 5 s', '1 h', '1 h 12 min']);
});
