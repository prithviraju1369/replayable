// A run that a site's bot protection refused on a computer goes to the cloud, once.
//
// Seen on a real site: a large hotel site answered one laptop with its bot protection's
// refusal on every run (13 of 13) and let the same test through from the cloud's address.
// A site may judge by the address a visit comes from, so another place is a real second
// chance, and the platform already picks where a run goes (lib/runRoute.js): this is the
// one case where it picks again after the run has started.
//
// When (all of it):
//   - the run was on one of the organization's own computers (not our runners);
//   - the engine itself said "blocked" (a step result carries `visual_comparison.blocked`,
//     engine/blockDetection.js): never on an ordinary failure, never on a bare 403;
//   - the job was one the cloud may take (`kind_required = 'any'`: when it was queued, no address of the test is on the
//     person's own machine or network). A run somebody asked to keep on a computer
//     ('local') stays there;
//   - the server's runners may still take it NOW;
//   - it has not been handed over before. One second chance: a site that also refuses the
//     cloud ends the run as blocked, with the usual advice.
// Not the other way round: a run the cloud was refused is not sent to a computer.
//
// Pure: the caller reads the job, the computer, the results and the allowance.
// → { go: true, note } | { go: false, why }
export function rerouteBlocked({ job = null, worker = null, blocked = null, cloudAllowed = false, already = false, now = new Date() } = {}) {
  if (!job || !worker) return { go: false, why: 'no-job' };
  if (!worker.org_id || !['local', 'desktop', 'ci'].includes(worker.kind)) return { go: false, why: 'not-a-computer' };
  if (!blocked || blocked.skipped) return { go: false, why: 'not-blocked' };
  if (already) return { go: false, why: 'once' };
  if (job.kind_required !== 'any') return { go: false, why: 'not-for-the-cloud' };
  if (job.payload && job.payload.grid) return { go: false, why: 'browserstack' };
  // A test of a batch plan's group stays on the group's computer: its browser and the rest of the
  // group are there (batch plans, 2026-12-14). It ends as blocked; the group goes on.
  if (job.payload && job.payload.keep) return { go: false, why: 'group' };
  if (!cloudAllowed) return { go: false, why: 'no-minutes' };
  return {
    go: true,
    note: { from: String(worker.name || 'a computer').slice(0, 255), reason: 'bot-protection', vendor: String(blocked.vendor || 'bot protection').slice(0, 80), at: new Date(now).toISOString() },
  };
}

// The first step result of a run that says the site refused the browser, or null.
export const blockOf = (results = []) => (results || []).map(r => r?.visual_comparison?.blocked).find(b => b && !b.skipped) || null;
