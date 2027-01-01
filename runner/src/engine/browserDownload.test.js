import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { parseInstallProgress, installErrorLine, installEngine, installHint, isEngineId, EXTRA_ENGINES } from './browserDownload.js';
import { isEngineInstalled, installedEngines, playwrightCliPath } from './localEngines.js';
import { startFailureReason } from './grid.js';

function fakeChild() {
  const child = new EventEmitter();
  child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
  child.killed = null;
  child.kill = (sig) => { child.killed = sig; setImmediate(() => child.emit('exit', null)); };
  return child;
}

test('parseInstallProgress reads the installer\'s progress lines and nothing else', () => {
  assert.deepEqual(parseInstallProgress('|■■■■■■■■                                                                        |  10% of 95.3 MiB'), { percent: 10, total: '95.3 MiB' });
  assert.deepEqual(parseInstallProgress('|■■■■| 100% of 70 MiB'), { percent: 100, total: '70 MiB' });
  assert.equal(parseInstallProgress('Downloading Firefox 141.0 (playwright build v1489) from https://cdn.playwright.dev/x.zip'), null);
  assert.equal(parseInstallProgress(''), null);
});

test('installEngine runs Playwright\'s installer for that engine into the given folder and reports progress once per change', async () => {
  const child = fakeChild();
  const spawned = [];
  const progress = [];
  const done = installEngine('firefox', {
    cliPath: '/pw/cli.js', execPath: '/bin/node', env: { A: '1' }, browsersPath: '/data/browsers',
    onProgress: p => progress.push(p.percent),
    spawnFn: (cmd, args, opts) => { spawned.push({ cmd, args, env: opts.env }); return child; },
  });
  child.stdout.emit('data', '|■ |  10% of 95.3 MiB\n|■ |  10% of 95.3 MiB\r|■■ |  20% of 95.3 MiB\n');
  child.stdout.emit('data', 'Firefox 141.0 downloaded to /data/browsers/firefox-1489\n');
  child.emit('exit', 0);
  await done;
  assert.deepEqual(spawned[0].args, ['/pw/cli.js', 'install', 'firefox']);
  assert.equal(spawned[0].env.PLAYWRIGHT_BROWSERS_PATH, '/data/browsers');
  assert.equal(spawned[0].env.A, '1');
  assert.deepEqual(progress, [10, 20]);
});

test('installEngine: a failed download rejects with the installer\'s own reason in one line', async () => {
  const child = fakeChild();
  const done = installEngine('webkit', { cliPath: '/pw/cli.js', spawnFn: () => child });
  child.stderr.emit('data', 'Downloading WebKit 26.0 from https://cdn.playwright.dev/x.zip\nError: getaddrinfo ENOTFOUND cdn.playwright.dev\n    at GetAddrInfoReqWrap.onlookup (node:dns:1)\n');
  child.emit('exit', 1);
  await assert.rejects(done, (err) => { assert.equal(err.message, 'getaddrinfo ENOTFOUND cdn.playwright.dev'); assert.equal(err.cancelled, undefined); return true; });
  assert.equal(installErrorLine(''), '');
});

test('installEngine: aborting stops the installer and says it was cancelled', async () => {
  const child = fakeChild();
  const controller = new AbortController();
  const done = installEngine('firefox', { cliPath: '/pw/cli.js', signal: controller.signal, spawnFn: () => child });
  controller.abort();
  await assert.rejects(done, (err) => err.cancelled === true);
  assert.equal(child.killed, 'SIGTERM');
});

test('installEngine refuses anything that is not one of the three engines, before starting a process', async () => {
  let spawned = 0;
  await assert.rejects(installEngine('chrome; rm -rf /', { cliPath: '/pw/cli.js', spawnFn: () => { spawned++; return fakeChild(); } }), /Unknown browser/);
  assert.equal(spawned, 0);
  assert.equal(isEngineId('webkit'), true);
  assert.deepEqual(EXTRA_ENGINES, ['firefox', 'webkit']);
});

test('the missing-browser sentence says where THIS kind of worker gets the browser', () => {
  assert.match(installHint('firefox', 'cli'), /replayable-runner browsers install firefox/);
  assert.match(installHint('webkit', 'desktop'), /Browsers on this computer/);
  assert.match(installHint('firefox', undefined), /npx playwright install firefox/);
  const missing = new Error("browserType.launch: Executable doesn't exist at /x/firefox");
  const before = process.env.QA_BROWSER_INSTALL_HINT;
  try {
    process.env.QA_BROWSER_INSTALL_HINT = 'cli';
    assert.equal(startFailureReason(missing, { engine: 'firefox' }), 'Firefox is not installed on this computer. Install it with "replayable-runner browsers install firefox", or run it in the cloud.');
  } finally { if (before === undefined) delete process.env.QA_BROWSER_INSTALL_HINT; else process.env.QA_BROWSER_INSTALL_HINT = before; }
});

test('an engine counts as installed only when the file Playwright would launch exists', () => {
  const types = { chromium: { executablePath: () => '/b/chromium/chrome' }, firefox: { executablePath: () => '/b/firefox/firefox' }, webkit: { executablePath: () => { throw new Error('unsupported platform'); } } };
  const exists = (p) => p === '/b/chromium/chrome';
  assert.equal(isEngineInstalled('chromium', { types, exists }), true);
  assert.equal(isEngineInstalled('firefox', { types, exists }), false);
  assert.equal(isEngineInstalled('webkit', { types, exists }), false);
  assert.equal(isEngineInstalled('safari', { types, exists }), false);
  assert.deepEqual(installedEngines({ types, exists }), ['chromium']);
});

test('the installer that is run is the one of the Playwright the engine launches with', () => {
  const cli = playwrightCliPath();
  assert.match(cli, /playwright-core[\\/]cli\.js$/);
  assert.equal(fs.existsSync(cli), true);
});
