import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { EngineInstalls, progressFromLine, downloadFromLog, errorFromOutput, ENGINE_LABELS } from './engineInstalls.js';

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.killed = null;
  child.kill = (sig) => { child.killed = sig; setImmediate(() => child.emit('exit', null)); };
  return child;
}

// A stand-in for the bundled command-line runner: `browsers --json` answers from `installed`,
// `browsers install x` hands back a child the test drives.
function harness(installed = ['chromium']) {
  const state = { installed: [...installed], runs: [], changes: 0, children: [] };
  const run = (args) => {
    state.runs.push(args.join(' '));
    const child = fakeChild();
    if (args[1] === '--json') setImmediate(() => { child.stdout.emit('data', `${JSON.stringify({ installed: state.installed })}\n`); child.emit('exit', 0); });
    else state.children.push(child);
    return child;
  };
  const engines = new EngineInstalls({ run, onChange: () => { state.changes++; } });
  return { state, engines };
}
const tick = () => new Promise(r => setImmediate(r));

test('WebKit is named as Safari\'s engine, never as Safari', () => {
  assert.equal(ENGINE_LABELS.webkit, "WebKit (Safari's engine)");
  assert.equal(Object.values(ENGINE_LABELS).some(l => /^Safari/.test(l)), false);
});

test('nothing is claimed before the first answer; then the list says what can be launched', async () => {
  const { engines } = harness(['chromium', 'firefox']);
  assert.deepEqual(engines.snapshot().map(e => e.installed), [null, null, null]);
  await engines.refresh();
  assert.deepEqual(engines.snapshot().map(e => [e.id, e.installed]), [['chromium', true], ['firefox', true], ['webkit', false]]);
});

test('a download the person asked for shows its progress and ends installed', async () => {
  const { state, engines } = harness();
  await engines.refresh();
  assert.deepEqual(engines.start('firefox'), { ok: true });
  assert.deepEqual(engines.start('firefox'), { ok: true }, 'asking twice starts one download');
  assert.deepEqual(state.runs.filter(r => r.includes('install')), ['browsers install firefox']);
  const child = state.children[0];
  assert.deepEqual(engines.snapshot()[1].installing, { percent: 0, total: null, forRun: false });
  child.stdout.emit('data', 'Downloading Firefox…\n   40% of 95.3 MiB\n');
  assert.deepEqual(engines.snapshot()[1].installing, { percent: 40, total: '95.3 MiB', forRun: false });
  state.installed.push('firefox');
  child.emit('exit', 0);
  await tick(); await tick();
  const firefox = engines.snapshot()[1];
  assert.equal(firefox.installing, null);
  assert.equal(firefox.installed, true);
  assert.equal(firefox.error, null);
});

test('a download that fails says why and can be tried again', async () => {
  const { state, engines } = harness();
  await engines.refresh();
  engines.start('webkit');
  state.children[0].stdout.emit('data', 'Downloading WebKit…\n');
  state.children[0].stderr.emit('data', 'WebKit could not be installed: getaddrinfo ENOTFOUND cdn.playwright.dev\n');
  state.children[0].emit('exit', 1);
  await tick(); await tick();
  const webkit = engines.snapshot()[2];
  assert.equal(webkit.installed, false);
  assert.equal(webkit.installing, null);
  assert.equal(webkit.error, 'getaddrinfo ENOTFOUND cdn.playwright.dev');
  engines.start('webkit');
  assert.equal(engines.snapshot()[2].error, null, 'a new try clears the old reason');
});

test('cancel stops the download and leaves no error behind', async () => {
  const { state, engines } = harness();
  await engines.refresh();
  engines.start('firefox');
  engines.cancel('firefox');
  assert.equal(state.children[0].killed, 'SIGTERM');
  await tick(); await tick(); await tick();
  const firefox = engines.snapshot()[1];
  assert.equal(firefox.installing, null);
  assert.equal(firefox.error, null);
  assert.equal(firefox.installed, false);
  assert.deepEqual(engines.cancel('firefox'), { ok: true }, 'nothing to cancel is not an error');
});

test('only Firefox and WebKit are installed from here; anything else starts no process', () => {
  const { state, engines } = harness();
  assert.equal(engines.start('chromium').ok, false);
  assert.equal(engines.start('firefox; rm -rf ~').ok, false);
  assert.deepEqual(state.runs, []);
});

test('a download the worker makes for a run is shown too, marked as such', async () => {
  const { engines } = harness();
  await engines.refresh();
  const snap = engines.snapshot({ engine: 'webkit', percent: 70, total: '70 MiB' });
  assert.deepEqual(snap[2].installing, { percent: 70, total: '70 MiB', forRun: true });
  assert.equal(snap[1].installing, null);
});

test('downloadFromLog follows the worker\'s own lines from start to end', () => {
  let d = null;
  d = downloadFromLog('12:00:01 [worker] downloading firefox: this run needs Firefox, which is not on this computer yet', d);
  assert.deepEqual(d, { engine: 'firefox', percent: null, total: null });
  d = downloadFromLog('12:00:02 [worker] downloading firefox: 40% of 95.3 MiB', d);
  assert.deepEqual(d, { engine: 'firefox', percent: 40, total: '95.3 MiB' });
  assert.deepEqual(downloadFromLog('12:00:03 [run abc] something else', d), d);
  assert.equal(downloadFromLog('12:00:09 [worker] downloaded firefox: Firefox is installed on this computer', d), null);
  assert.equal(downloadFromLog('12:00:09 ! [worker] download of firefox failed: ENOTFOUND', d), null);
  assert.equal(downloadFromLog('12:00:09 worker exited with code 1', d), null);
});

test('progressFromLine and errorFromOutput', () => {
  assert.deepEqual(progressFromLine('  100% of 70 MiB'), { percent: 100, total: '70 MiB' });
  assert.equal(progressFromLine('Downloading Firefox…'), null);
  assert.equal(errorFromOutput('Downloading Firefox…\n  10% of 95 MiB\n', 1), 'Downloading Firefox…');
  assert.equal(errorFromOutput('', 3), 'the download stopped (code 3)');
});
