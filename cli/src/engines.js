// Browser engines on this computer: Chromium (what tests run in by default) and, when the
// person asks for them, Playwright's own Firefox and WebKit. WebKit is Safari's engine in
// Playwright's build, on Windows and Linux too; it is never Safari itself.
//
// Nothing here imports the engine at load: `check` and `download` are handed in (the real
// ones are runner/src/engine/localEngines.js), so the rules test without a browser.
const NAMES = { chromium: 'Chromium', firefox: 'Firefox', webkit: 'WebKit' };
const ALL = ['chromium', 'firefox', 'webkit'];
const EXTRA = ['firefox', 'webkit'];

export const engineName = (id) => NAMES[id] || id;

// What a worker tells the platform about its browsers. `engines` are the ones it can launch
// now; `installsEngines` says a missing Firefox or WebKit is downloaded when a run needs it
// (the desktop app always; the command-line worker with --install-browsers).
export function engineCapabilities({ installed, installOnDemand = false }) {
  return { engines: ALL.filter(e => installed.includes(e)), installsEngines: installOnDemand === true };
}

// The built-in engine a job needs beyond Chromium, or null (an ordinary run, or a
// BrowserStack run whose browser is not on this computer at all).
export function extraEngineOf(payload) {
  if (!payload || payload.grid) return null;
  const asked = String(payload.engine || '').toLowerCase();
  return EXTRA.includes(asked) ? asked : null;
}

// Before a job runs: when it needs Firefox or WebKit and this computer does not have it,
// download it if this worker may (progress goes to the log, where the desktop app reads
// it), otherwise leave the refusal to the engine ("Firefox is not installed on this
// computer. …"). A download that fails ends the run with a sentence saying so; it never
// leaves the run waiting. `signal` aborts when the job's lease is lost.
export async function prepareEngine(payload, { installOnDemand = false, isInstalled, download, reporter, log = console, signal = null } = {}) {
  const engine = extraEngineOf(payload);
  if (!engine || isInstalled(engine)) return { engine, downloaded: false };
  if (!installOnDemand) return { engine, downloaded: false };
  const name = engineName(engine);
  log.log(`[worker] downloading ${engine}: this run needs ${name}, which is not on this computer yet`);
  try {
    await download(engine, {
      signal,
      onProgress: ({ percent, total }) => log.log(`[worker] downloading ${engine}: ${percent}% of ${total}`),
    });
  } catch (err) {
    // The lease went while it downloaded: the run belongs to another attempt, say nothing about it.
    if (signal?.aborted) { log.error(`[worker] download of ${engine} stopped`); throw err; }
    const reason = `${name} could not be downloaded to this computer: ${String(err.message || err).split('\n')[0].slice(0, 300)}. Check the internet connection and run it again, or run it in the cloud.`;
    log.error(`[worker] download of ${engine} failed: ${err.message}`);
    try { await reporter?.runStatus(payload.runId, 'failed', { failureReason: reason }); }
    catch (reportErr) { if (reportErr?.code === 'STALE_ATTEMPT') throw reportErr; }
    throw new Error(reason);
  }
  if (!isInstalled(engine)) {
    const reason = `${name} was downloaded but cannot be started on this computer. Run it in the cloud.`;
    log.error(`[worker] download of ${engine} failed: not launchable after the download`);
    try { await reporter?.runStatus(payload.runId, 'failed', { failureReason: reason }); }
    catch (reportErr) { if (reportErr?.code === 'STALE_ATTEMPT') throw reportErr; }
    throw new Error(reason);
  }
  log.log(`[worker] downloaded ${engine}: ${name} is installed on this computer`);
  return { engine, downloaded: true };
}

// `replayable-runner browsers`: one line per engine.
export function browserListLines(installed) {
  const lines = ['Browsers on this computer'];
  for (const id of ALL) {
    const label = id === 'webkit' ? "WebKit (Safari's engine)" : NAMES[id];
    lines.push(`  ${label.padEnd(26)}${installed.includes(id) ? 'installed' : `not installed   ${process.env.QA_CLI_NAME || 'replayable-runner'} browsers install ${id}`}`);
  }
  return lines;
}

// `replayable-runner browsers install firefox webkit`: each in turn. → exit code (0 all installed, 1 not).
export async function installBrowsers(engines, { isInstalled, download, out = console } = {}) {
  let failed = 0;
  for (const engine of engines) {
    const name = engineName(engine);
    if (isInstalled(engine)) { out.log(`${name} is already installed.`); continue; }
    out.log(`Downloading ${name}…`);
    try {
      await download(engine, { onProgress: ({ percent, total }) => out.log(`  ${String(percent).padStart(3)}% of ${total}`) });
      if (!isInstalled(engine)) throw new Error('it is not launchable after the download');
      out.log(`${name} is installed.`);
    } catch (err) {
      failed++;
      out.error(`${name} could not be installed: ${String(err.message || err).split('\n')[0]}`);
    }
  }
  return failed ? 1 : 0;
}
