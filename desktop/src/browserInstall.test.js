import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { expectedBrowserDirs, missingBrowsers, ensureBrowsersInstalled, proxyFromResolved, installFailure } from './browserInstall.js';

const DIR = path.join('/data', 'browsers');
const JSON_1243 = { browsers: [
  { name: 'chromium', revision: '1243' },
  { name: 'chromium-headless-shell', revision: '1243' },
  { name: 'firefox', revision: '1543' },
  { name: 'ffmpeg', revision: '1011' },
] };
const marker = (d) => path.join(DIR, d, 'INSTALLATION_COMPLETE');

function harness(present) {
  const calls = { install: 0, onInstall: [] };
  const run = (browsersJson = JSON_1243) => ensureBrowsersInstalled({
    dir: DIR, browsersJson,
    exists: (p) => present.has(p),
    install: async () => { calls.install++; },
    onInstall: (m) => calls.onInstall.push(m),
  });
  return { calls, run };
}

test('expectedBrowserDirs names the Chromium directories of the bundled Playwright only', () => {
  assert.deepEqual(expectedBrowserDirs(JSON_1243), ['chromium-1243', 'chromium_headless_shell-1243']);
  assert.deepEqual(expectedBrowserDirs(null), []);
});

test('nothing is installed when the expected Chromium is already there', async () => {
  const { calls, run } = harness(new Set([marker('chromium-1243'), marker('chromium_headless_shell-1243')]));
  assert.deepEqual(await run(), { installed: false, missing: [] });
  assert.equal(calls.install, 0);
  assert.deepEqual(calls.onInstall, []);
});

test('the install runs when the browsers directory is missing, whatever a stored flag said', async () => {
  // There is no flag parameter at all: settings.browsersReady === true cannot skip this.
  const { calls, run } = harness(new Set());
  const r = await run();
  assert.equal(r.installed, true);
  assert.equal(calls.install, 1);
  assert.deepEqual(calls.onInstall, [['chromium-1243', 'chromium_headless_shell-1243']]);
});

test('the install runs when an app update expects a newer revision than the one on disk', async () => {
  const { calls, run } = harness(new Set([marker('chromium-1234'), marker('chromium_headless_shell-1234')]));
  assert.equal((await run()).installed, true);
  assert.equal(calls.install, 1);
});

test('a half-finished download (directory without the marker) or a missing headless shell counts as missing', () => {
  const exists = (p) => p === marker('chromium-1243') || p === path.join(DIR, 'chromium_headless_shell-1243');
  assert.deepEqual(missingBrowsers({ dir: DIR, browsersJson: JSON_1243, exists }), ['chromium_headless_shell-1243']);
});

test('an unreadable browsers.json leaves the decision to the installer', async () => {
  const { calls, run } = harness(new Set([marker('chromium-1243')]));
  assert.equal((await run(null)).installed, true);
  assert.equal(calls.install, 1);
});

test('a failed install is reported to the caller', async () => {
  await assert.rejects(ensureBrowsersInstalled({ dir: DIR, browsersJson: JSON_1243, exists: () => false, install: async () => { throw new Error('playwright install exited with 1'); } }), /exited with 1/);
});

test('the system proxy Chromium resolves becomes the download proxy', () => {
  assert.equal(proxyFromResolved('PROXY proxy.corp:8080; DIRECT'), 'http://proxy.corp:8080');
  assert.equal(proxyFromResolved('HTTPS secure.corp:443'), 'https://secure.corp:443');
  assert.equal(proxyFromResolved('DIRECT'), null);
  assert.equal(proxyFromResolved('SOCKS5 s:1080'), null);
  assert.equal(proxyFromResolved(undefined), null);
});

test('a failed download names the reason, not only the exit code', () => {
  const out = 'Downloading Chromium 151 from https://cdn.playwright.dev/x.zip\n|■■■■     |  40% of 160 MiB\nError: getaddrinfo ENOTFOUND cdn.playwright.dev\n    at foo (bar.js:1)\n';
  assert.match(installFailure(1, out).message, /ENOTFOUND cdn\.playwright\.dev/);
  assert.equal(installFailure(1, '').message, 'playwright install exited with 1');
});

test('the download child\'s cause wins over Playwright\'s "code=1" wrapper', () => {
  const out = [
    'Downloading Chrome for Testing 151 (playwright chromium v1234)\x1b[2m from https://cdn.playwright.dev/x.zip\x1b[22m',
    'Error: connect ECONNREFUSED 127.0.0.1:9',
    '    at TCPConnectWrap.afterConnect [as oncomplete] (node:net:1611:16) {',
    "  errno: -61,", "  code: 'ECONNREFUSED',", "  syscall: 'connect',", '}',
    'Failed to install browsers',
    'Error: Failed to download Chrome for Testing 151 (playwright chromium v1234), caused by',
    'Error: Download failure, code=1',
    '    at ChildProcess.<anonymous> (coreBundle.js:32015:32)',
  ].join('\n');
  assert.equal(installFailure(1, out).message, 'the browser download failed: Error: connect ECONNREFUSED 127.0.0.1:9');
});
