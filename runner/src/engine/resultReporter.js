// Reporter of the legacy push path (EXECUTION_MODE=push: the backend POSTs a job straight
// to this runner, which reports back with RUNNER_KEY). Queue workers report through
// worker.js `createApi().forJob(job)` instead.
//
// A rejected or failed post used to be logged and forgotten, so a run could finish as
// "completed" with steps silently missing. Transient failures (network error, 429, 5xx)
// are retried with backoff; when a post finally fails the error is thrown to the engine.
const TRIES = 4;
const BACKOFF_MS = 500;

export const retryOptions = { tries: TRIES, backoffMs: BACKOFF_MS, sleep: (ms) => new Promise(r => setTimeout(r, ms)), fetchImpl: (...a) => fetch(...a) };

async function put(url, body, what) {
  const { tries, backoffMs, sleep, fetchImpl } = retryOptions;
  let lastError;
  for (let attempt = 1; attempt <= tries; attempt++) {
    let retryable = true;
    try {
      const response = await fetchImpl(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.RUNNER_KEY}` },
        body: JSON.stringify(body),
      });
      if (response.ok) return;
      const data = typeof response.json === 'function' ? await response.json().catch(() => ({})) : {};
      lastError = Object.assign(new Error(`Backend rejected ${what}: ${response.status}${data?.error ? ` ${data.error}` : ''}`), { status: response.status, code: data?.code });
      retryable = response.status === 429 || response.status >= 500;
    } catch (err) {
      lastError = new Error(`Failed to report ${what}: ${err.message}`);
    }
    if (!retryable || attempt === tries) break;
    console.error(`${lastError.message}; retrying (${attempt}/${tries - 1})`);
    await sleep(backoffMs * 2 ** (attempt - 1));
  }
  console.error(lastError.message);
  throw lastError;
}

export async function reportStepResult(callbackUrl, runId, result) {
  await put(`${callbackUrl}/api/runs/${runId}/results`, { result }, `result for step ${result.sequence}`);
}

// The run's network log (networkInspector.js). One try only: it is evidence, the engine
// carries on without it.
export async function reportNetworkLog(callbackUrl, runId, log) {
  const response = await retryOptions.fetchImpl(`${callbackUrl}/api/runs/${runId}/network-log`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.RUNNER_KEY}` },
    body: JSON.stringify({ log }),
  });
  if (!response.ok) throw new Error(`Backend rejected the network log: ${response.status}`);
}

// `extra` travels with the status: a cross-browser run reports the remote session it got
// (`{ grid: { sessionId, sessionUrl, … } }`) so the dashboard can link to it.
export async function reportRunStatus(callbackUrl, runId, status, extra = null) {
  await put(`${callbackUrl}/api/runs/${runId}/status`, { status, ...(extra || {}) }, `run status ${status}`);
}
