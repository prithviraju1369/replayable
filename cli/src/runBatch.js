import fs from 'node:fs';

// A batch that never reaches a final status must not hang a pipeline for ever (it did,
// when a run died without the batch being rolled up). One hour unless told otherwise.
export const DEFAULT_BATCH_TIMEOUT_MS = 60 * 60_000;

// A run in the results: with its data row and its browser, since one test may have run several times.
const runName = (r) => `${r.session_title}${[r.label, r.grid?.label || r.grid?.engine].filter(Boolean).map(x => ` [${x}]`).join('')} (${r.project_name})`;

// `onWorker`: the id of this computer as the platform knows it: every run of the batch is held
// for it (`--here`, runBatchHere below). `outcome`: told whether the batch reached its end, so
// --here knows whether its computer may leave.
export async function runBatch({ apiUrl, tag, story, savedBatch = null, environmentName, pollIntervalMs = 2000, timeoutMs = DEFAULT_BATCH_TIMEOUT_MS, apiKey, projectIds, junit = null, onWorker = null, outcome = {}, writeFile = (file, text) => fs.writeFileSync(file, text), fetchImpl = fetch, now = Date.now }) {
  let created;
  try {
    const res = await fetchImpl(`${apiUrl}/api/runs/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ ...(savedBatch ? { savedBatch, ...(environmentName && { environmentName }) } : { ...(tag && { tag }), ...(story && { story }), environmentName, ...(projectIds && { projectIds }) }), ...(onWorker && { onWorker }) }),
    });
    created = await res.json();
    if (!created.ok) throw new Error(created.error || 'Failed to create batch');
  } catch (err) {
    console.error(`Failed to start batch: ${err.message}`);
    return 1;
  }

  console.log(`Batch ${created.batchId} started: ${created.queued.length} queued, ${created.skipped.length} skipped`);
  for (const s of created.skipped) console.log(`  skipped ${s.sessionId}: ${s.reason}`);
  if (created.queued.length === 0) {
    // Nothing ran, so nothing was tested: a green build here would be a lie.
    const what = savedBatch ? `batch plan "${savedBatch}"` : tag ? `tag "${tag}"` : `story "${story}"`;
    console.error(created.skipped.length === 0
      ? `Error: no completed session matches ${what}. Nothing was run.`
      : `Error: every session matching ${what} was skipped (${created.skipped.length}). Nothing was run.`);
    return 1;
  }

  const deadline = now() + timeoutMs;
  let result = null;
  let lastError = null;
  while (true) {
    try {
      const res = await fetchImpl(`${apiUrl}/api/runs/batch/${created.batchId}`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      const data = await res.json();
      if (!data?.batch) throw new Error(data?.error || `unexpected answer (${res.status})`);
      result = data; lastError = null;
      if (result.batch.status !== 'running') break;
    } catch (err) {
      // The backend restarting mid-batch is not the batch failing: keep polling until the timeout.
      lastError = err;
    }
    if (now() >= deadline) {
      const minutes = Math.round(timeoutMs / 60_000);
      console.error(`Error: batch ${created.batchId} did not finish within ${minutes} minute${minutes === 1 ? '' : 's'} (--timeout / QA_BATCH_TIMEOUT_MINUTES).${lastError ? ` Last error: ${lastError.message}` : ''}`);
      for (const r of result?.runs || []) console.error(`  ${runName(r)}: ${r.status}`);
      return 1;
    }
    await new Promise(r => setTimeout(r, pollIntervalMs));
  }

  outcome.finished = true;
  // A person pressed Stop in the dashboard: said as that, and still not a pass for the pipeline.
  console.log(result.batch.stopped_at ? `\nBatch stopped${result.batch.stopped_by_name ? ` by ${result.batch.stopped_by_name}` : ''} in the dashboard:` : `\nBatch ${result.batch.status}:`);
  for (const r of result.runs) console.log(`  ${runName(r)}: ${r.stopped_at ? 'stopped' : r.status}${r.status === 'failed' && r.failure_reason ? ` — ${r.failure_reason}` : ''}`);
  for (const s of result.skipped) console.log(`  skipped ${s.session_title} (${s.project_name}): ${s.reason}`);

  const verdict = result.batch.status === 'failed' ? 1 : 0;
  if (!junit) return verdict;
  // A pipeline that asked for the file reads its results from it: without it the build is not green.
  try {
    const res = await fetchImpl(`${apiUrl}/api/runs/batch/${created.batchId}/junit`, { headers: { Authorization: `Bearer ${apiKey}` } });
    const data = await res.json();
    if (typeof data?.junit !== 'string') throw new Error(data?.error || `unexpected answer (${res.status})`);
    writeFile(junit, data.junit);
    console.log(`Results written to ${junit} (JUnit XML)`);
  } catch (err) { console.error(`Error: the results could not be written to ${junit}: ${err.message}`); return 1; }
  return verdict;
}

// `run-batch --here`: the batch runs on THIS computer and nowhere else. This computer joins the
// organization as a pipeline computer (kind `ci`, a name of its own so two pipelines on one
// machine never take each other's runs), the batch is started with every run held for it, and it
// takes only those runs, one after another, until the batch has ended. Then it leaves the
// organization's list of computers again. Stopped before the end (Ctrl+C, the pipeline cancelled):
// the run in progress goes back, and the platform skips what is left once it stops hearing from
// this computer, with the reason.
// Tests at once on the pipeline's machine (`--parallel`). A standard build machine (2 CPUs, 7 GB) runs
// two Chromium comfortably.
export const DEFAULT_PARALLEL = 2, MAX_PARALLEL = 8;
export async function runBatchHere({ here, apiUrl, apiKey, log = console, runWorkerImpl = null, runBatchImpl = runBatch, onSignal = (fn) => { process.once('SIGINT', fn); process.once('SIGTERM', fn); }, exit = (c) => process.exit(c), ...batch }) {
  const { runWorker } = runWorkerImpl ? { runWorker: runWorkerImpl } : await import('./worker.js');
  const os = await import('node:os');
  const stop = new AbortController();          // ends the worker loop between runs
  const handBack = new AbortController();      // gives the run in progress back
  let worker = null;
  onSignal(() => {
    handBack.abort(); stop.abort();
    Promise.resolve(worker).finally(() => { console.error('Stopped before the batch ended: the test in progress was handed back, and the platform skips the tests that did not run.'); exit(1); });
  });
  let resolveWorker;
  const registered = new Promise(r => { resolveWorker = r; });
  const outcome = {};
  const name = `${os.hostname()} pipeline ${Math.random().toString(16).slice(2, 6)}`;
  // `parallel` slots, ONE computer as the platform sees it: every slot registers under the same name
  // (the same row: jobService.registerWorker), so the runs held for it go to whichever slot is free.
  // A group takes one slot and runs its tests there in order, in one browser; groups and the tests
  // outside groups run side by side.
  const parallel = Math.max(1, Math.min(MAX_PARALLEL, Number(here.parallel) || DEFAULT_PARALLEL));
  const slot = (onWorker) => runWorker({
    apiUrl, workerKey: apiKey, name, kind: 'ci', evidence: here.evidence || 'cloud', headed: !!here.headed, proxyUrl: here.proxyUrl || null,
    installBrowsers: true, serve: false, log,
    loop: { signal: stop.signal, handBackSignal: handBack.signal, leaseOptions: { pinnedOnly: true }, deregisterOnExit: false, onWorker, stopWhenRefused: true },
  });
  const firstSlot = slot((w, api) => resolveWorker({ worker: w, api })).catch(err => { resolveWorker({ error: err }); return null; });
  const first = await Promise.race([registered, firstSlot.then(() => ({ error: new Error('this computer could not join the organization') }))]);
  if (first.error) {
    console.error(first.error.status === 401 ? `Error: ${apiUrl} did not accept the key. Use a key of kind "ci" (dashboard: Settings → API keys), for example in the secret QA_CI_KEY.` : `Error: ${first.error.message}`);
    if (first.error.status === undefined && (process.env.HTTPS_PROXY || process.env.https_proxy) && !process.env.NODE_USE_ENV_PROXY) {
      console.error('This machine reaches the internet through a proxy (HTTPS_PROXY), which Node.js uses only when told: set NODE_USE_ENV_PROXY=1 for this step (Node.js 22.21 or 24 and newer).');
    }
    stop.abort(); return 1;
  }
  // The other slots only once the first has made the row: registered together they could make two.
  const slots = [firstSlot];
  for (let i = 1; i < parallel; i++) slots.push(slot(null).catch(err => { log.error(`[worker] slot ${i + 1} stopped: ${err.message}`); return null; }));
  worker = Promise.all(slots);
  console.log(`Running the batch on this computer ("${name}"), ${parallel} ${parallel === 1 ? 'test' : 'tests'} at a time`);
  let code;
  try { code = await runBatchImpl({ ...batch, apiUrl, apiKey, onWorker: first.worker.id, outcome }); }
  finally { stop.abort(); await worker; }
  // Leaves the list of computers only when nothing of the batch can still be waiting for it (a batch
  // that did not end in time keeps its runs held for this computer: the platform skips them).
  if (outcome.finished) await first.api.deregister(first.worker.id).catch(() => {});
  return code;
}
