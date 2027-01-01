import test from 'node:test';
import assert from 'node:assert/strict';
import { describeRoute, awaitsThisComputer, routeQuery, queuedSaying, CLOUD_GRACE_SECONDS, type RunRoute, type RouteComputer } from './runRoute.ts';

const pc = (over: Partial<RouteComputer> = {}): RouteComputer => ({ id: 'c1', name: 'MacBook-Pro', mine: true, ownerName: 'Me', busy: false, ...over });
const route = (over: Partial<RunRoute> = {}): RunRoute => ({
  place: 'computer', reason: 'own', computer: pc(), waiting: false, cloud: null, registered: 1, online: 1, ownOnly: false,
  kind: 'any', scope: 'public', sharing: true, computers: 1, computersOnline: 1, mine: 1, ...over,
});
const none = (over: Partial<RunRoute> = {}) => route({ place: 'none', reason: 'no-computer', computer: null, cloud: null, online: 0, kind: 'local', sharing: false, computersOnline: 0, ...over });
const WEB = { extension: false };

test('my own idle computer: said by name, and that it costs nothing', () => {
  const s = describeRoute(route(), WEB);
  assert.equal(s.title, 'Runs on your computer');
  assert.match(s.detail, /MacBook-Pro is online and idle/); assert.match(s.detail, /as many tests there as you like/);
  assert.deepEqual([s.place, s.canRun, s.execution, s.tone], ['computer', true, 'auto', 'ok']);
});

test('a teammate\'s computer is named with its person; a computer that is nobody\'s by its name alone', () => {
  const mate = describeRoute(route({ reason: 'teammate', computer: pc({ mine: false, ownerName: 'Asha', name: 'asha-mbp' }) }), WEB);
  assert.equal(mate.title, "Runs on Asha's computer"); assert.match(mate.detail, /screenshots are uploaded/);
  const shared = describeRoute(route({ reason: 'shared', computer: pc({ mine: false, ownerName: null, name: 'build-box' }) }), WEB);
  assert.equal(shared.title, 'Runs on build-box');
});

test('a busy computer: the run waits, and can still be started', () => {
  const s = describeRoute(route({ reason: 'busy', waiting: true, computer: pc({ busy: true }), kind: 'local' }), WEB);
  assert.equal(s.title, 'Runs on your computer (MacBook-Pro) when it is free');
  assert.match(s.detail, /starts when that one ends/);
  assert.deepEqual([s.tone, s.canRun, s.execution], ['wait', true, 'auto']);
});

test('the cloud: at once when no computer is online, after the grace when they are busy', () => {
  const busy = describeRoute(route({ place: 'cloud', reason: 'computers-busy', computer: pc({ busy: true }) }), WEB);
  assert.equal(busy.title, 'Runs on whichever is free first');
  assert.match(busy.detail, new RegExp(`after ${CLOUD_GRACE_SECONDS} seconds`)); assert.match(busy.detail, /^Your computer \(MacBook-Pro\) is running another test/);
  const off = describeRoute(route({ place: 'cloud', reason: 'no-computer', computer: null, computersOnline: 0 }), WEB);
  assert.equal(off.title, 'Runs in the cloud'); assert.match(off.detail, /None of your computers is online/); assert.deepEqual(off.actions, ['open-app']);
  const never = describeRoute(route({ place: 'cloud', reason: 'no-computer', computer: null, computers: 0, computersOnline: 0 }), WEB);
  assert.match(never.detail, /To run it on a computer of yours instead, open the desktop app/);
  assert.equal(describeRoute(route({ place: 'cloud', reason: 'cloud', computer: null, kind: 'hosted' }), WEB).detail, "On the server's own runner.");
  // The computer is online: what is missing is the browser, and the sentence says that.
  const fox = describeRoute(route({ place: 'cloud', reason: 'engine-missing', computer: null }), WEB);
  assert.match(fox.detail, /not installed on a computer of yours that is online/); assert.doesNotMatch(fox.detail, /None of your computers/);
  assert.deepEqual(describeRoute(none({ reason: 'engine-missing' }), WEB).actions, ['where-tests-run']);
});

test('nothing can take it: this browser is the last resort, only with the extension and only when the person may', () => {
  const b = describeRoute(none(), { extension: true });
  assert.deepEqual([b.place, b.execution, b.canRun, b.browserOffered], ['browser', 'browser', true, false]);
  assert.match(b.detail, /^No computer of yours is online\. The Replayable Recorder extension replays it/);
  for (const ctx of [{ extension: false }, { extension: true, browserRefused: 'private values' }, { extension: true, browserPossible: false }]) {
    const s = describeRoute(none(), ctx);
    assert.deepEqual([s.place, s.canRun, s.execution, s.tone], ['none', false, null, 'stop'], JSON.stringify(ctx));
  }
});

test('nothing can run: says so and asks for the desktop app, by what is missing', () => {
  const noComputer = describeRoute(none({ computers: 0, registered: 0 }), WEB);
  assert.equal(noComputer.title, 'One step left: choose where to run this test');
  assert.equal(describeRoute(none({ computers: 0, registered: 0 }), { ...WEB, general: true }).title, 'One step left: choose where to run your tests');
  assert.match(noComputer.detail, /get the Replayable app, open it and sign in/); assert.doesNotMatch(noComputer.detail, /free|minutes/);
  assert.deepEqual(noComputer.actions, ['get-app', 'open-app', 'get-extension']);
  const offline = describeRoute(none(), WEB);
  assert.equal(offline.title, 'Open the app to run this test'); assert.match(offline.detail, /not connected right now\. Open the Replayable app on it/); assert.equal(offline.actions[0], 'open-app');
  const notMine = describeRoute(none({ registered: 0, computers: 1 }), WEB);
  assert.match(notMine.detail, /None of the connected computers is yours/);
  assert.match(describeRoute(none({ reason: 'localhost', cloud: 'localhost', scope: 'loopback' }), WEB).detail, /localhost\), so only that computer can run it/);
  assert.match(describeRoute(none({ reason: 'private-address', cloud: 'private-address', scope: 'private' }), WEB).detail, /your own network, which the cloud cannot reach/);
  // The server's own runner is not running: said, with who can start it and how.
  const off = describeRoute(none({ reason: 'runner-off', cloud: null, kind: 'any' }), WEB);
  assert.deepEqual([off.place, off.canRun, off.title], ['none', false, 'Nothing can run this test now']);
  assert.match(off.detail, /own runner is not running, and no computer of yours is online.*docker compose up -d runner/);
  const onlyIt = describeRoute(none({ reason: 'runner-off', cloud: null, kind: 'hosted' }), WEB);
  assert.match(onlyIt.detail, /Only it can take this run/); assert.deepEqual(onlyIt.actions, []);
  assert.match(describeRoute(none({ reason: 'runner-off', cloud: null, kind: 'any' }), { extension: true }).detail, /^The server's own runner is not running/);
  // Where one browser window cannot do it, the extension is not suggested.
  assert.ok(!describeRoute(none(), { extension: false, browserPossible: false }).actions.includes('get-extension'));
});

test('inside the desktop app the notice is about this computer\'s own state', () => {
  const w = (state: string, error: string | null = null, keyError: string | null = null) => ({ extension: false, desktopWorker: { state, error, keyError } });
  assert.equal(describeRoute(none(), w('stopped')).title, 'Test runs on this computer are paused');
  assert.deepEqual(describeRoute(none(), w('stopped')).actions, ['where-tests-run']);
  assert.equal(describeRoute(none(), w('starting')).title, 'This computer is getting ready');
  assert.equal(describeRoute(none(), w('starting')).tone, 'wait');
  assert.equal(describeRoute(none(), w('running')).title, 'This computer is connecting');
  assert.equal(describeRoute(none(), w('crashed', 'Could not start the test engine: x')).detail, 'Could not start the test engine: x');
  assert.equal(describeRoute(none(), w('stopped', null, 'Only an owner or admin can allow')).detail, 'Only an owner or admin can allow');
});

test('inside the desktop app, a run the cloud takes says why this computer does not', () => {
  // The platform sees no computer online, and the cloud takes the run.
  const toCloud = route({ place: 'cloud', reason: 'no-computer', computer: null, online: 0, computersOnline: 0 });
  const w = (state: string, error: string | null = null, keyError: string | null = null, connecting = false) => ({ extension: false, desktopWorker: { state, error, keyError }, connecting });
  // On the web nothing changes: the person is told to open the app.
  assert.equal(describeRoute(toCloud, WEB).title, 'Runs in the cloud');
  assert.deepEqual(describeRoute(toCloud, WEB).actions, ['open-app']);
  // Just opened: the engine runs and is on its way to the platform. The run is not sent away.
  const moment = describeRoute(toCloud, w('running', null, null, true));
  assert.equal(moment.title, 'This computer is connecting');
  assert.deepEqual([moment.place, moment.canRun, moment.execution, moment.tone], ['computer', false, null, 'wait']);
  // The moment is over and it still has not connected: the cloud takes it, and the reason is said.
  const stuck = describeRoute(toCloud, w('running'));
  assert.equal(stuck.title, 'Runs in the cloud, not on this computer');
  assert.match(stuck.detail, /running but has not reached Replayable/);
  assert.deepEqual([stuck.place, stuck.canRun, stuck.execution], ['cloud', true, 'auto']);
  assert.deepEqual(stuck.actions, ['where-tests-run']);
  // Paused, getting ready, stopped, could not start: each said as what it is, never "open the desktop app".
  assert.match(describeRoute(toCloud, w('stopped')).detail, /^Test runs on this computer are paused\. Resume them on Where tests run/);
  assert.equal(describeRoute(toCloud, w('starting')).title, 'Runs in the cloud while this computer gets ready');
  assert.match(describeRoute(toCloud, w('crashed')).detail, /stopped unexpectedly/);
  const failed = describeRoute(toCloud, w('stopped', 'Could not prepare the browser (code 1)'));
  assert.match(failed.detail, /^This computer cannot run it yet\. Could not prepare the browser \(code 1\)\. Until that is solved, this run goes to the server's own runner/);
  assert.match(describeRoute(toCloud, w('stopped', null, 'Only an owner or admin can allow this computer.')).detail, /allow this computer\. Until that is solved/);
  // A failure is never waited for, whatever the moment.
  assert.equal(describeRoute(toCloud, w('running', 'x', null, true)).place, 'cloud');
  for (const state of ['stopped', 'starting', 'running', 'crashed']) assert.ok(!describeRoute(toCloud, w(state)).actions.includes('open-app'), state);
  // Its engine runs and the platform sees a computer online: it is connected, so nothing is said about connecting.
  assert.equal(describeRoute({ ...toCloud, computersOnline: 1 }, w('running')).title, 'Runs in the cloud');
  // A run that is the cloud's by its nature (BrowserStack) is not about this computer.
  assert.equal(describeRoute({ ...toCloud, kind: 'hosted' }, w('stopped')).title, 'Runs in the cloud');
  // Another reason for the cloud (the computer is busy) keeps its own sentence.
  assert.equal(describeRoute(route({ place: 'cloud', reason: 'computers-busy', computer: pc({ busy: true }) }), w('running')).title, 'Runs on whichever is free first');
});

test('inside the desktop app, one person with several computers: this one is "this computer", another is named with the reason', () => {
  const w = (state: string, error: string | null = null) => ({ extension: false, desktopWorker: { state, error, keyError: null }, thisComputer: 'CPC-PC' });
  // The platform sends it to the computer the person is at.
  const here = describeRoute(route({ computer: pc({ name: 'cpc-pc' }) }), w('running'));
  assert.equal(here.title, 'Runs on this computer');
  assert.match(here.detail, /as many tests there as you like/);
  // It sends it to their other computer: said by name, with why this one is not taking it
  // and what happens to the screenshots.
  const other = describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }) }), w('stopped', 'Could not prepare the browser (code 1)'));
  assert.equal(other.title, 'Runs on your other computer, MacBook-Pro');
  assert.equal(other.detail, 'This computer cannot run it yet. Could not prepare the browser (code 1). MacBook-Pro is online and idle, so the run goes there. Its screenshots are uploaded so that you can see them here.');
  assert.deepEqual([other.place, other.canRun, other.actions.join()], ['computer', true, 'where-tests-run']);
  assert.match(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }) }), w('stopped')).detail, /^Test runs on this computer are paused\. MacBook-Pro is online/);
  assert.match(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }) }), w('running')).detail, /^This computer is running another test or still connecting\./);
  // A plan where screenshots are not kept online: they stay there, and that is said.
  assert.match(describeRoute(route({ sharing: false, computer: pc({ name: 'MacBook-Pro' }) }), w('stopped')).detail, /Its screenshots stay on that computer\.$/);
  // On the web nothing is known about "this computer".
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }) }), WEB).title, 'Runs on your computer');
  // The question carries the computer it is asked on.
  assert.equal(routeQuery({ sessionId: 's1', from: 'CPC PC' }), '?sessionId=s1&from=CPC%20PC');
});

test('inside the desktop app while this computer is getting ready: the run waits for it, and where it goes after that is said', () => {
  const w = (state: string, error: string | null = null) => ({ extension: false, desktopWorker: { state, error, keyError: null }, thisComputer: 'CPC-PC' });
  // The person's other computer would have taken it a second later.
  const other = describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }), hold: 90 }), w('starting'));
  assert.equal(other.title, 'Runs on this computer when it is ready');
  assert.equal(other.detail, 'This computer is getting ready: the first start downloads the test browser, which takes about a minute. The run waits for it. If it is not ready after 90 seconds, the run goes to your other computer, MacBook-Pro.');
  assert.deepEqual([other.place, other.canRun, other.execution, other.tone], ['computer', true, 'auto', 'ok']);
  // So would the cloud, or a teammate's computer.
  assert.match(describeRoute(route({ place: 'cloud', reason: 'no-computer', computer: null, online: 0, computersOnline: 0, hold: 90 }), w('starting')).detail, /after 90 seconds, the run goes to the cloud \(the server’s own runner\)\.$/);
  assert.match(describeRoute(route({ reason: 'teammate', computer: pc({ mine: false, ownerName: 'Asha', name: 'asha-mbp' }), hold: 90 }), w('starting')).detail, /the run goes to Asha's computer \(asha-mbp\)\.$/);
  // The server does not hold it (an older server, a run only the cloud takes, Firefox): what was said before stands.
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }) }), w('starting')).title, 'Runs on your other computer, MacBook-Pro');
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }), hold: 0 }), w('starting')).title, 'Runs on your other computer, MacBook-Pro');
  // It is not getting ready (paused, could not start): nothing waits for it.
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }), hold: 90 }), w('stopped')).title, 'Runs on your other computer, MacBook-Pro');
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }), hold: 90 }), w('starting', 'Could not prepare the browser (code 1)')).title, 'Runs on your other computer, MacBook-Pro');
  // On the web there is no "this computer".
  assert.equal(describeRoute(route({ computer: pc({ name: 'MacBook-Pro' }), hold: 90 }), WEB).title, 'Runs on your computer');
  // The question says that this computer is getting ready, and only with its name.
  assert.equal(routeQuery({ sessionId: 's1', from: 'CPC-PC', fromState: 'starting' }), '?sessionId=s1&from=CPC-PC&fromState=starting');
  assert.equal(routeQuery({ sessionId: 's1', fromState: 'starting' }), '?sessionId=s1');
  // A run's page while nothing has taken the run yet.
  assert.match(queuedSaying({ state: 'starting', error: null, keyError: null }).hint, /^This computer is still getting ready: .* A run started here waits for it\./);
  assert.equal(queuedSaying({ state: 'running', error: null, keyError: null }).hint, 'Steps appear here as they run. This page updates by itself.');
  assert.equal(queuedSaying({ state: 'starting', error: 'Could not prepare the browser', keyError: null }).hint, 'Steps appear here as they run. This page updates by itself.');
  assert.equal(queuedSaying(null).title, 'Waiting for a browser');
});

test('the moment to wait for this computer: its engine runs and the platform sees no computer at all', () => {
  const toCloud = route({ place: 'cloud', reason: 'no-computer', computer: null, online: 0, computersOnline: 0 });
  assert.equal(awaitsThisComputer(toCloud, 'running'), true);
  assert.equal(awaitsThisComputer(toCloud, 'stopped'), false);
  assert.equal(awaitsThisComputer(toCloud, 'starting'), false);
  assert.equal(awaitsThisComputer(toCloud, undefined), false);      // not the desktop app
  assert.equal(awaitsThisComputer(null, 'running'), false);
  assert.equal(awaitsThisComputer(route(), 'running'), false);       // it is online: nothing to wait for
  assert.equal(awaitsThisComputer({ ...toCloud, computersOnline: 1 }, 'running'), false);   // a computer is seen, and may not take it
  assert.equal(awaitsThisComputer({ ...toCloud, kind: 'hosted' }, 'running'), false);
  assert.equal(awaitsThisComputer(none(), 'running'), false);        // no cloud behind it: the notice of its own says "connecting"
});

test('"in this browser instead": offered beside a computer or the cloud, and taken when the person asks', () => {
  assert.equal(describeRoute(route(), { extension: true }).browserOffered, true);
  assert.equal(describeRoute(route(), { extension: true, browserRefused: 'no' }).browserOffered, false);
  assert.equal(describeRoute(route(), { extension: true, browserPossible: false }).browserOffered, false);
  assert.equal(describeRoute(route(), { extension: false }).browserOffered, false);
  const chosen = describeRoute(route(), { extension: true, preferBrowser: true });
  assert.deepEqual([chosen.place, chosen.execution, chosen.browserOffered], ['browser', 'browser', false]);
  // Asked for, but not possible here: the platform's choice stands.
  assert.equal(describeRoute(route(), { extension: true, preferBrowser: true, browserPossible: false }).place, 'computer');
});

test('before the answer is there nothing starts; when it cannot be read the server decides', () => {
  assert.deepEqual([describeRoute(null, WEB).canRun, describeRoute(null, WEB).tone], [false, 'wait']);
  const failed = describeRoute(null, { extension: true, failed: true });
  assert.deepEqual([failed.canRun, failed.execution, failed.browserOffered], [true, 'auto', true]);
});

test('routeQuery: only what the server reads', () => {
  assert.equal(routeQuery(), '');
  assert.equal(routeQuery({ sessionId: 'abc', environmentId: 'none', engines: ['chromium', 'firefox', 'webkit'], grid: true }), '?sessionId=abc&environmentId=none&engines=firefox,webkit&grid=1');
  assert.equal(routeQuery({ environmentId: 'x', engines: ['chromium'], local: true }), '?execution=local');
});
