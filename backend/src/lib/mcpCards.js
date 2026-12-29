// What an assistant shows beside its answer: Replayable's own cards, by the open MCP Apps standard (a tool
// names a `ui://` page, the assistant reads it with resources/read and shows it in a frame of its own).
// ChatGPT and Claude show them; an app that does not know the standard shows the text answer, which
// stays complete without the card. What a card shows travels in `_meta` of the tool's result: the card gets
// it, the model does not (nor the picture's link).
import crypto from 'crypto';
import fs from 'fs';
import { runVerdict, isNotShown, isLeftOut } from './runPage/runTrace.js';
import { plainStep } from './runPage/stepLabels.js';
import { firstRealFailure } from './runPage/knownFault.js';
import { batchCounts, batchVerdict, ranButCheckedNothing } from './batchWords.js';
import { DEVICE_PROFILES } from './devices.js';
import { networkProblems } from './runAi.js';
import { ownPictureKey, signedScreenshot, CARD_TTL } from './screenshotLinks.js';

export const CARD_META = 'replayable/card';
export const CARD_MIME = 'text/html;profile=mcp-app';
const HTML = fs.readFileSync(new URL('../cards/card.html', import.meta.url), 'utf8');
// One page draws every card; each kind has an address of its own, for what the assistant is told of it. An app
// keeps a page by its address: a changed page has new ones.
const HASH = crypto.createHash('sha256').update(HTML).digest('hex').slice(0, 8);
export const cardUri = (name) => `ui://replayable/${name}-${HASH}.html`;

// tools: the words an app shows while a tool works and when it is done (at most 64 characters).
const CARDS = [
  { name: 'run', title: 'A run and its result', tools: { get_run: ['Reading the run…', 'Run read'], get_run_results: ['Reading the steps…', 'Steps read'], run_test: ['Starting the run…', 'Run started'] },
    description: 'The card shows the test, whether it is waiting, running or over (it keeps itself up to date), how many steps passed and, for a failed run, the step that failed, why, the screenshot of the page at that step, the requests that failed and the AI summary when one was written.' },
  { name: 'batch', title: 'A batch and its runs', tools: { get_batch: ['Reading the batch…', 'Batch read'], run_batch: ['Starting the batch…', 'Batch started'] },
    description: 'The card shows how many tests of the batch passed (it keeps itself up to date) and each test with its result, those that failed first with the reason.' },
  { name: 'projects', title: 'The projects of the workspace', tools: { list_projects: ['Reading the projects…', 'Projects read'] },
    description: 'The card lists the projects of the workspace. The person can open one there, choose one of its tests, see its steps and run it.' },
  { name: 'tests', title: 'Tests to choose from', tools: { list_tests: ['Reading the tests…', 'Tests read'] },
    description: 'The card lists the tests of the project. The person can choose one there, see its steps, and run it on an environment and a device of their choice.' },
  { name: 'plans', title: 'Batch plans to run', tools: { list_batch_plans: ['Reading the batch plans…', 'Batch plans read'] },
    description: 'The card lists the batch plans of the workspace. The person can choose one there and run it, on another environment if they want.' },
  { name: 'network', title: 'The failed requests of a run', tools: { get_run_network: ['Reading the requests…', 'Requests read'] },
    description: 'The card lists the requests of the run that failed, those to the tested site first.' },
  { name: 'usage', title: 'What is used this month', tools: { get_usage: ['Reading the usage…', 'Usage read'] },
    description: 'The card shows how many cloud minutes and how much storage the workspace used this month.' },
  { name: 'stories', title: 'Stories and their tests', tools: { get_traceability: ['Reading the stories…', 'Stories read'] },
    description: 'The card lists the stories with how their tests did and the open bugs. The person can open a story there to see its tests.' },
  { name: 'steps', title: 'A test and its steps', tools: { get_test: ['Reading the test…', 'Test read'] },
    description: 'The card shows the test with its steps in words. The person can run it from there.' },
  { name: 'past', title: 'Past runs and batches', tools: { list_runs: ['Reading the runs…', 'Runs read'], list_batches: ['Reading the batches…', 'Batches read'] },
    description: 'The card lists past runs or batches, the newest first, each with its result. The person can open one in the card.' },
].map((c) => ({ ...c, uri: cardUri(c.name) }));

export const cardResources = () => CARDS.map((c) => ({ uri: c.uri, name: c.name, title: c.title, description: c.description, mimeType: CARD_MIME }));

export function readCard(uri, { dashboardUrl }) {
  // An app remembers the addresses of an earlier release (Claude keeps the list of tools, an old chat its card):
  // those give the page of now, or the card would be "unable to reach" after every change of it (seen in Claude,
  // 2026-12-30). So the page must go on reading what earlier releases put into a card.
  const name = /^ui:\/\/replayable\/([a-z]+)-[0-9a-f]{8}\.html$/.exec(uri || '')?.[1];
  const c = CARDS.find((x) => x.name === name);
  if (!c) return null;
  const origin = new URL(dashboardUrl).origin;
  return { uri, mimeType: CARD_MIME, text: HTML, _meta: {
    // It asks no server for anything; its one outside thing is the screenshot.
    ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [origin] } },
    // ChatGPT's own settings, which other apps leave alone. The domain is given by ChatGPT's name for it and
    // not as the standard's `ui.domain`: each app wants its own form there (Claude's is a hash of its own).
    'openai/widgetDescription': c.description, 'openai/widgetDomain': origin, 'openai/widgetPrefersBorder': true,
    'openai/widgetCSP': { connect_domains: [], resource_domains: [origin], redirect_domains: [origin] },
  } };
}

/** The `_meta` of a tool that has a card, or null. */
export function cardMetaOfTool(tool) {
  const c = CARDS.find((x) => x.tools[tool]);
  return c ? { ui: { resourceUri: c.uri }, 'openai/outputTemplate': c.uri, 'openai/toolInvocation/invoking': c.tools[tool][0], 'openai/toolInvocation/invoked': c.tools[tool][1] } : null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const RAN_ON = { hosted: 'Cloud', browser: 'Own browser' };
const duration = (run) => (run.started_at && run.completed_at ? took(new Date(run.completed_at) - new Date(run.started_at)) : null);
function took(ms) {
  if (ms == null || !(ms >= 0)) return null;
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ''}`;
}
// Most rows a card is given; and how many of a list it shows at first.
const MOST = 100, ROWS = 8;
const clip = (text, most) => (text && text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text || null);
const STEP = { passed: ['Passed', 'passed'], failed: ['Failed', 'failed'], warned: ['Warning', 'warned'], left: ['Left out', ''] };
const OVER = ['completed', 'failed', 'skipped'];
// A step in the words of its page. What the recorder adds by itself is called "Note" there, beside its picture.
const stepWords = (s) => `${s.sequence}. ${s.action_type === 'storage-snapshot' ? 'Read what the browser stores (automatic)' : clip(plainStep(s), 200)}`;
const readRun = (id) => ({ name: 'get_run', arguments: { runId: id } });
const BADGE = { success: ['Passed', 'passed'], danger: ['Failed', 'failed'], info: ['Running', 'running'] };

/** What the card of one run shows, in the run page's own words. run: GET /runs/:id; results: its steps (GET /runs/:id/results). */
// log: its network log; ai: its written summary (routes/mcp.js aiSummaryOf); open: every step shown from the start.
export function runCard(run, results, { dashboardUrl, now = Date.now(), secret, log = null, ai = null, open = false } = {}) {
  const stopped = run.stopped_at ? { by: run.stopped_by_name || null } : null;
  const v = runVerdict({ status: run.status, results, expectedSteps: run.expected_steps ?? null, failureReason: run.failure_reason ?? null, noChecks: !!run.no_checks || ranButCheckedNothing(run), knownFault: run.known_fault ?? null, stopped, waitingFor: run.waiting_for_computer ?? null });
  const over = OVER.includes(run.status);
  const [badge, tone] = run.status === 'queued' ? ['Queued', 'running'] : stopped ? ['Stopped', ''] : run.status === 'skipped' ? ['Did not run', '']
    : BADGE[v.tone] || [v.title.length <= 28 ? v.title : 'Passed with warnings', 'warned'];
  const ran = results.filter((r) => !isLeftOut(r) && !isNotShown(r));
  const total = Math.max(ran.length, (run.expected_steps ?? 0) - (results.length - ran.length));
  const count = (s) => ran.filter((r) => r.status === s).length;
  const mark = { passed: 'p', failed: 'f', warned: 'w' };
  const failed = v.tone === 'danger' && v.step != null ? results.find((r) => r.sequence === v.step) || firstRealFailure(results) : null;
  // Only a result that was handed out with a link (the caller may see pictures), and of that one a shorter link.
  const key = failed?.screenshot_link ? ownPictureKey(failed) : null;
  const picture = key ? signedScreenshot(key, { ttl: CARD_TTL, now, ...(secret ? { secret } : {}) }) : null;
  const title = run.session_title || 'Test';
  const requests = badge === 'Failed' && log ? networkProblems(log, { results }).problems.filter((p) => p.to === 'site') : [];
  // "Run again" is the same test where and as it was: not offered in a browser this card cannot ask for.
  // Nor where its environment or its row of data was deleted: it would run with other values, and nobody would know.
  const gone = (run.environment_was && !run.environment_id) || (run.label && !run.dataset_row_id);
  const elsewhere = run.grid?.provider === 'browserstack' || (run.grid?.engine && run.grid.engine !== 'chromium');
  return {
    title, badge, tone,
    meta: [run.project_name, run.environment_name, RAN_ON[run.execution] || run.worker_name, over ? duration(run) : null].filter(Boolean).join(' · '),
    count: total ? (over ? `${count('passed') + count('warned')} of ${total} steps passed` : `${ran.length} of ${total} steps done`) : null,
    strip: total && total <= 120 ? ran.map((r) => mark[r.status] || 's').join('').padEnd(total, 's') : null,
    say: failed ? null : v.tone === 'success' ? null : [v.title === badge ? null : v.title, v.reason].filter(Boolean).join('. ') || null,
    problem: failed ? {
      what: v.lookAt ? v.title : `Step ${v.step}: ${v.what}`, why: v.reason || null,
      // `direct`: the picture itself, not a redirect to the storage, which the card's frame may not load from.
      picture: picture ? `${dashboardUrl}${picture}&direct=1` : null, alt: `The page at step ${failed.sequence}`,
    } : null,
    facts: [
      badge === 'Failed' && ai?.headline ? { title: 'AI summary', rows: [{ title: ai.headline, meta: ai.likelyCause || null }], note: ai.writtenBy } : null,
      requests.length ? { title: 'Requests that failed', rows: requests.slice(0, 5).map(requestRow), note: requests.length > 5 ? `${requests.length - 5} more in Replayable` : null } : null,
    ].filter(Boolean),
    // Every step in words, shown on a press.
    more: results.length > MOST ? `${results.length - MOST} more steps in Replayable` : null,
    rows: results.slice(0, MOST).map((r) => { const [says, tone] = STEP[isLeftOut(r) || isNotShown(r) ? 'left' : r.status] || STEP.left;
      return { title: stepWords(r), badge: says, tone, meta: r.status === 'failed' || r.status === 'warned' ? clip(r.error_message, 200) : null }; }), first: open ? null : 0,
    // What the card reads again until the run is over.
    live: over ? null : open ? { name: 'get_run_results', arguments: { runId: run.id } } : readRun(run.id),
    // What "Run again" calls: the same test, where and as it was; also where it had no environment (the test may have one
    // of its own since), and at the size it was recorded at (`viewport`) or that of the device named.
    again: over && !elsewhere && !gone && UUID.test(run.session_id) ? { name: 'run_test', arguments: { sessionId: run.session_id, environmentId: run.environment_id || 'none',
      ...(run.device_profile && !run.viewport ? { device: run.device_profile } : {}), ...(run.dataset_row_id ? { rows: [run.dataset_row_id] } : {}) } } : null,
    url: `${dashboardUrl}/runs/${run.id}/results`,
  };
}

// A run in a list: its badge, its colour, its place (what needs a look comes first) and its bar.
function runInList(r) {
  if (r.stopped_at) return ['Stopped', '', 3, 's'];
  if (r.status === 'failed') return ['Failed', 'failed', 0, 'f'];
  if (r.status === 'skipped') return ['Did not run', '', 1, 's'];
  if (r.status === 'running') return ['Running', 'running', 2, 's'];
  if (r.status === 'queued') return ['Queued', 'running', 4, 's'];
  if (r.known_fault) return ['Known issue', 'warned', 5, 'w'];
  return ranButCheckedNothing(r) ? ['Checked nothing', 'warned', 5, 'w'] : ['Passed', 'passed', 6, 'p'];
}

const testsOf = (n) => `${n} ${n === 1 ? 'test' : 'tests'}`;
const batchTitle = (b) => b.saved_batch_name || (b.tag ? `Tests tagged “${b.tag}”` : b.story ? `Tests of story ${b.story}` : b.all_tests ? 'All tests' : b.jira_scope?.kind ? `Tests of a Jira ${b.jira_scope.kind === 'version' ? 'version' : 'sprint'}` : 'Batch');
// `ran`: how many runs it has. None is not a pass; "Did not run", with the reason, as the Batches page says it.
const batchBadge = (b, tone, ran) => (b.status === 'running' ? ['Running', 'running'] : b.stopped_at ? ['Stopped', ''] : !ran ? (b.failure_reason ? ['Did not run', ''] : b.status === 'failed' ? ['Failed', 'failed'] : ['No test ran', 'warned'])
  : tone === 'danger' ? ['Failed', 'failed'] : tone === 'success' ? ['Passed', 'passed'] : ['Passed with warnings', 'warned']);
const stripOf = (marks) => (marks.length && marks.length <= 120 ? [...marks].sort((a, b) => 'pwfs'.indexOf(a) - 'pwfs'.indexOf(b)).join('') : null);
const stepsOf = (r) => (r.status === 'completed' && r.expected_steps && r.passed_count != null ? `${r.passed_count} of ${r.expected_steps} steps` : null);
const newest = (n, all) => (all > n ? `The newest ${n} are listed. Open Replayable for the others.` : null);

/** The card of a batch: GET /runs/batch/:id → { batch, runs }. */
export function batchCard({ batch, runs = [] }, { dashboardUrl }) {
  const over = batch.status !== 'running', v = batchVerdict(batchCounts(runs));
  const seen = runs.map((r) => [r, runInList(r)]).sort((a, b) => a[1][2] - b[1][2]);
  const done = runs.filter((r) => OVER.includes(r.status)).length;
  const [badge, tone] = batchBadge(batch, v.tone, runs.length);
  // Started again by what it was started with; where that would start other tests than these (a Jira sprint, a batch
  // of only the ones that failed: it keeps the tag of the batch it came from; one group of a plan; a plan that has an
  // environment and ran without), by the batch itself. Not when its plan is gone.
  const named = batch.triggered_by === 'rerun' || batch.one_group || (batch.saved_batch_id && batch.environment_name === 'As recorded') ? null : batch.saved_batch_id ? { savedBatch: batch.saved_batch_id } : batch.saved_batch_name || batch.jira_scope ? null
    : batch.tag ? { tag: batch.tag } : batch.story ? { story: batch.story } : batch.all_tests ? { all: true } : null;
  const same = named && { ...named, ...(batch.environment_name === 'As recorded' ? { asRecorded: true } : { environmentName: batch.environment_name }),
    ...(!named.savedBatch && batch.project_ids?.length ? { projectIds: batch.project_ids } : {}),
    // `desktop` is also what a batch "as recorded" says: left out, each test keeps the size it was recorded at.
    ...(batch.device_profile && batch.device_profile !== 'desktop' ? { device: batch.device_profile } : {}) };
  return {
    title: batchTitle(batch), badge, tone, meta: [batch.environment_name, over ? took(batch.took_ms) : null].filter(Boolean).join(' · '),
    count: over ? v.line : `${done} of ${testsOf(runs.length)} done`, strip: stripOf(seen.map(([, s]) => s[3])), say: over && !runs.length ? clip(batch.failure_reason, 300) : null, problem: null, choose: false,
    rows: seen.slice(0, MOST).map(([r, s]) => ({
      title: [r.session_title, r.label].filter(Boolean).join(' · '), badge: s[0], tone: s[1], call: readRun(r.id),
      meta: r.status === 'failed' && r.failure_line ? clip(r.failure_line, 160) : [r.project_name, stepsOf(r)].filter(Boolean).join(' · '),
    })), first: ROWS,
    more: runs.length > MOST ? `${runs.length - MOST} more in Replayable` : null,
    live: over ? null : { name: 'get_batch', arguments: { batchId: batch.id } },
    again: !over || !runs.length || (batch.saved_batch_name && !batch.saved_batch_id) ? null : { name: 'run_batch', arguments: same || { rerunOf: batch.id } }, url: `${dashboardUrl}/batches/${batch.id}`,
  };
}

const requestRow = (p) => ({ title: `${p.method} ${p.address}`, badge: p.status === 'failed' ? 'No answer' : String(p.status), tone: 'failed', meta: [p.step != null ? `Step ${p.step}` : null, p.error || (p.blockPage ? 'The site refused the visit' : null)].filter(Boolean).join(' · ') || null });

// What the person may choose before a run: `with` is added to what the button calls. The first is what happens unasked.
// The first environment says what the test has of its own: many have none, and one that needs its values is refused then.
function whereToRun(environments, tests) {
  const has = tests.filter((t) => t.default_environment_id !== null), own = tests.length === 1 && environments?.find((e) => e.id === tests[0].default_environment_id)?.name;
  const unasked = !has.length ? 'None' : own ? `The test’s own (${own})` : has.length < tests.length ? 'The test’s own, if it has one' : 'The test’s own';
  return [
    environments?.length ? { label: 'Environment', options: [{ text: unasked, with: {}, env: tests.length === 1 ? tests[0].default_environment_id ?? null : null }, ...environments.slice(0, MOST).map((e) => ({ text: e.name, with: { environmentId: e.id }, env: e.id }))] } : null,
    { label: 'Screen', options: [{ text: 'As recorded', with: {} }, ...DEVICE_PROFILES.map((d) => ({ text: d.label, with: { device: d.id } }))] },
  ].filter(Boolean);
}
// Rows of data as options. Some datasets are for certain environments only (`environmentIds`): offered in those.
const only = (r) => (r.environmentIds ? { envs: r.environmentIds } : {});
const rowOptions = (rows) => rows.slice(0, MOST).map((r) => ({ text: `${r.dataset}: ${r.identifier}`, with: { rows: [r.id] }, ...only(r) }));
function dataToRun(rows) {
  if (!rows?.length) return [];
  const own = rows.filter((r) => r.listed), envs = own.every((r) => r.environmentIds) ? [...new Set(own.flatMap((r) => r.environmentIds))] : null;
  return [{ label: 'Data', options: [
    ...(own.length ? [{ text: 'Its data (all rows)', with: {}, ...(envs ? { envs } : {}) }, { text: 'As written, once', with: { datasets: [] } }] : [{ text: 'As written', with: {} }]), ...rowOptions(rows)] }];
}

/** The projects of the workspace: GET /projects → { projects }. A press on one opens its tests in the card. */
export function projectsCard({ projects = [] }, { dashboardUrl }) {
  return {
    title: 'Projects', meta: projects.length ? `${projects.length} ${projects.length === 1 ? 'project' : 'projects'}` : null, badge: null, tone: null, count: null, strip: null, problem: null, choose: false,
    say: projects.length ? null : 'There is no project yet. A project is created in Replayable.',
    rows: projects.slice(0, MOST).map((p) => ({ title: p.name, meta: clip(p.description, 160), call: { name: 'list_tests', arguments: { projectId: p.id } } })), first: ROWS, find: 'Find a project',
    more: newest(MOST, projects.length), live: null, again: null, url: `${dashboardUrl}/projects`,
  };
}

/** The card to choose a test from: GET /sessions?projectId → its recorded tests, newest first. */
export function testsCard(sessions, project, { dashboardUrl, environments = [] }) {
  const ready = sessions.filter((s) => s.status === 'completed' && !s.is_helper && s.action_count > 0 && UUID.test(s.id));
  return {
    title: project?.name ? `Tests in ${project.name}` : 'Tests', meta: testsOf(ready.length), badge: null, tone: null, count: null, strip: null, problem: null,
    say: ready.length ? null : 'No test is recorded here yet. Tests are recorded with the Replayable recorder in Chrome.', choose: true,
    rows: ready.slice(0, MOST).map((s) => ({
      title: s.title, meta: [`${s.action_count} ${s.action_count === 1 ? 'step' : 'steps'}`, (s.tags || []).slice(0, 4).join(', ')].filter(Boolean).join(' · '),
      run: { name: 'run_test', arguments: { sessionId: s.id } }, steps: { name: 'get_test', arguments: { sessionId: s.id } },
    })), first: ROWS, find: 'Find a test', choices: ready.length ? whereToRun(environments, ready) : [],
    more: newest(MOST, ready.length), live: null, again: null, url: project ? `${dashboardUrl}/projects/${project.id}/sessions` : dashboardUrl,
  };
}

/** The card of a test: GET /sessions/:id → { session, actions }, its steps in the words of the test's page. */
// options: GET /sessions/:id/browser-options → { environments, rows } (names only).
export function stepsCard({ session, actions = [] }, { dashboardUrl, options = null }) {
  const n = actions.length, can = session.status === 'completed' && n > 0 && UUID.test(session.id);
  return {
    title: session.title || 'Test', meta: [`${n} ${n === 1 ? 'step' : 'steps'}`, (session.tags || []).slice(0, 4).join(', ')].filter(Boolean).join(' · '), badge: null, tone: null, count: null, strip: null, problem: null,
    say: n ? null : 'This test has no steps yet.', choose: false,
    rows: actions.slice(0, MOST).map((a) => ({ title: stepWords(a), badge: a.turned_off ? 'Turned off' : null, tone: '',
      meta: [a.warn_only ? 'Only warns when it fails' : null, a.only_if_shown ? 'Only if it is shown' : null].filter(Boolean).join(' · ') || null })), first: 20,
    more: n > MOST ? `${n - MOST} more in Replayable` : null, live: null, again: can ? { name: 'run_test', arguments: { sessionId: session.id } } : null, againSays: 'Run this test', choices: can ? [...whereToRun(options?.environments, [session]), ...dataToRun(options?.rows)] : [], url: `${dashboardUrl}/sessions/${session.id}`,
  };
}

/** A test that was not started because nothing gives it the values its steps name (422 VARIABLES_UNRESOLVED): what it
 * needs, and the data to choose from. `args`: what the run was asked with. */
export function needsDataCard(session, { dashboardUrl, options, names = [], args = {} }) {
  const rows = options?.rows || [], { environmentId, device, rows: given, datasets: _d, ...rest } = args;
  const needs = names.length ? `needs ${names.length === 1 ? 'a value' : 'values'} for ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}` : 'needs data';
  // Always "Choose…" first, also for a single row: one that merely stands there was not sent, and the run never started.
  const data = { label: 'Data', must: true, options: [{ text: 'Choose…', with: {} }, ...rowOptions(rows)] };
  const asked = environmentId && environmentId !== 'none' ? environmentId : environmentId ? null : session.default_environment_id ?? null, here = rows.filter((r) => !r.environmentIds || r.environmentIds.includes(asked));
  const it = names.length === 1 ? 'it' : 'them', places = !!options?.environments?.length, can = rows.length > 0 || places;
  const environment = options?.environments?.find((e) => e.id === environmentId)?.name, screen = DEVICE_PROFILES.find((d) => d.id === device)?.label;
  return {
    title: session.title || 'Test', meta: 'Not started yet', badge: null, tone: null, count: null, strip: null, problem: null, say: null, choose: false, rows: [], first: 0, more: null, live: null,
    // One of the rows was given and has not all of them (another dataset may).
    told: here.length && given?.length ? `The data chosen has no value for ${names.slice(0, 4).join(', ') || 'a step'}. Choose other data and press Run this test.` : here.length ? `This test ${needs}. Choose its data and press Run this test.`
      : places ? `This test ${needs}, and no dataset has ${it}. Choose an environment that has ${it} and press Run this test, or add ${it} in Replayable.` : `This test ${needs}. Add ${it} to an environment or a dataset in Replayable.`,
    asked,
    choices: can ? [...(rows.length ? [data] : []), ...whereToRun(options?.environments, [session])] : [], picked: { ...(environment ? { Environment: environment } : {}), ...(screen ? { Screen: screen } : {}) },
    again: can ? { name: 'run_test', arguments: rest } : null, againSays: 'Run this test', url: `${dashboardUrl}/sessions/${session.id}`,
  };
}

/** Past runs: of a test, of a project, or the runs one start made (`matrixId`: one for each row of its data), which are read again until all are over. */
export function runsCard(runs, { dashboardUrl, title = null, sessionId = null, projectId = null, matrixId = null }) {
  const seen = runs.map((r) => [r, runInList(r)]), over = runs.every((r) => OVER.includes(r.status)), one = runs[0]?.session_title;
  const v = batchVerdict(batchCounts(runs)), done = runs.filter((r) => OVER.includes(r.status)).length;
  const [badge, tone] = matrixId ? batchBadge({ status: over ? 'completed' : 'running' }, v.tone, runs.length) : [null, null];
  return {
    title: title || (matrixId ? one || 'Test' : sessionId ? 'Runs of this test' : 'Runs of this project'), badge, tone, problem: null, choose: false,
    meta: matrixId ? `${runs.length} runs, started together` : `${runs.length} ${runs.length === 1 ? 'run' : 'runs'}`,
    count: !matrixId ? null : over ? v.line.replace(/\btests?\b/g, (w) => (w === 'test' ? 'run' : 'runs')) : `${done} of ${runs.length} runs done`, strip: matrixId ? stripOf(seen.map(([, s]) => s[3])) : null,
    say: runs.length ? null : 'Nothing has run here yet.',
    // Runs of one test are told apart by their time (or their row), those of a project by their test.
    rows: seen.slice(0, MOST).map(([r, s]) => ({
      title: (matrixId ? r.label || r.device_profile : [sessionId ? null : r.session_title, r.label].filter(Boolean).join(' · ')) || null, at: matrixId ? null : r.started_at, badge: s[0], tone: s[1], call: readRun(r.id),
      meta: r.status === 'failed' ? clip(r.failure_line || r.failure_reason, 160) : stepsOf(r),
    })), first: ROWS, find: matrixId || sessionId ? null : 'Find a test', more: matrixId ? null : newest(MOST, runs.length), again: null,
    live: matrixId && !over ? { name: 'list_runs', arguments: { matrixId } } : null,
    url: matrixId ? `${dashboardUrl}/runs/matrix/${matrixId}` : sessionId ? `${dashboardUrl}/sessions/${sessionId}` : `${dashboardUrl}/projects/${projectId}/sessions`,
  };
}

/** The batch plans to choose one from: GET /saved-batches → { savedBatches }. */
export function plansCard({ savedBatches = [] }, { dashboardUrl, environments = [] }) {
  const what = (b) => { const s = b.selection || {}; return s.kind === 'tag' ? `Tests tagged “${s.tag}”` : s.kind === 'story' ? `Tests of story ${s.story}` : s.kind === 'jira' ? `A Jira ${s.of}` : s.kind === 'all' ? 'All tests of its projects' : 'Tests picked by hand'; };
  const LAST = { completed: ['Last: passed', 'passed'], failed: ['Last: failed', 'failed'], running: ['Running', 'running'] };
  return {
    title: 'Batch plans', meta: savedBatches.length ? `${savedBatches.length} ${savedBatches.length === 1 ? 'plan' : 'plans'}` : null, badge: null, tone: null, count: null, strip: null, problem: null, choose: true,
    say: savedBatches.length ? null : 'There is no batch plan yet. A plan is made in Replayable, on the Batches page.', runSays: 'Run this plan',
    rows: savedBatches.slice(0, MOST).map((b) => { const n = [...(b.tests || []).flat(), ...(b.loose || [])].filter((t) => !t.helper).length, [badge, tone] = LAST[b.last_status] || [null, null];
      return { title: b.name, badge, tone, meta: [what(b), testsOf(n), b.environment_name || 'As recorded'].join(' · '), run: { name: 'run_batch', arguments: { savedBatch: b.id } }, url: `${dashboardUrl}/batches/plans/${b.id}` }; }),
    first: ROWS, find: 'Find a plan', more: newest(MOST, savedBatches.length), live: null, again: null, url: `${dashboardUrl}/batches`,
    choices: savedBatches.length && environments.length ? [{ label: 'Environment', options: [{ text: 'The plan’s own', with: {} }, ...environments.slice(0, MOST).map((e) => ({ text: e.name, with: { environmentName: e.name } }))] }] : [],
  };
}

/** The requests of a run that failed: GET /runs/:id/network-log → { log }. */
export function networkCard({ log }, runId, { dashboardUrl }) {
  const found = log ? networkProblems(log) : null;
  return {
    title: 'Failed requests', meta: found ? `${found.problemCount} of ${found.requests} requests of the run` : null, badge: null, tone: null, count: null, strip: null, problem: null, choose: false,
    say: !found ? 'No network log was saved for this run.' : found.problemCount ? null : 'No request of this run failed.',
    rows: (found?.problems || []).map((p) => { const row = requestRow(p); return { ...row, tone: p.to === 'site' ? 'failed' : '', meta: [row.meta, p.to === 'site' ? null : 'Not the tested site'].filter(Boolean).join(' · ') || null }; }), first: ROWS,
    more: found && found.problemCount > found.problems.length ? `${found.problemCount - found.problems.length} more in Replayable` : null, live: null, again: null, url: `${dashboardUrl}/runs/${runId}/results`,
  };
}

const number = (n) => (Math.round(n * 10) / 10).toLocaleString('en-US');
/** What is used this month: GET /orgs/current/entitlements → { entitlements }. */
export function usageCard({ entitlements: e = {} }, { dashboardUrl }) {
  const end = e.usage?.period?.end;
  return {
    title: 'Usage', meta: end ? `this month ends on ${new Date(new Date(end) - 1).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}` : null,
    badge: null, tone: null, count: null, strip: null, problem: null, choose: false, say: null,
    rows: e.usage ? [
      { title: 'Cloud minutes', meta: `${number(e.usage.hostedMinutes || 0)} minutes used this month` },
      { title: 'Storage', meta: `${number(e.usage.storageGb || 0)} GB used` },
    ] : [], first: null, more: null, live: null, again: null, url: `${dashboardUrl}/settings#usage`,
  };
}

// The words of the Traceability page (frontend/src/lib/traceability.ts OUTCOME).
const OUTCOME = { passed: ['Passed', 'passed'], failed: ['Failed', 'failed'], blocked: ['Could not be judged', 'warned'], notChecked: ['Nothing checked', 'warned'], knownFault: ['Known issue', 'warned'], notRun: ['Not run yet', ''], running: ['Running', 'running'] };
const outcome = (o) => OUTCOME[o] || OUTCOME.notRun;
const bugs = (keys) => (keys?.length ? `Open ${keys.length === 1 ? 'bug' : 'bugs'}: ${keys.slice(0, 5).join(', ')}` : null);
/** The stories, or the tests of one (`story`): GET /traceability. */
export function storiesCard({ stories = [], tests = [], noStory = [], truncated = null }, { dashboardUrl, story = null, projectId = null, environmentId = null }) {
  const by = new Map(tests.map((t) => [t.id, t])), s = story ? stories.find((x) => x.key.toUpperCase() === String(story).toUpperCase()) : null, url = `${dashboardUrl}/traceability`;
  const base = { badge: null, tone: null, count: null, strip: null, problem: null, choose: false, live: null, again: null, first: ROWS, url };
  if (story) {
    const seen = new Set(), rows = (s?.testCases || []).flatMap((c) => c.testIds.map((id) => [c, by.get(id)])).filter(([, t]) => t && !seen.has(t.id) && seen.add(t.id));
    const [badge, tone] = s ? (s.ready ? ['Verified', 'passed'] : outcome(s.outcome)) : [null, null];
    return { ...base, title: `Story ${s?.key || story}`, badge, tone, meta: s ? [testsOf(rows.length), bugs(s.openBugs)].filter(Boolean).join(' · ') : null, say: s ? null : 'No test is linked to this story.',
      rows: rows.slice(0, MOST).map(([c, t]) => { const [b, colour] = outcome(t.outcome); return { title: t.title, badge: b, tone: colour, meta: [c.key, t.project, bugs((t.bugs || []).filter((x) => x.status === 'open').map((x) => x.key))].filter(Boolean).join(' · '), call: t.run?.id ? readRun(t.run.id) : null }; }), more: null };
  }
  return { ...base, title: 'Stories', meta: stories.length ? `${stories.length} ${stories.length === 1 ? 'story' : 'stories'}, ${stories.filter((x) => x.ready).length} verified` : null, find: 'Find a story',
    say: stories.length ? null : 'No test is linked to a story yet. Tests are linked to stories in Replayable.',
    rows: stories.slice(0, MOST).map((x) => { const [badge, tone] = x.ready ? ['Verified', 'passed'] : outcome(x.outcome);
      return { title: x.key, badge, tone, meta: [`${x.passed} of ${x.total} test cases passed`, bugs(x.openBugs)].filter(Boolean).join(' · '), call: { name: 'get_traceability', arguments: { story: x.key, ...(projectId ? { projectId } : {}), ...(environmentId ? { environmentId } : {}) } } }; }),
    more: [truncated ? `Only the first ${truncated} tests were looked at, so no story is called verified.` : null, stories.length > MOST ? newest(MOST, stories.length) : null, noStory.length ? `${testsOf(noStory.length)} without a story.` : null].filter(Boolean).join(' ') || null };
}

/** Past batches: GET /runs/batch → { batches, next }. */
export function batchesCard({ batches = [], next = null }, { dashboardUrl }) {
  return {
    title: 'Batches', meta: null, badge: null, tone: null, count: null, strip: null, problem: null, choose: false, say: batches.length ? null : 'No batch has run yet.',
    rows: batches.slice(0, MOST).map((b) => {
      const tone = batchVerdict({ total: b.run_count, passed: b.passed_count, failed: b.failed_count, unchecked: b.unchecked_count, knownIssue: b.known_issue_count, skipped: b.skipped_count, stopped: b.stopped_count }).tone;
      const [badge, colour] = batchBadge(b, tone, b.run_count);
      return { title: batchTitle(b), at: b.created_at, badge, tone: colour, call: { name: 'get_batch', arguments: { batchId: b.id } }, meta: [b.environment_name, b.verdict_line || (b.status !== 'running' && !b.run_count ? clip(b.failure_reason, 160) : null)].filter(Boolean).join(' · ') };
    }), first: ROWS,
    more: next ? `The newest ${batches.length} are listed. Open Replayable for the others.` : null, live: null, again: null, url: `${dashboardUrl}/batches`,
  };
}

/** The same card for somebody who may only look (a viewer): what starts a run is left out; a test to choose opens its steps. */
export function onlyLooking(card) {
  return { ...card, again: null, choices: [], told: null, choose: false, rows: card.choose ? (card.rows || []).map(({ run: _r, steps, ...row }) => ({ ...row, call: steps || null })) : card.rows };
}
