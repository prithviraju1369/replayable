// What a batch is called wherever it is named (Slack, Zephyr, the JUnit file): by its batch plan, its tag, its story, or the
// Jira sprint or version it ran, by the keys of its stories (Jira's own names are kept nowhere).
const keys = (list) => { const k = (Array.isArray(list) ? list : []).filter(x => typeof x === 'string').slice(0, 5); return `${k.join(', ')}${list?.length > 5 ? ` and ${list.length - 5} more` : ''}`; };
const planOf = (batch) => (typeof batch?.saved_batch_name === 'string' ? batch.saved_batch_name.replace(/\s+/g, ' ').trim().slice(0, 100) : '');
/** "story \"WEB-1\"", "tag \"smoke\"", "Jira sprint (TT-1, TT-2)" */
export function batchMatch(batch) {
  if (batch?.jira_scope?.kind) return `Jira ${batch.jira_scope.kind === 'version' ? 'version' : 'sprint'} (${keys(batch.jira_scope.stories)})`;
  // Neither a tag, a story nor a Jira scope: every test of its projects (`all: true` when it was started).
  // Started from a batch plan, those are the plan's tests, not all there are.
  if (batch && !batch.story && !batch.tag) return planOf(batch) ? `batch plan "${planOf(batch)}"` : 'all tests';
  return batch?.story ? `story "${batch.story}"` : `tag "${batch?.tag ?? ''}"`;
}
/** The short name: the batch plan it was started from, else the story, the tag, or "Jira sprint". */
export const batchName = (batch) => planOf(batch) || batch?.story || batch?.tag || (batch?.jira_scope?.kind === 'version' ? 'Jira version' : batch?.jira_scope ? 'Jira sprint' : batch ? 'All tests' : 'Replayable');

// What a batch stores as its environment's name when it has none of its own (runBatchService AS_RECORDED says the same word).
const AS_RECORDED = 'As recorded';
/**
 * Which tests and where, as words a person reads in a message: "All tests, as recorded", "All tests on Staging",
 * "Tag "smoke" on Staging". ("all tests on As recorded" read as if "As recorded" were a place.)
 */
export function batchWhere(batch) {
  const what = batchMatch(batch), said = what.charAt(0).toUpperCase() + what.slice(1), env = batch?.environment_name;
  if (!env) return said;
  return env === AS_RECORDED ? `${said}, as recorded` : `${said} on ${env}`;
}
