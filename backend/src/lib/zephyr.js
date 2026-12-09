// Zephyr's rules that need no database and no network (Zephyr, formerly Zephyr Scale, SmartBear's
// test management in Jira; its public API v2). Every word sent is ours.

/** Where each region's data lives (Zephyr's own list); nothing a person types becomes an address. */
export const REGIONS = { us: 'https://api.zephyrscale.smartbear.com/v2', eu: 'https://eu.api.zephyrscale.smartbear.com/v2', au: 'https://au.api.zephyrscale.smartbear.com/v2', de: 'https://de.api.zephyrscale.smartbear.com/v2' };
/** A test case of Zephyr ("TT-T12"). */
export const isCaseKey = (k) => typeof k === 'string' && /^[A-Z][A-Z0-9_]{0,19}-T\d{1,9}$/.test(k.trim().toUpperCase());
export const projectOf = (k) => (isCaseKey(k) ? k.trim().toUpperCase().replace(/-T\d+$/, '') : null);
/** A key as a person may paste it: one line of the characters a token is made of. */
export const isToken = (t) => typeof t === 'string' && /^[A-Za-z0-9._\-=+/]{20,4000}$/.test(t.trim());

/**
 * The status of an execution for what a run came to (lib/traceability.js outcomeOf). Only a run that
 * passed is "Pass"; one that passed on a known fault is "Fail" (what it tests is still broken); one that
 * could not be judged is "Blocked"; one that checked nothing or did not run is "Not Executed". `names`: the statuses the project has, when known: a missing one is null.
 */
export function statusFor(outcome, names = null) {
  const want = outcome === 'passed' ? 'Pass' : outcome === 'failed' || outcome === 'knownFault' ? 'Fail' : outcome === 'blocked' ? 'Blocked' : 'Not Executed';
  if (!names) return want;
  return names.find(n => typeof n === 'string' && n.trim().toLowerCase() === want.toLowerCase()) ?? null;
}

/** The test cycle of a batch: its name in our words. */
export function cycleName(batchLabel, at = new Date()) {
  const when = new Date(at).toISOString().slice(0, 16).replace('T', ' ');
  return `Replayable: ${String(batchLabel || 'batch').replace(/[\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 120)}, ${when} UTC`;
}

/** Several runs of one test case in a batch (browsers, devices, data rows) are one execution: the worst of them. */
const WORST = ['failed', 'blocked', 'notRun', 'notChecked', 'knownFault', 'running', 'passed'];
export const worstOf = (outcomes) => WORST.find(o => outcomes.includes(o)) || 'notRun';
export const isProject = (k) => typeof k === 'string' && /^[A-Z][A-Z0-9_]{0,19}$/.test(k);

const SAID = { passed: 'passed', failed: 'failed a check', blocked: 'could not be judged (the site refused it, nothing ran it, or a variable was missing)', notChecked: 'ran and checked nothing', knownFault: 'failed on a known issue, as expected', notRun: 'did not run' };
/** The comment on an execution: what the run came to and where it is. */
export const commentOf = (outcome, url) => `Run by Replayable: it ${SAID[outcome] || 'did not run'}. The run: ${url}`;
/** The comment on an execution of several runs: each counted, the worst first. */
export function commentOfMany(outcomes, url) {
  const count = (o) => outcomes.filter(x => x === o).length;
  const parts = WORST.filter(o => count(o)).map(o => `${count(o)} ${SAID[o] || 'did not run'}`);
  return `Run by Replayable, ${outcomes.length} runs of this test case (browsers, devices or data rows): ${parts.join('; ')}. The worst counts here. The batch: ${url}`;
}
