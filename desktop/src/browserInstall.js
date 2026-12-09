// Decides whether the Chromium the bundled Playwright expects is installed. Kept free of
// Electron and of real file access (both injected) so the decision tests.
import path from 'path';

// `playwright install chromium` brings both: the headed build and the headless shell
// that a headless launch (the worker's default) actually starts.
const NEEDED = ['chromium', 'chromium-headless-shell'];

// Playwright installs each browser into `<name with _ for ->-<revision>` and writes this
// marker last, so an interrupted download does not count as installed.
const MARKER = 'INSTALLATION_COMPLETE';

// The directories Playwright's browsers.json says this Playwright version launches from.
export function expectedBrowserDirs(browsersJson) {
  return (browsersJson?.browsers || [])
    .filter(b => NEEDED.includes(b.name) && b.revision)
    .map(b => `${b.name.replace(/-/g, '_')}-${b.revision}`);
}

// Electron's resolveProxy answer ("PROXY host:port; DIRECT", "HTTPS host:port", "DIRECT")
// as the URL Playwright's downloader reads from HTTPS_PROXY. SOCKS and DIRECT give null.
export function proxyFromResolved(resolved) {
  for (const part of String(resolved || '').split(';')) {
    const m = part.trim().match(/^(PROXY|HTTPS)\s+(\S+)$/i);
    if (m) return `${m[1].toUpperCase() === 'HTTPS' ? 'https' : 'http'}://${m[2]}`;
  }
  return null;
}

// The installer prints progress and, on failure, the reason; keep the last line that says
// something so the error the person sees is not just an exit code. Playwright ends with
// its own wrapper ("Failed to download …, caused by" / "Download failure, code=1") after
// the download child has printed the real cause, so the wrapper, stack frames and the
// fields of a printed error object are skipped.
const NOISE = /^(at\s|[|\s\d.%MBKiB/-]+$|[}{]$|\w+: ['\d-]|Failed to install browsers$|Error: Download failure, code=\d+$|Error: Failed to download .*caused by$)/;
export function installFailure(code, output) {
  const lines = String(output || '').split('\n').map(l => l.replace(/\x1b\[[\d;]*m/g, '').trim()).filter(l => l && !NOISE.test(l));
  const reason = lines.reverse().find(l => /error|fail|denied|EACCES|EPERM|ENOSPC|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|certificate|proxy|timed? ?out/i.test(l)) || lines[0];
  return new Error(reason ? `the browser download failed: ${reason.slice(0, 300)}` : `playwright install exited with ${code}`);
}

export function missingBrowsers({ dir, browsersJson, exists }) {
  return expectedBrowserDirs(browsersJson).filter(d => !exists(path.join(dir, d, MARKER)));
}

// Runs on every worker start. A stored "browsers are ready" flag is deliberately not an
// input: an app update that bumps Playwright expects a new revision, and the user can
// delete the directory, and in both cases the flag would still say ready.
export async function ensureBrowsersInstalled({ dir, browsersJson, exists, install, onInstall = () => {}, log = () => {} }) {
  const expected = expectedBrowserDirs(browsersJson);
  // An unreadable browsers.json tells us nothing; the installer is the authority then
  // (it returns quickly when everything is already in place).
  const missing = expected.length ? missingBrowsers({ dir, browsersJson, exists }) : ['chromium'];
  if (missing.length === 0) return { installed: false, missing: [] };
  log(`browser not found in ${dir} (${missing.join(', ')})`);
  onInstall(missing);
  await install();
  return { installed: true, missing };
}
