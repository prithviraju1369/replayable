import fs from 'node:fs';

// A batch that never reaches a final status must not hang a pipeline for ever (it did,
// when a run died without the batch being rolled up). One hour unless told otherwise.
export const DEFAULT_BATCH_TIMEOUT_MS = 60 * 60_000;

export async function runBatch({ apiUrl, tag, story, savedBatch = null, environmentName, pollIntervalMs = 2000, timeoutMs = DEFAULT_BATCH_TIMEOUT_MS, apiKey, projectIds, junit = null, writeFile = (file, text) => fs.writeFileSync(file, text), fetchImpl = fetch, now = Date.now }) {
  let created;
  try {
    const res = await fetchImpl(`${apiUrl}/api/runs/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(savedBatch ? { savedBatch } : { ...(tag && { tag }), ...(story && { story }), environmentName, ...(projectIds && { projectIds }) }),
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
    const what = savedBatch ? `saved batch "${savedBatch}"` : tag ? `tag "${tag}"` : `story "${story}"`;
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
      for (const r of result?.runs || []) console.error(`  ${r.session_title} (${r.project_name}): ${r.status}`);
      return 1;
    }
    await new Promise(r => setTimeout(r, pollIntervalMs));
  }

  console.log(`\nBatch ${result.batch.status}:`);
  for (const r of result.runs) console.log(`  ${r.session_title} (${r.project_name}): ${r.status}${r.status === 'failed' && r.failure_reason ? ` — ${r.failure_reason}` : ''}`);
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
