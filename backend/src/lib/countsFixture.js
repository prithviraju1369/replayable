// One test and one run of it, with what every counter must say of them (the QA-terms review of
// 2026-12-07, N2: a spacing check was a step on some screens and not on others, so one test read as
// 19 steps, 18 steps and "18 steps · 1 design check"). A spacing check and a design check ARE steps
// and ARE checks, everywhere. Fed to the dashboard's counters (frontend/src/lib/runCounts.test.ts)
// and to the server's, in code and in SQL (services/runCounts.e2e.js): the numbers below are the
// only ones any of them may give.

const step = (action_type, status = 'passed', more = {}) => ({ action_type, value: null, status, ...more });

/** The steps in order; `status` is how each did in the run. */
export const ONE_TEST = [
  step('navigate'), step('fill'), step('fill'), step('click'), step('click'),
  step('assert-url-contains'), step('assert-page-health'), step('assert-accessible'),
  step('spacing-check', 'failed', { visual_check_data: { element1Text: 'Remove', element2Text: 'Add to cart', expectedH: 395, tolerance: 4 } }),
  step('assert-element-has'),
  step('click'), step('click'), step('fill'), step('fill'), step('fill'), step('click'), step('click'),
  step('assert-element-has'),
  step('visual-check', 'passed', { visual_check_data: { label: 'Back Home' } }),
].map((s, i) => ({ sequence: i + 1, ...s }));

export const EXPECTED = { steps: 19, actions: 12, checks: 7, checksPassed: 6, checksFailed: 1, stepsPassed: 18, stepsFailed: 1 };
export const EXPECTED_LINE = '19 steps (12 actions, 7 checks) · checks: 6 passed, 1 failed';
