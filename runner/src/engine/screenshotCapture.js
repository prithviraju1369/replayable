import fs from 'fs';
import path from 'path';

// Read when a picture is taken, not when this file loads: the hosted runner decides its
// folder at start (runner/src/index.js), after its imports have run.
export const screenshotsDir = () => process.env.SCREENSHOTS_DIR || '/tmp/qa-screenshots';
const SCREENSHOT_TIMEOUT_MS = 10000;
// A picture taken at the moment the page is replaced by another one never comes: the browser
// does not answer until the time is up (measured: 14 of 576). `again`, for a step that came
// from code, after which the page is not waited on for long (testExecutor.js): the picture is
// given up soon and taken once more, of the page that came.
const FIRST_TRY_MS = 3000;

export async function captureScreenshot(page, runId, sequence, { again = false } = {}) {
  const dir = path.join(screenshotsDir(), runId);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const filename = `step-${String(sequence).padStart(3, '0')}.png`;
  const filepath = path.join(dir, filename);

  const take = (timeout) => page.screenshot({ path: filepath, fullPage: false, timeout });
  if (again) await take(FIRST_TRY_MS).catch(() => take(SCREENSHOT_TIMEOUT_MS));
  else await take(SCREENSHOT_TIMEOUT_MS);

  return `${runId}/${filename}`;
}
