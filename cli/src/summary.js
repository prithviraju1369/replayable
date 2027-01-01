// Verdict of a one-shot run for CI: what is printed and the process exit code.
// Exit 1 when a step failed, when no step reported anything, or when fewer steps reported
// than the run was sent out with (a green pipeline must mean every step ran and passed).
// Warned steps (warn-only checks, placeholder uploads) do not fail the build but are listed,
// so nobody has to open the report to learn they happened.
// `actions`: the steps the run was made of. Where one of them has a known fault, the run is judged
// as the platform judges it (knownFault.js): it passes while only such steps fail, and fails on the
// day they pass. Steps that went missing are failed before that, as on the platform.
import { judgeFaults } from './knownFault.js';

export function summarizeRun(results, expected = null, { actions = null } = {}) {
  const count = (status) => results.filter(r => r.status === status).length;
  const failed = count('failed'), warned = count('warned'), skipped = count('skipped');
  const passed = results.length - failed - warned - skipped;
  const total = expected ?? results.length;
  const parts = [`${passed} passed`, `${failed} failed`];
  if (warned) parts.push(`${warned} with warnings`);
  if (skipped) parts.push(`${skipped} not checked`);
  const lines = [`Results: ${parts.join(', ')} out of ${total} steps`];
  for (const r of results.filter(x => x.status === 'warned')) {
    const why = r.errorMessage || (Array.isArray(r.visualComparison?.warnings) ? r.visualComparison.warnings.map(w => (typeof w === 'string' ? w : w?.message)).filter(Boolean).join('; ') : '');
    lines.push(`  warning  step ${r.sequence}${why ? ' — ' + String(why).split('\n')[0] : ''}`);
  }
  let exitCode = failed > 0 ? 1 : 0;
  if (results.length === 0) {
    lines.push('Error: no step reported a result, so nothing was tested.');
    exitCode = 1;
  } else if (expected != null && results.length < expected) {
    lines.push(`Error: only ${results.length} of ${expected} steps reported a result.`);
    exitCode = 1;
  } else {
    const fault = actions ? judgeFaults(actions, results) : null;
    if (fault) { exitCode = fault.exitCode; lines.push(fault.line); }
  }
  return { exitCode, lines, counts: { passed, failed, warned, skipped, reported: results.length, expected: total } };
}

// A test brought over from code with no check left: its steps can be done, and nothing was
// verified. (A recorded test without checks is its recorder's own choice.) The same kinds
// count as the platform counts (backend lib/codeImport/compile.js checksIn).
export const NOTHING_CHECKED = 'Nothing checked: every step could be done, but none of them is a check, so this run could not have failed on a wrong page.';
const CHECK = /^(assert-|visual-check$|spacing-check$|download$|wait-for-url$)/;
export function checksNothing(actions) {
  const list = Array.isArray(actions) ? actions : [];
  const typeOf = (a) => a?.action_type ?? a?.actionType ?? '';
  const says = (a) => { try { const v = JSON.parse(a?.value || 'null'); return typeOf(a) === 'api-call' ? (v?.checks || []).some(c => !c.warnOnly) : typeOf(a) === 'db-query' ? (v?.checks || []).length > 0 : typeOf(a) === 'dialog' && v?.says != null; } catch { return false; } };
  return list.some(a => a?.code) && !list.some(a => CHECK.test(typeOf(a)) || says(a));
}

// The runs one `run <test>` made, in the order this computer takes them: [{ id, name, helper }]. The helper
// the test starts from has a run of its own, first; a test with data has a run per row (`runs`).
export function runsToTake(made) {
  const list = Array.isArray(made?.runs) && made.runs.length ? made.runs : made?.run ? [made.run] : [];
  return [
    ...(made?.helperRun ? [{ id: made.helperRun.id, name: made.helperRun.title || 'The helper it starts from', helper: true }] : []),
    ...list.map((r, i) => ({ id: r.id, name: r.label || r.grid?.label || (list.length > 1 ? `Run ${i + 1}` : 'The test'), helper: false })),
  ];
}

// Leases exactly the job of `runId` (the backend narrows the lease to it), polling until
// it is available. Never takes, and so never has to give back or fail, another run's job.
export async function leaseRun(api, workerId, runId, { timeoutMs = 60_000, pollMs = 1000, sleep = (ms) => new Promise(r => setTimeout(r, ms)), now = Date.now } = {}) {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    let leased = null;
    // Nobody answers for a moment (the platform restarting): asked again until the time is up.
    try { leased = await api.lease(workerId, { runId }); }
    catch (err) { if (err.status !== undefined && err.status < 500 && err.status !== 429) throw err; }
    if (leased?.job) {
      if (leased.job.run_id === runId) return leased.job;
      // Only a backend from before run-scoped leases does this. The job is somebody
      // else's: leave it untouched (its lease expires and it is queued again) and stop.
      throw new Error('The platform leased a different run to this one-shot worker. Update the platform (lease by run id) before using `replayable-runner run`.');
    }
    await sleep(pollMs);
  }
  return null;
}
