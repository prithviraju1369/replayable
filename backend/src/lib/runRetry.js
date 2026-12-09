// A failed test is tried again . The rules, in
// words, and nothing that touches the database:
//
//   - The TEST says how many more times (0 to 3, `sessions.retries`; the job carries the
//     number). Nobody else does: not the run, not the server.
//   - A try is the whole test from its first step, in a new browser: the platform puts the
//     run's job back in the queue and whatever may run it takes it (the same rules of
//     where a run goes; often the same computer a second later). The engines know nothing
//     of it, so every engine in people's hands retries.
//   - Only a run that FAILED is tried again. A run with warnings passed. A run whose only
//     failures are steps with a known fault (lib/expectedFailure.js) is amber, as expected:
//     not tried again (the same judge says so first, routes/runs.js retryFailedRun).
//   - Not tried again: a run the site's bot protection refused (asking again changes
//     nothing and reads as an attack; it has its own one hand-over to the cloud), and a
//     run on a command line that runs exactly one job and leaves (`oneShot` without
//     `retries`: nobody would take the second try).
//   - What happened is kept on the run (`runs.retried`), so its page can say "passed on
//     the 2nd try" and what the 1st try failed on: a test that needs a second try is
//     telling something about the site or about itself.
//   - A try in the cloud uses cloud minutes like any run: the minutes of the tries that
//     failed there are kept in the note and counted when the run ends, however it ends
//     (jobService.failRunIfUnfinished counts them too).
//   - The cloud takes another try only while the server's runners may take it
//     are left, counting what this run has used so far; never on the one-time free cloud
//     minutes. Otherwise a run that failed on a computer is tried again on the
//     organization's computers only, and one that failed in the cloud is not tried again
//     (routes/runs.js retryFailedRun).
export const MAX_RETRIES = 3;

// → 0..3, or null for a value that is not one (the caller refuses it).
export function retriesOf(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_RETRIES ? n : null;
}

const firstLine = (s) => String(s == null ? '' : s).split('\n')[0].replace(/\s+/g, ' ').trim().slice(0, 300);

// → { go: true, note } or { go: false, why }.
//   job      { retries }
//   worker   { kind, name, org_id, capabilities } that reports the failure
//   retried  the run's notes so far
//   failure  { blocked, first: { sequence, actionType, error } | null, failed, startedAt, knownFault }
//            (`knownFault`: the judge makes this run amber, a known fault, not a failure)
export function retryDecision({ job, worker, retried = [], failure = {}, now = new Date() }) {
  const allowed = retriesOf(job && job.retries) || 0;
  const used = Array.isArray(retried) ? retried.length : 0;
  if (allowed <= 0) return { go: false, why: 'not-asked' };
  if (used >= allowed) return { go: false, why: 'used-up' };
  if (failure.knownFault === true) return { go: false, why: 'known-fault' };
  if (failure.blocked) return { go: false, why: 'bot-protection' };
  const caps = (worker && worker.capabilities) || {};
  if (caps.oneShot === true && caps.retries !== true) return { go: false, why: 'one-shot' };
  const cloud = !!worker && !worker.org_id;
  const started = failure.startedAt ? new Date(failure.startedAt).getTime() : NaN;
  const minutes = Number.isFinite(started) ? Number(Math.max(0.1, (now.getTime() - started) / 60000).toFixed(3)) : 0;
  const first = failure.first || null;
  return {
    go: true,
    note: {
      try: used + 1,
      of: allowed + 1,
      sequence: first && Number.isInteger(Number(first.sequence)) ? Number(first.sequence) : null,
      actionType: first && first.actionType ? String(first.actionType).slice(0, 60) : null,
      error: first ? firstLine(first.error) : firstLine(failure.reason) || null,
      failed: Number(failure.failed) || 0,
      on: cloud ? 'cloud' : String((worker && worker.name) || 'a computer').slice(0, 120),
      // Only the cloud's time is metered (usageService.recordHostedRunMinutes).
      ...(cloud && minutes > 0 ? { cloudMinutes: minutes } : {}),
      at: now.toISOString(),
    },
  };
}

// The cloud minutes of the tries that failed before the last one.
export function earlierCloudMinutes(retried) {
  if (!Array.isArray(retried)) return 0;
  return Number(retried.reduce((sum, t) => sum + (Number(t && t.cloudMinutes) > 0 ? Number(t.cloudMinutes) : 0), 0).toFixed(3));
}

// "passed on the 2nd try", for the notice and the assistant's answer.
export function triesSummary(retried, status) {
  const n = Array.isArray(retried) ? retried.length : 0;
  if (!n) return null;
  const ord = (k) => `${k}${k % 10 === 1 && k % 100 !== 11 ? 'st' : k % 10 === 2 && k % 100 !== 12 ? 'nd' : k % 10 === 3 && k % 100 !== 13 ? 'rd' : 'th'}`;
  if (status === 'completed') return `passed on the ${ord(n + 1)} try`;
  if (status === 'failed') return `failed ${n + 1} times`;
  return `on its ${ord(n + 1)} try`;
}
