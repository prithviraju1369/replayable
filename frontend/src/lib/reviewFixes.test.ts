import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runVerdict, computerWaitWords, COMPUTER_WAIT_TITLE } from './runTrace.js';
import { describeRoute, type RunRoute } from './runRoute.ts';
import { deleteDataSentence, browserSettingProblem } from './envWords.ts';

const route = (reason: string) => ({ place: 'none', reason, computer: null, waiting: false, cloud: reason, registered: 0, online: 0, ownOnly: true, kind: 'local', scope: 'loopback', plan: 'pro', hostedFeature: true, sharing: true, computers: 1, computersOnline: 0, mine: 1 }) as RunRoute;

test('a waiting run is explained in the words of the test page', () => {
  for (const why of ['localhost', 'private-address']) {
    const page = describeRoute(route(why), { extension: false }).detail;
    assert.ok(page.startsWith(computerWaitWords(why)), `${why}: ${page}`);
  }
  const queued = runVerdict({ status: 'queued', results: [], waitingFor: 'localhost' });
  assert.deepEqual([queued.title, queued.reason], [COMPUTER_WAIT_TITLE, computerWaitWords('localhost')]);
  assert.equal(runVerdict({ status: 'queued', results: [] }).title, 'Waiting to start');
});

test('a run whose browser went away says so, and one a person stopped names the person', () => {
  const failureReason = 'The browser was closed, or lost its connection, before the test finished.';
  const steps = [{ sequence: 1, status: 'passed' }, { sequence: 2, status: 'passed' }] as any[];
  const gone = runVerdict({ status: 'skipped', results: steps, expectedSteps: 5, failureReason, stopped: { by: null } });
  assert.deepEqual([gone.title, gone.reason], ['Stopped', `${failureReason} The last step it reported was 2 of 5. Run it again.`]);
  assert.match(runVerdict({ status: 'skipped', results: [], expectedSteps: 5, failureReason, stopped: { by: null } }).reason!, /It had not reported a step yet\. Run it again\.$/);
  assert.equal(runVerdict({ status: 'skipped', results: steps, expectedSteps: 5, failureReason: 'Stopped before it finished.', stopped: { by: 'Asha' } }).reason, 'Asha stopped it after step 2 of 5.');
});

test('the question before deleting data names what runs with it', () => {
  assert.equal(deleteDataSentence('dataset', 0, [], 0), 'No test or batch plan uses it, and no run used it.');
  const all = deleteDataSentence('dataset', 1, ['Nightly'], 12);
  assert.match(all, /1 test runs with its data/);
  assert.match(all, /batch plan “Nightly” uses it and will not run until other data is chosen\./);
  assert.match(all, /12 runs used it; their results stay\./);
  assert.match(deleteDataSentence('row', 2, ['A', 'B', 'C', 'D'], 0), /2 tests are set to run with it.*“A”, “B”, “C” and 1 more use it/);
});

test('a browser language and timezone the run would not know', () => {
  assert.equal(browserSettingProblem('BROWSER_TIMEZONE', 'Europe/Berlin'), null);
  assert.equal(browserSettingProblem('BROWSER_LOCALE', 'de-DE'), null);
  assert.match(browserSettingProblem('BROWSER_TIMEZONE', 'Not/AZone') || '', /not a timezone/);
  assert.match(browserSettingProblem('BROWSER_LOCALE', 'german please') || '', /not a browser language/);
  assert.equal(browserSettingProblem('PROXY_URL', 'x y'), null);
});
