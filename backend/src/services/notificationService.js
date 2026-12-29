// Slack notifications. An organization stores an incoming-webhook URL (encrypted) and a
// mode: 'failures' (default) posts only failed runs/batches, 'all' posts every finish.
// Single runs and batches are reported once each, when they reach a final status;
// runs inside a batch are rolled up into the batch message instead of posting one by one.
import { markRuns } from './codeChecks.js';
import { batchWhere, batchName } from '../lib/batchName.js';
import { query } from '../db/connection.js';
import { gridLabel } from '../lib/browserstack.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { shareableReason } from '../lib/shareable.js';
import { keptMarks } from '../lib/expectedFailure.js';
import { batchCounts, batchVerdict } from '../lib/batchWords.js';
import { checkStepSql } from '../lib/runCounts.js';

export const SLACK_WEBHOOK_PREFIX = 'https://hooks.slack.com/';
const NOTIFY_MODES = new Set(['failures', 'all']);

export function dashboardUrl() {
  return (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '');
}

export async function getSlackSettings(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  let webhook = null;
  if (s.slack_webhook_enc) { try { webhook = decrypt(s.slack_webhook_enc); } catch { webhook = null; } }
  return { webhook, notify: NOTIFY_MODES.has(s.slack_notify) ? s.slack_notify : 'failures' };
}

export async function saveSlackSettings(orgId, { webhookUrl, notify } = {}) {
  const patch = {};
  if (webhookUrl !== undefined) {
    if (webhookUrl === null || webhookUrl === '') patch.slack_webhook_enc = null;
    else {
      const url = String(webhookUrl).trim();
      if (!url.startsWith(SLACK_WEBHOOK_PREFIX)) throw Object.assign(new Error(`A Slack incoming webhook URL starts with ${SLACK_WEBHOOK_PREFIX}`), { status: 400 });
      patch.slack_webhook_enc = encrypt(url);
    }
  }
  if (notify !== undefined) {
    if (!NOTIFY_MODES.has(notify)) throw Object.assign(new Error("notify must be 'failures' or 'all'"), { status: 400 });
    patch.slack_notify = notify;
  }
  await query(`UPDATE organizations SET settings = settings || $2::jsonb, updated_at = NOW() WHERE id = $1`, [orgId, JSON.stringify(patch)]);
  return getSlackSettings(orgId);
}

// Masked for display: keeps the workspace id so the user can tell which webhook is stored.
export function maskWebhook(url) {
  if (!url) return null;
  const m = url.match(/^https:\/\/hooks\.slack\.com\/services\/([^/]+)\/[^/]+\/.+$/);
  return m ? `https://hooks.slack.com/services/${m[1]}/…` : 'https://hooks.slack.com/…';
}

export async function sendSlack(webhook, payload, { fetchImpl = fetch } = {}) {
  const res = await fetchImpl(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) throw new Error(`Slack returned ${res.status}${res.status === 404 ? ' (webhook removed?)' : ''}`);
  return true;
}

// Every sentence here is read by people in a team's Slack: sentence case, the approved words ("known
// issue", "workspace", "computer", "the cloud"), a colon or a full stop where a dash would be (review round three, D2).
// "2 warnings", "2 known issues"; "passed" and "failed" are not nouns and take no s (the message used to say "2 passeds").
const plural = (n, word) => `${n} ${word}${n === 1 || /ed$/.test(word) ? '' : 's'}`;
// Text that is not ours in a Slack mrkdwn block: & < > escaped, so that nothing in it becomes a
// link, a mention (<!channel>, <@U…>) or a channel name in the team's Slack. It reads the same.
export const slackText = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// The words of a link (<url|words>): the same, and a | in them cannot start other words of the link.
const slackLabel = (v) => slackText(v).replace(/\|/g, '¦');

// Pure: the Slack Block Kit message for a finished run.
export function buildRunMessage({ run, session, project, counts, firstError, base = dashboardUrl() }) {
  const failed = run.status === 'failed';
  // A test from code that has no check left is never said to have passed; nor one that passed on a
  // known fault (services/codeChecks.js `known_fault`): only steps with a known fault failed.
  const fault = !failed && run.known_fault ? run.known_fault : null;
  // One verdict everywhere: the words of the run's own page ("Passed with a known issue", "Nothing checked", "Passed with warnings").
  const word = failed ? 'Test failed' : fault ? 'Test passed with a known issue' : run.no_checks ? 'Nothing checked' : counts?.warned ? 'Test passed with warnings' : 'Test passed';
  const title = `${word}: ${session.title}`;
  const link = `${base}/runs/${run.id}/results`;
  const grid = run.grid && typeof run.grid === 'object' ? run.grid : null;
  const ranOn = run.execution === 'browser' ? "in a person's own browser" : run.execution === 'hosted' ? 'in the cloud' : run.execution ? 'on a computer of the workspace' : '';
  const where = grid?.provider === 'browserstack' ? `on BrowserStack (${gridLabel(grid)})${grid.publicUrl || grid.sessionUrl ? `: <${grid.publicUrl || grid.sessionUrl}|open the session>` : ''}`
    : grid ? `in ${gridLabel(grid)}${ranOn ? ` ${ranOn}` : ''}`
    : ranOn;
  // A test's title and a project's name are anybody's words (a test from code takes its title from
  // the code): in mrkdwn, and in the message's text that Slack notifies with, they are escaped too.
  const lines = [`*Project:* ${slackText(project.name)}`, `*Steps:* ${counts.failed ? `${plural(counts.failed, 'failed')}, ` : ''}${run.no_checks ? `${counts.passed} done, none of them a check` : plural(counts.passed, 'passed')}${counts.warned ? `, ${plural(counts.warned, 'warning')}` : ''}`];
  if (where) lines.push(`*Ran:* ${where}`);
  if (run.triggered_by) lines.push(`*Started by:* ${slackText(startedByWords(run.triggered_by))}`);
  // In our own words: the fault is said in whoever marked the step's words, which stay on the run's page.
  if (fault) lines.push(`*Known issue:* ${fault.at?.length > 1 ? `steps ${fault.at.slice(0, 5).map(Number).join(', ')} failed` : `step ${Number(fault.at?.[0]) || '?'} failed`}, as expected while the issue is not fixed. Any other step that fails still fails the run.`);
  if (failed && firstError) lines.push(`*First failure:* step ${firstError.sequence}: ${slackText(String(firstError.error_message || '').split('\n')[0].slice(0, 200))}`);
  // A run that failed with no step failing says why: the steps with a known fault passed, or it did not start.
  // In our own words only (the reason may hold the page's or the code's own text), escaped all the same.
  else if (failed && run.failure_reason) lines.push(`*Why:* ${slackText(shareableReason(run.failure_reason))}`);
  return {
    text: `${word}: ${slackText(session.title)} (${slackText(project.name)}). ${link}`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: title, emoji: true } },
      { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } },
      { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open results' }, url: link, ...(failed ? { style: 'danger' } : {}) }] },
    ],
  };
}

// Pure: the message for a finished batch (one post for all its runs). Its first line is the sentence
// the batch's own page leads with (lib/batchWords.js): a batch whose tests check nothing is not "passed".
export function buildBatchMessage({ batch, runs, skipped = [], base = dashboardUrl() }) {
  const failed = batch.status === 'failed';
  const failedRuns = runs.filter(r => r.status === 'failed');
  const counts = batchCounts(runs), verdict = batchVerdict(counts);
  const link = `${base}/batches/${batch.id}`;
  // One sentence a person reads: "All tests, as recorded", "Tag "smoke" on Staging" (never "all tests on As recorded").
  const what = slackText(batchWhere(batch));
  const word = failed ? 'Batch failed' : counts.unchecked ? 'Batch ran, some tests check nothing' : counts.knownIssue ? 'Batch passed with a known issue' : 'Batch passed';
  const lines = [`*Result:* ${verdict.line}`, `*Matched:* ${what}`, `*Tests:* ${plural(counts.passed, 'passed')}${counts.unchecked ? `, ${counts.unchecked} checked nothing` : ''}${counts.knownIssue ? `, ${counts.knownIssue} passed with a known issue` : ''}${failedRuns.length ? `, ${plural(failedRuns.length, 'failed')}` : ''}${skipped.length ? `, ${skipped.length} left out` : ''}`];
  if (counts.unchecked) lines.push('A test without a check passes whenever its steps can be done, even when the page is wrong.');
  if (batch.github_repo && batch.github_sha) lines.push(`*Commit:* <https://github.com/${batch.github_repo}/commit/${batch.github_sha}|${batch.github_repo}@${batch.github_sha.slice(0, 7)}>${batch.github_ref ? ` (${slackText(batch.github_ref.replace(/^refs\/heads\//, ''))})` : ''}${batch.github_run_url ? ` · <${batch.github_run_url}|CI run>` : ''}`);
  if (failedRuns.length) lines.push(`*Failed:* ${failedRuns.slice(0, 8).map(r => `<${base}/runs/${r.id}/results|${slackLabel(r.session_title)}>`).join(', ')}${failedRuns.length > 8 ? ` and ${failedRuns.length - 8} more` : ''}`);
  return {
    text: `${word}: ${what}. ${verdict.line}. ${link}`,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: `${word}: ${batchName(batch)}`, emoji: true } },
      { type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } },
      { type: 'actions', elements: [{ type: 'button', text: { type: 'plain_text', text: 'Open batch report' }, url: link, ...(failed ? { style: 'danger' } : {}) }] },
    ],
  };
}

// Who or what started a run, as the dashboard's "Started by" says it (frontend lib/startedBy.ts).
const personFrom = (from) => `a person, from ${from}`;
const STARTED_BY = { dashboard: personFrom('the dashboard'), manual: personFrom('the dashboard'), extension: personFrom('the recorder'), desktop: personFrom('the desktop app'), cli: personFrom('the command line'),
  dataset: 'a person, once per data row', schedule: 'a schedule', ci: 'CI (a pipeline)', batch: 'a batch', api: 'the API', mcp: 'an AI assistant', agent: 'Ask Replayable' };
export const startedByWords = (trigger) => { const t = String(trigger || ''); return STARTED_BY[t] || (t.startsWith('claude') ? STARTED_BY.mcp : t); };

async function orgIdForRun(runId) {
  const { rows } = await query(`SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1`, [runId]);
  return rows[0]?.org_id || null;
}

function shouldPost(settings, failed) {
  return !!settings.webhook && (settings.notify === 'all' || failed);
}

// Called by runService.updateRunStatus once a run (not part of a batch) reaches a final status.
export async function notifyRunFinished(runId, { fetchImpl = fetch } = {}) {
  const orgId = await orgIdForRun(runId);
  if (!orgId || !(await orgHasNotifications(orgId))) return false;
  const { rows: [row] } = await query(
    `SELECT r.id, r.status, r.execution, r.triggered_by, r.batch_id, r.grid, r.failure_reason, r.expected_failure, s.title AS session_title, p.name AS project_name
     FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1`, [runId]);
  if (!row || row.batch_id) return false;
  const settings = await getSlackSettings(orgId);
  if (!shouldPost(settings, row.status === 'failed')) return false;
  await markRuns([row]);
  const { rows: results } = await query(`SELECT rr.sequence, rr.status, rr.error_message, COALESCE(rr.action_snapshot->>'action_type', a.action_type) AS action_type FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = $1 ORDER BY rr.sequence`, [runId]);
  const counts = { passed: results.filter(r => r.status === 'passed').length, failed: results.filter(r => r.status === 'failed').length, warned: results.filter(r => r.status === 'warned').length };
  // The first failure said is the first of a step without a known fault: that one failed the run.
  const marked = new Set(keptMarks(row.expected_failure).flatMap(m => m.at));
  const failures = results.filter(r => r.status === 'failed');
  const firstError = failures.find(r => !marked.has(r.sequence)) || failures[0] || null;
  const { expected_failure: _copy, ...run } = row;
  const message = buildRunMessage({ run, session: { title: row.session_title }, project: { name: row.project_name }, counts, firstError });
  await sendSlack(settings.webhook, message, { fetchImpl });
  return true;
}

// Called by runBatchService.maybeCompleteBatch exactly once per batch.
export async function notifyBatchFinished(batchId, { fetchImpl = fetch } = {}) {
  const { rows: [batch] } = await query(`SELECT id, tag, story, jira_scope, saved_batch_name, environment_name, status, org_id, github_repo, github_sha, github_ref, github_run_url FROM run_batches WHERE id = $1`, [batchId]);
  if (!batch || !(await orgHasNotifications(batch.org_id))) return false;
  const settings = await getSlackSettings(batch.org_id);
  if (!shouldPost(settings, batch.status === 'failed')) return false;
  // With how many of each run's steps were checks: a run that checked nothing is not said to have passed.
  const check = checkStepSql(`COALESCE(rr.action_snapshot->>'action_type', a.action_type)`, `COALESCE(rr.action_snapshot->>'value', a.value, '')`);
  const { rows: runs } = await query(
    `SELECT r.id, r.status, s.title AS session_title,
            (SELECT COUNT(*)::int FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = r.id AND ${check}) AS check_count
       FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.batch_id = $1 ORDER BY s.title`, [batchId]);
  await markRuns(runs);
  const { rows: skipped } = await query(`SELECT session_title FROM run_batch_skips WHERE batch_id = $1`, [batchId]);
  await sendSlack(settings.webhook, buildBatchMessage({ batch, runs, skipped }), { fetchImpl });
  return true;
}

export async function sendSlackTest(orgId, { fetchImpl = fetch } = {}) {
  const settings = await getSlackSettings(orgId);
  if (!settings.webhook) throw Object.assign(new Error('No Slack webhook is saved'), { status: 400 });
  await sendSlack(settings.webhook, {
    text: 'Replayable is connected to this channel.',
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: `:white_check_mark: *Replayable is connected.* ${settings.notify === 'all' ? 'Every finished run and batch is' : 'Failed runs and batches are'} posted here. <${dashboardUrl()}/settings|Change this in Settings>.` } }],
  }, { fetchImpl });
  return true;
}

// Notifications go out for every workspace that set them up.
async function orgHasNotifications(orgId) {
  return !!orgId;
}
