// Screenshots sent to the platform through the worker API instead of being left on a disk
// the backend can read. ONE implementation for both callers:
//   - the CLI / desktop worker with `--evidence cloud` (cli/src/worker.js): the result
//     carries `screenshotStorage: 'cloud'` and the URL the platform answered;
//   - a hosted runner on its own server (`RUNNER_EVIDENCE=upload`, runner/src/index.js):
//     the result stays `screenshotStorage: 'runner'` with the same `<run>/<file>` path a
//     runner on the shared disk reports, so the run page, retention and everything else
//     see no difference between the two kinds of hosted runner.
import fs from 'fs';
import path from 'path';

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const transient = (err) => err.code !== 'STALE_ATTEMPT' && (err.status === undefined || err.status === 429 || err.status >= 500);

// Reads `<dir>/<screenshotPath>` and uploads it for the job. → { key, url, bytes }.
// A lost lease (STALE_ATTEMPT) is never retried; a transient failure is, `tries` times.
export async function uploadScreenshotFile({ api, jobId, dir, screenshotPath, tries = 1, backoffMs = 400, sleepImpl = sleep }) {
  const filename = path.basename(screenshotPath);
  const buffer = fs.readFileSync(path.join(dir, screenshotPath));
  for (let attempt = 1; ; attempt++) {
    try {
      const up = await api.uploadScreenshot(jobId, filename, buffer, /\.jpe?g$/i.test(filename) ? 'image/jpeg' : 'image/png');
      return { key: up.key, url: up.url, bytes: buffer.length, filename };
    } catch (err) {
      if (attempt >= tries || !transient(err)) throw err;
      await sleepImpl(backoffMs * 2 ** (attempt - 1));
    }
  }
}

// A reporter for `executeJob` that uploads each step's picture before reporting the step.
//   storage 'cloud'  → out.screenshotStorage = 'cloud', out.screenshotUrl = the answered URL
//   storage 'runner' → out.screenshotPath = the stored key, storage left as the default
//   removeLocal      → the file is deleted once the platform has it
//   onUploadFailed(err, { runId, filename }) → fields to put on the result instead (the
//     CLI keeps the picture on the device); without it the step is reported with no picture.
// The platform refuses a picture when the organization's storage is full (402 STORAGE_FULL):
// the step is then reported with `screenshotStorage: 'full'` and no picture, whatever
// `onUploadFailed` would do (a copy on this computer is out of reach of whoever asked).
// Evidence never changes a verdict: a failed upload is logged and the step still reported.
export const STORAGE_FULL = 'STORAGE_FULL';
export function makeUploadReporter({ api, jobId, dir, storage = 'cloud', removeLocal = false, tries = 1, onUploadFailed = null, log = console, sleepImpl = sleep }) {
  let saidFull = false;
  return {
    async stepResult(runId, result) {
      const out = { ...result };
      if (result.screenshotPath) {
        const filename = path.basename(result.screenshotPath);
        try {
          const up = await uploadScreenshotFile({ api, jobId, dir, screenshotPath: result.screenshotPath, tries, sleepImpl });
          if (storage === 'runner') out.screenshotPath = up.key;
          else { out.screenshotStorage = 'cloud'; out.screenshotUrl = up.url; }
          if (removeLocal) fs.rmSync(path.join(dir, result.screenshotPath), { force: true });
        } catch (err) {
          // A lost lease is not an upload problem: let the engine stop instead of carrying on.
          if (err.code === 'STALE_ATTEMPT') throw err;
          const instead = err.code === STORAGE_FULL ? null : onUploadFailed ? onUploadFailed(err, { runId, filename }) : null;
          if (err.code === STORAGE_FULL) {
            // The organization's screenshot storage has no room: the picture is not kept
            // anywhere and the step says so in its place. Said once a run, not once a step.
            if (!saidFull) { saidFull = true; log.error(`[worker] the organization's screenshot storage is full: the pictures of run ${runId} are not kept`); }
            out.screenshotStorage = 'full'; out.screenshotPath = null; delete out.screenshotUrl;
            if (removeLocal) fs.rmSync(path.join(dir, result.screenshotPath), { force: true });
          } else if (instead) Object.assign(out, instead);
          else {
            log.error(`[worker] screenshot upload failed for run ${runId} ${filename} (${err.message}); the step is reported without its picture`);
            out.screenshotPath = null;
          }
        }
      }
      await api.stepResult(runId, out);
    },
    runStatus(runId, status, extra = null) { return api.runStatus(runId, status, extra); },
    // The run's network log goes to the server with the results, whatever the evidence
    // mode: it is text like the results, and the run page's Network tab reads it there.
    networkLog(runId, networkLog) { return api.networkLog(runId, networkLog); },
    // What the next run starts from (engine/handover.js): straight to the server.
    handover(runId, handover) { return api.handover(runId, handover); },
  };
}

// Removes what a finished job left in the runner's own folder (pictures whose upload
// failed, or everything when nothing is uploaded at all).
export function removeRunFolder(dir, runId) {
  if (!dir || !/^[0-9a-f-]{36}$/i.test(String(runId))) return;
  try { fs.rmSync(path.join(dir, runId), { recursive: true, force: true }); } catch { /* nothing to remove */ }
}
