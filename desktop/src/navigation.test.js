import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { staysInApp, isDashboardPage, safeExternal, isOpenLink , hasOpenLink } from './navigation.js';

const dash = 'http://localhost:3000';
test('dashboard pages and the app\'s own files stay in the window', () => {
  assert.equal(staysInApp('http://localhost:3000/settings?billing=success', dash), true);
  assert.equal(staysInApp('http://localhost:3000/checkout?_ptxn=txn_1', dash), true);
  // Real paths of THIS machine (a Windows path has a drive letter and backslashes).
  const appDir = path.resolve(os.tmpdir(), 'QA', 'renderer');
  const page = pathToFileURL(path.join(appDir, 'offline.html')).href;
  const outside = pathToFileURL(path.resolve(os.tmpdir(), 'elsewhere', 'secret.txt')).href;
  assert.equal(staysInApp(`${page}?url=x`, dash, { appDir }), true);
  assert.equal(staysInApp(outside, dash, { appDir }), false);
  assert.equal(staysInApp(`${pathToFileURL(appDir).href}/../../elsewhere/secret.txt`, dash, { appDir }), false);
  assert.equal(staysInApp(page, dash), false, 'no file page without the app saying where its own are');
  if (process.platform === 'win32') assert.equal(staysInApp(page.replace(/^file:\/\/\/([A-Za-z]):/, (m, d) => `file:///${d === d.toUpperCase() ? d.toLowerCase() : d.toUpperCase()}:`), dash, { appDir }), true, 'the drive letter may come in either case');
  assert.equal(staysInApp('not a url', dash), false);
});
test('other sites open in the system browser', () => {
  assert.equal(staysInApp('https://example.org/report', dash), false);
  assert.equal(staysInApp('https://example.org/elsewhere', 'https://app.example.com'), false);
  assert.equal(staysInApp('http://localhost:5001/api/screenshots/x.png', dash), false);
  assert.equal(staysInApp('mailto:support@example.com', dash), false);
});

test('only the dashboard origin is the dashboard; only web and mail links go to the system', () => {
  assert.equal(isDashboardPage('http://localhost:3000/settings', dash), true);
  assert.equal(isDashboardPage('https://evil.example/x', dash), false);
  assert.equal(isDashboardPage('file:///Applications/QA/renderer/offline.html', dash), false);
  assert.equal(safeExternal('https://automate.browserstack.com/x'), true);
  assert.equal(safeExternal('mailto:a@b.c'), true);
  for (const bad of ['file:///etc/passwd', 'smb://host/share', 'javascript:alert(1)', 'ms-msdt:/id', 'not a url']) assert.equal(safeExternal(bad), false, bad);
});

test('isOpenLink accepts only the bare open link, nothing that could carry a destination', () => {
  assert.equal(isOpenLink('replayable://open'), true);
  assert.equal(isOpenLink('replayable://open/'), true);
  assert.equal(isOpenLink('replayable://open/connect?code=K7PQ-3M2X'), false);
  assert.equal(isOpenLink('replayable://open?path=/settings'), false);
  assert.equal(isOpenLink('replayable://open#x'), false);
  assert.equal(isOpenLink('replayable://settings'), false);
  assert.equal(isOpenLink('replayable://user@open'), false);
  assert.equal(isOpenLink('https://open'), false);
  assert.equal(isOpenLink('replayable:open'), false);
  assert.equal(isOpenLink(''), false);
  assert.equal(isOpenLink(null), false);
});

test('on Windows the open link arrives among the arguments of a second copy of the app', () => {
  assert.equal(hasOpenLink(['C:\\Program Files\\Replayable\\Replayable.exe', 'replayable://open']), true);
  assert.equal(hasOpenLink(['Replayable.exe', '--flag', 'replayable://open/']), true);
  assert.equal(hasOpenLink(['Replayable.exe']), false);
  assert.equal(hasOpenLink(['Replayable.exe', 'replayable://open?next=https://evil.example']), false, 'a link that carries anything is not the open link');
  assert.equal(hasOpenLink(['Replayable.exe', 'replayable://settings']), false);
  assert.equal(hasOpenLink(null), false);
});
