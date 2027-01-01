import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineCapabilities, extraEngineOf, prepareEngine, browserListLines, installBrowsers } from './engines.js';
import { resolve, helpFor, EXIT } from './args.js';

function recorder() {
  const lines = [], errors = [];
  return { lines, errors, log: (m) => lines.push(m), error: (m) => errors.push(m) };
}
function fakeReporter() {
  const calls = [];
  return { calls, runStatus: async (runId, status, extra) => { calls.push({ runId, status, extra }); } };
}

test('a worker reports the engines it can launch and whether it fetches a missing one', () => {
  assert.deepEqual(engineCapabilities({ installed: ['webkit', 'chromium'] }), { engines: ['chromium', 'webkit'], installsEngines: false });
  assert.deepEqual(engineCapabilities({ installed: ['chromium'], installOnDemand: true }), { engines: ['chromium'], installsEngines: true });
});

test('only a built-in Firefox or WebKit job needs an extra engine', () => {
  assert.equal(extraEngineOf({ engine: 'firefox' }), 'firefox');
  assert.equal(extraEngineOf({ engine: 'WebKit' }), 'webkit');
  assert.equal(extraEngineOf({}), null);
  assert.equal(extraEngineOf({ engine: 'chromium' }), null);
  assert.equal(extraEngineOf({ engine: 'firefox', grid: { provider: 'browserstack' } }), null, 'a BrowserStack browser is not on this computer');
  assert.equal(extraEngineOf({ engine: 'safari' }), null);
});

test('prepareEngine: nothing is downloaded for Chromium, for an installed engine, or without permission', async () => {
  let downloads = 0;
  const download = async () => { downloads++; };
  assert.deepEqual(await prepareEngine({ runId: 'r' }, { installOnDemand: true, isInstalled: () => false, download }), { engine: null, downloaded: false });
  assert.deepEqual(await prepareEngine({ runId: 'r', engine: 'firefox' }, { installOnDemand: true, isInstalled: () => true, download }), { engine: 'firefox', downloaded: false });
  // A worker that was not told it may download leaves the refusal to the engine.
  const reporter = fakeReporter();
  assert.deepEqual(await prepareEngine({ runId: 'r', engine: 'firefox' }, { installOnDemand: false, isInstalled: () => false, download, reporter }), { engine: 'firefox', downloaded: false });
  assert.equal(downloads, 0);
  assert.deepEqual(reporter.calls, []);
});

test('prepareEngine: a missing engine is downloaded when the worker may, with progress in the log', async () => {
  const log = recorder();
  let installed = false;
  const download = async (engine, { onProgress }) => { onProgress({ percent: 10, total: '95.3 MiB' }); onProgress({ percent: 100, total: '95.3 MiB' }); installed = true; };
  const r = await prepareEngine({ runId: 'r1', engine: 'firefox' }, { installOnDemand: true, isInstalled: () => installed, download, reporter: fakeReporter(), log });
  assert.deepEqual(r, { engine: 'firefox', downloaded: true });
  assert.match(log.lines[0], /^\[worker\] downloading firefox: this run needs Firefox/);
  assert.equal(log.lines[1], '[worker] downloading firefox: 10% of 95.3 MiB');
  assert.match(log.lines.at(-1), /^\[worker\] downloaded firefox: Firefox is installed/);
});

test('prepareEngine: a failed download ends the run with a sentence, it never leaves it waiting', async () => {
  const log = recorder();
  const reporter = fakeReporter();
  const download = async () => { throw new Error('getaddrinfo ENOTFOUND cdn.playwright.dev'); };
  await assert.rejects(
    prepareEngine({ runId: 'r2', engine: 'webkit' }, { installOnDemand: true, isInstalled: () => false, download, reporter, log }),
    /^Error: WebKit could not be downloaded to this computer: getaddrinfo ENOTFOUND cdn\.playwright\.dev\. Check the internet connection/,
  );
  assert.equal(reporter.calls.length, 1);
  assert.equal(reporter.calls[0].status, 'failed');
  assert.match(reporter.calls[0].extra.failureReason, /^WebKit could not be downloaded to this computer/);
  assert.match(log.errors[0], /^\[worker\] download of webkit failed/);
});

test('prepareEngine: a download cut short because the lease was lost reports nothing about the run', async () => {
  const controller = new AbortController();
  const reporter = fakeReporter();
  const download = async () => { controller.abort(); throw Object.assign(new Error('The download was cancelled'), { cancelled: true }); };
  await assert.rejects(prepareEngine({ runId: 'r3', engine: 'firefox' }, { installOnDemand: true, isInstalled: () => false, download, reporter, log: recorder(), signal: controller.signal }), /cancelled/);
  assert.deepEqual(reporter.calls, []);
});

test('prepareEngine: a download that leaves nothing launchable is a failure too', async () => {
  const reporter = fakeReporter();
  await assert.rejects(prepareEngine({ runId: 'r4', engine: 'webkit' }, { installOnDemand: true, isInstalled: () => false, download: async () => {}, reporter, log: recorder() }), /cannot be started on this computer/);
  assert.equal(reporter.calls[0].status, 'failed');
});

test('replayable-runner browsers lists every engine, with the command for a missing one and Safari named honestly', () => {
  const lines = browserListLines(['chromium']);
  assert.match(lines[1], /Chromium\s+installed$/);
  assert.match(lines[2], /Firefox\s+not installed\s+replayable-runner browsers install firefox$/);
  assert.match(lines[3], /^ {2}WebKit \(Safari's engine\)\s+not installed/);
});

test('replayable-runner browsers install: each engine in turn; exit 1 when one fails, the others still installed', async () => {
  const out = recorder();
  const have = new Set(['chromium']);
  const download = async (engine, { onProgress }) => { if (engine === 'webkit') throw new Error('no space left on device'); onProgress({ percent: 50, total: '95 MiB' }); have.add(engine); };
  const code = await installBrowsers(['chromium', 'firefox', 'webkit'], { isInstalled: e => have.has(e), download, out });
  assert.equal(code, 1);
  assert.equal(out.lines[0], 'Chromium is already installed.');
  assert.ok(out.lines.includes('Firefox is installed.'));
  assert.ok(out.lines.includes('   50% of 95 MiB'));
  assert.deepEqual(out.errors, ['WebKit could not be installed: no space left on device']);
  assert.equal(await installBrowsers(['firefox'], { isInstalled: e => have.has(e), download, out }), 0);
});

test('command line: browsers, browsers install, and what is refused', () => {
  assert.deepEqual(resolve(['browsers']), { kind: 'command', command: 'browsers-list', options: { json: false } });
  assert.deepEqual(resolve(['browsers', '--json']).options, { json: true });
  assert.deepEqual(resolve(['browsers', 'install', 'Firefox', 'webkit', 'firefox']).options, { engines: ['firefox', 'webkit'] });
  for (const argv of [['browsers', 'install'], ['browsers', 'install', 'opera'], ['browsers', 'remove', 'firefox']]) {
    const r = resolve(argv);
    assert.equal(r.kind, 'usage'); assert.equal(r.exitCode, EXIT.usage); assert.equal(r.text, helpFor('browsers'));
  }
  assert.match(resolve(['browsers', 'install', 'safari']).message, /Safari itself cannot be installed.*webkit/);
  assert.equal(resolve(['browsers', '--help']).kind, 'help');
  assert.match(helpFor('browsers'), /not Safari itself/);
  assert.match(helpFor(), /browsers\s+Show or install/);
});

test('command line: a worker downloads browsers on demand only when told to', () => {
  assert.equal(resolve(['worker', '--worker-key', 'k']).options.installBrowsers, false);
  assert.equal(resolve(['worker', '--worker-key', 'k', '--install-browsers']).options.installBrowsers, true);
  assert.equal(resolve(['worker', '--worker-key', 'k'], { QA_INSTALL_BROWSERS: '1' }).options.installBrowsers, true);
  assert.equal(resolve(['worker', '--worker-key', 'k'], { QA_INSTALL_BROWSERS: '0' }).options.installBrowsers, false);
  assert.match(helpFor('worker'), /--install-browsers/);
});
