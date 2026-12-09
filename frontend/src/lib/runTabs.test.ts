import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTab, runTabCounts, RUN_TABS } from './runTabs.ts';
import { countsAsPassed } from './passRate.ts';

test('a run that passed with a known issue, or checked nothing, has a tab of its own, named as the verdict names it', () => {
  const runs = [
    { status: 'completed' }, { status: 'completed', known_fault: { at: [6], why: 'Sorting does nothing (BUG-123)' } },
    { status: 'completed', no_checks: true }, { status: 'completed', warned_count: 1 }, { status: 'failed' }, { status: 'failed', known_fault: { at: [6], why: 'x' } }, { status: 'running' },
  ];
  assert.deepEqual(runs.map(runTab), ['completed', 'knownFault', 'nothing', 'warnings', 'failed', 'failed', 'running']);
  const c = runTabCounts(runs);
  assert.deepEqual([c.all, c.completed, c.knownFault, c.nothing, c.warnings, c.failed, c.running, c.queued], [7, 1, 1, 1, 1, 2, 1, undefined]);
  // The pass rate (lib/passRate.ts) counts "Passed" and "Passed with a known issue" together, and not the run that checked nothing.
  assert.equal(runs.filter(countsAsPassed).length, c.completed + c.knownFault + c.warnings);
  // The amber tabs are said only while there is such a run; their dot is amber.
  assert.deepEqual(RUN_TABS.filter(t => !t.always).map(t => [t.label, t.dot]), [['Passed with a known issue', 'warned'], ['Nothing checked', 'warned'], ['Passed with warnings', 'warned']]);
});
