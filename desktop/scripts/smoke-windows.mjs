#!/usr/bin/env node
// Starts the BUILT Windows app (release/win-unpacked, as the installer lays it down) with an
// empty profile and checks the things that differ on Windows: it starts at all, it is the
// only copy (a second start hands over and exits), its window opens on the sign-in page of
// the service it was built for, and the test engine's files are where the app looks for them.
// Run on Windows after build-standalone.sh --win (the workflow does).
import { _electron as electron } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = path.join(root, 'release', 'win-unpacked', 'Replayable.exe');
if (!fs.existsSync(exe)) { console.error(`Not built: ${exe}`); process.exit(1); }
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'replayable-smoke-'));
const env = { ...process.env, QA_DESKTOP_USER_DATA: profile };
const fail = (m) => { console.error(`FAILED: ${m}`); process.exitCode = 1; };

const app = await electron.launch({ executablePath: exe, env, timeout: 60000 });
try {
  const win = await app.firstWindow({ timeout: 60000 });
  await win.waitForLoadState('domcontentloaded').catch(() => {});
  const url = win.url();
  console.log('window opened on', url);
  if (!/^https:\/\/app\.replayable\.com\//.test(url) && !/offline\.html/.test(url)) fail(`unexpected first page: ${url}`);
  const facts = await app.evaluate(async ({ app: a }) => ({ version: a.getVersion(), packaged: a.isPackaged, userData: a.getPath('userData') }));
  console.log('app', JSON.stringify(facts));
  if (!facts.packaged) fail('the app does not think it is installed');
  const unpacked = path.join(root, 'release', 'win-unpacked', 'resources', 'app.asar.unpacked', 'node_modules');
  for (const need of ['@replayable/cli/src/index.js', '@replayable/runner/src/agent/loop.js', 'playwright/package.json']) {
    if (!fs.existsSync(path.join(unpacked, need))) fail(`missing from the package: ${need}`);
  }
  // The browser driver sits beside playwright or inside it, depending on how npm laid it out.
  if (!['playwright-core', 'playwright/node_modules/playwright-core'].some(d => fs.existsSync(path.join(unpacked, d, 'package.json')))) fail('missing from the package: playwright-core');
  // A second copy with the open link must hand over and exit by itself.
  const second = spawn(exe, ['replayable://open'], { env, stdio: 'ignore' });
  const code = await new Promise(r => { const t = setTimeout(() => { second.kill(); r('still running'); }, 20000); second.on('exit', (c) => { clearTimeout(t); r(c); }); });
  console.log('second copy ended with', code);
  if (code === 'still running') fail('a second copy of the app kept running');
} finally {
  await app.close().catch(() => {});
  fs.rmSync(profile, { recursive: true, force: true });
}
console.log(process.exitCode ? 'smoke test failed' : 'smoke test passed');
