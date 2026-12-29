// MCP (Model Context Protocol) endpoint: POST /api/mcp. An assistant connects with an API
// key and gets the published operations (lib/apiReference.js) as tools: find tests, run
// them, read results. Nothing here can edit, delete, invite or pay.
//
// Transport: "streamable HTTP" in its plain form. Every message is one POST with a JSON-RPC
// body and the answer is JSON in the response; there are no sessions and no server-sent
// stream (GET is 405), so any backend process can answer any request.
//
// A tool call does not touch the services directly. It makes the same HTTP request a
// program would make, to this server, with the caller's own key, so authentication, key
// scope, organization scope, feature checks and rate limits are exactly those of the API and
// cannot drift from it.
import express from 'express';
import { MCP_OPERATIONS, OPERATIONS, STEP_STATUSES, operationByTool } from '../lib/apiReference.js';
import { CATEGORY_LABEL } from '../lib/runAi.js';
import { CARD_META, batchCard, batchesCard, cardMetaOfTool, cardResources, needsDataCard, networkCard, onlyLooking, plansCard, projectsCard, readCard, runCard, runsCard, stepsCard, storiesCard, testsCard, usageCard } from '../lib/mcpCards.js';

// Replayable's cards (lib/mcpCards.js): every assistant is told of them; one that cannot show them shows the text answer.
// An address with `?cards=0` has the plain tools and no cards.
export const CARDS_FOR_EVERYBODY = true;
export const cardsFor = (req) => CARDS_FOR_EVERYBODY && req.query?.cards !== '0';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER_INFO = { name: 'replayable', title: 'Replayable', version: '1.0.0' };
const INSTRUCTIONS = 'Replayable runs recorded end-to-end tests of web applications. Typical flow: list_projects, list_tests, then run_test. run_test only starts the run: it answers at once with the run id and a link. Tell the person the run has started and give them the id and the link; do not keep asking for its status. When the person asks how it went, call get_run with the id: for a finished run it answers with the verdict and the steps that failed, and with the AI summary of the run when one has been written. get_run_results lists every step. get_run_network lists the requests of a run that failed or were refused, which is where the reason for a failed sign-in or a broken page usually is. A batch plan (list_batch_plans) is a team\'s saved set of tests with their order, data and environment; run_batch with `savedBatch` runs it the way the pipeline does, and `environmentName` picks another environment. get_batch gives each run of a batch with its AI headline and cause when written. A test is recorded by a person in the dashboard; these tools cannot create or change tests.';

// Where cards are shown the lists bring one, so a look on the way to a run has a tool of its own: find_tests.
const FLOW = 'Typical flow: list_projects, list_tests, then run_test.';
const CARD_INSTRUCTIONS = INSTRUCTIONS.replace(FLOW, 'To run a test the person names: find_tests with its name, then run_test. When the person asks to see something (projects, the tests of a project by its name, past runs, batches, batch plans, stories, usage), the list tool for it shows them a card in which they can open, choose and run: do not repeat the list in the answer.');

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const rpcResult = (id, result) => ({ jsonrpc: '2.0', id, result });

// The tools where cards are shown: the same ones, by the same names, the lists with a card. One tool for one thing: with
// a second beside it (show_projects), Claude took the one without the card every other time.
const matrixId = { name: 'matrixId', in: 'path', schema: { type: 'string', format: 'uuid' }, description: 'The runs one start made, one for each row of the test\'s data: the `matrixId` of run_test\'s answer.' };
const rerunOf = { name: 'rerunOf', in: 'body', schema: { type: 'string', format: 'uuid' }, description: 'The id of a finished batch: its tests run again, each on the environment, screen and data it had there.' };
// By its name: looking the id up first showed the card of the projects on the way to that of the tests.
const project = { name: 'project', in: 'query', schema: { type: 'string' }, description: 'The project by its name, instead of `projectId`.' };
const WITH_CARD = {
  listProjects: { summary: 'Show the projects of the workspace' }, listTests: { summary: 'Show the tests of a project', extra: [project], oneOf: ['projectId'] }, listBatches: { summary: 'Show the past batches' }, listBatchPlans: { summary: 'Show the batch plans' },
  listRuns: { summary: 'Show the past runs of a test or a project', extra: [project, matrixId] }, runBatch: { extra: [rerunOf] },
  runTest: { change: { environmentId: { schema: { type: 'string', anyOf: [{ format: 'uuid' }, { const: 'none' }] }, description: 'The environment whose variables the run uses, or `none` for a run without one. Default: the test\'s own default environment.' } } },
};
const cardOp = (op) => { const w = WITH_CARD[op.id]; return !w ? op : { ...op, ...(w.summary ? { summary: w.summary } : {}), ...(w.change ? { params: op.params.map((p) => (w.change[p.name] ? { ...p, ...w.change[p.name] } : p)) } : {}), ...(w.extra ? { params: [...op.params.map((p) => (w.oneOf?.includes(p.name) ? { ...p, required: false } : p)), ...w.extra], oneOf: [...(w.oneOf || op.oneOf), ...w.extra.map((p) => p.name)] } : {}) }; };
const FIND_TESTS = {
  id: 'findTests', tool: 'find_tests', method: 'GET', path: '/projects', summary: 'Find recorded tests by name', description: '',
  params: [{ name: 'name', in: 'query', required: true, schema: { type: 'string' }, description: 'Words of the test\'s name, in any order.' }],
};
// The names of an earlier release, which an app may still remember.
const EARLIER = { show_projects: 'list_projects', show_tests: 'list_tests', show_runs: 'list_runs', show_batches: 'list_batches' };
const toolByName = (name, cards) => {
  if (!cards) return operationByTool(name);
  if (name === FIND_TESTS.tool) return FIND_TESTS;
  const op = operationByTool(EARLIER[name] || name); return op && cardOp(op);
};
// The tests whose name has every word, of all projects; without one, the names there are, to choose the nearest.
async function findTests(projects, words, { call, dashboardUrl }) {
  const all = [], some = projects.slice(0, 100);
  for (let i = 0; i < some.length; i += 10) {
    const read = await Promise.all(some.slice(i, i + 10).map((p) => call({ method: 'GET', path: `/sessions?projectId=${p.id}`, body: null }).then((r) => [p, r.data?.sessions || []])));
    for (const [p, sessions] of read) for (const s of sessions) if (s.status === 'completed' && !s.is_helper && s.action_count > 0) all.push({ id: s.id, title: s.title, project: p.name, tags: s.tags?.length ? s.tags : undefined, url: `${dashboardUrl}/sessions/${s.id}` });
  }
  const want = words.toLowerCase().split(/\s+/).filter(Boolean), found = all.filter((t) => want.every((w) => t.title.toLowerCase().includes(w)));
  return found.length ? { tests: found.slice(0, 30), found: found.length } : { tests: [], found: 0, note: 'No test has all these words in its name.', names: all.slice(0, 100).map(({ id, title, project }) => ({ id, title, project })) };
}
// The arguments with the project's id for its name; or, when no single project is called that, the names there are.
async function withProjectId({ project: name, ...args }, { call }) {
  const { status, data } = await call({ method: 'GET', path: '/projects', body: null });
  if (status >= 400) return { refused: data?.error || `HTTP ${status}` };
  const all = data?.projects || [], want = String(name).trim().toLowerCase(), exact = all.filter((p) => p.name.trim().toLowerCase() === want);
  const found = exact.length ? exact : all.filter((p) => p.name.toLowerCase().includes(want));
  return found.length === 1 ? { args: { ...args, projectId: found[0].id } } : { refused: `${found.length ? 'More than one project is' : 'No project is'} called "${String(name).slice(0, 100)}".`, projects: (found.length ? found : all).slice(0, 50).map((p) => ({ id: p.id, name: p.name })) };
}
const read = (ctx, path) => ctx.call({ method: 'GET', path, body: null }).then((r) => (r.status < 400 ? r.data : null), () => null);
const environmentsOf = (ctx) => read(ctx, '/environments').then((d) => d?.environments || []);
// What the tools with a card of a plain read show: (data, arguments, { dashboardUrl, call }) → the card.
const READ_CARDS = {
  getBatch: (d, _a, ctx) => batchCard(d, ctx),
  getTest: async (d, a, ctx) => stepsCard(d, { ...ctx, options: await read(ctx, `/sessions/${a.sessionId}/browser-options?everyRow=1`) }),
  listProjects: (d, _a, ctx) => projectsCard(d, ctx),
  listTests: async (d, a, ctx) => { const [p, environments] = await Promise.all([read(ctx, `/projects/${a.projectId}`), environmentsOf(ctx)]); return testsCard(d.sessions, p?.project, { ...ctx, environments }); },
  listRuns: (d, a, ctx) => runsCard(d.runs, { ...ctx, ...a }),
  listBatches: (d, _a, ctx) => batchesCard(d, ctx),
  listBatchPlans: async (d, _a, ctx) => plansCard(d, { ...ctx, environments: await environmentsOf(ctx) }),
  getRunNetwork: (d, a, ctx) => networkCard(d, a.runId, ctx),
  getRunResults: async (d, a, ctx) => runCard((await read(ctx, `/runs/${a.runId}`)).run, d.results, { dashboardUrl: ctx.dashboardUrl, open: true }),
  getUsage: (d, _a, ctx) => usageCard(d, ctx),
  getTraceability: (d, a, ctx) => storiesCard(d, { ...ctx, ...a }),
};

export function toolList(operations = MCP_OPERATIONS, { cards = CARDS_FOR_EVERYBODY } = {}) {
  return (cards ? [...operations.map(cardOp), FIND_TESTS] : operations).filter((op) => op.tool).map((op) => {
    const required = op.params.filter((p) => p.required).map((p) => p.name);
    return {
      name: op.tool, title: op.summary,
      description: `${op.summary}. ${(cards && CARD_DESCRIPTIONS[op.id]) || (TOOL_DESCRIPTIONS[op.id] ?? op.description)}${op.oneOf && !TOOL_DESCRIPTIONS[op.id] ? ` Takes exactly one of: ${op.oneOf.join(', ')}.` : ''}`,
      inputSchema: { type: 'object', additionalProperties: false, properties: Object.fromEntries(op.params.map((p) => [p.name, { ...p.schema, description: p.description }])), ...(required.length ? { required } : {}) },
      annotations: { readOnlyHint: op.method === 'GET', destructiveHint: false, openWorldHint: op.method !== 'GET' },
      // How a caller signs in for this tool, for apps that read it per tool (ChatGPT).
      securitySchemes: [{ type: 'oauth2', scopes: ['mcp'] }],
      ...(cards && cardMetaOfTool(op.tool) ? { _meta: cardMetaOfTool(op.tool) } : {}),
    };
  });
}

// Starting a run only acknowledges it (owner's decision 2026-11-14, after trying a version
// in which the tools waited for the result): run_test and run_batch answer at once with the
// id and a link, and say to check later. Nothing here waits or polls. What IS done for the
// assistant: a status read of a FINISHED run comes with the verdict and the steps that did
// not simply pass, so "how did it go?" is one call, not two.
// What a tool SAYS about itself, where the API's own wording (lib/apiReference.js, written
// for a program: "read the run until…", "call it first") would read as an instruction to
// the assistant. Directories require tool descriptions to describe and nothing more: no
// instructions about how the model should behave (Claude's directory policy, the
// acknowledgment "tool descriptions contain no instructions about model behavior"). Keep
// every description here a statement of fact. Guidance on the flow belongs in the server's
// `instructions`, which is the protocol's place for it.
const TOOL_DESCRIPTIONS = {
  whoami: 'The workspace this connection acts for and the kind of credential in use.',
  runTest: 'Starts a run of a recorded test and answers at once with the run id, the status `queued` and a link to the run. It does not wait for the run to finish; the status and result of a run are available from get_run. With `auto` (the default) Replayable picks the place: a computer of the workspace that is online and free first (the person\'s own before a teammate\'s), otherwise the server\'s own runners. Refusals: `NO_WORKER` (nothing connected to run on), `VARIABLES_UNRESOLVED` (a variable of the test has no value).',
  runBatch: 'Starts one run for each completed test that carries the tag (or is linked to the story), or for every completed test with `all`, all against the named environment, and answers at once with the batch id and a link. With `asRecorded` instead of `environmentName`, each test runs on its own default environment, or as it was recorded. It does not wait for the runs to finish; the status of a batch and of its runs is available from get_batch. Tests are tagged in the dashboard. A batch plan (`savedBatch`, its name from list_batch_plans) runs its own tests, groups, order and data, on its own environment, or on `environmentName` when given: the plan\'s tab for that environment when it has one. Takes exactly one of `tag`, `story`, `all` and `savedBatch`.',
  getRun: '`status` is one of `queued`, `running`, `completed`, `failed`, `skipped`. `completed` means every step reported and none failed: the test passed. `failed` means a step failed, or the run itself broke, in which case `failureReason` says why. `skipped` means it was not judged: a person stopped it (`stoppedAt`, `stoppedBy`), or the test it starts from did not pass. For a finished run the answer also has the verdict, the step counts and the steps that did not pass, and `aiSummary` when an AI summary of the run has been written in the dashboard: for a failed run its cause, what happened and suggested next steps, for a passed run what the test covers.',
  getRunResults: `One result per step, in order. \`status\` is one of ${STEP_STATUSES.map((s) => `\`${s}\``).join(', ')}; \`error_message\` says why a step failed. A site that refused the automated browser is reported as a failed step that names the protection, never as a pass.`,
  getRunNetwork: 'The network problems of a run: the requests that failed or were answered 4xx or 5xx, at most 30, those to the tested site first and those to analytics, advertising and monitoring services last. Each has the step it happened in, the method, the address, the status, whose server it went to (`to`: `site` for the tested site, `other` for another company\'s service, `tracker` for analytics, advertising or monitoring, which often fail in an automated browser without any effect on the page), which server answered, and a short piece of the response body for fetch and XHR calls. Sign-in headers, cookies, password fields and the run\'s secret values were removed when the log was captured. Requests that succeeded are not listed; the whole log is on the run page\'s Network tab in the dashboard. Read only.',
  getBatch: 'The batch with one entry per run. The batch status is `running` until every run finished. A run whose AI summary has been written also carries `aiHeadline` (the summary in one sentence) and `aiCause` (why it failed, as a short label).',
  getRunJunit: 'The results of a run as JUnit XML, in `junit`: the form Zephyr, Xray, TestRail and most CI servers read. Failed is `failure`, a run that could not be judged is `error`, one that checked nothing is `skipped`.',
  getBatchJunit: 'The results of a batch as JUnit XML, in `junit`, with one entry for each run and for each test that was skipped: the form Zephyr, Xray, TestRail and most CI servers read.',
  getUsage: 'How much the workspace used this month (cloud minutes, storage, AI) and how long results are kept.',
};

// Where cards are shown. The assistant gets the same data as text; the person sees the card.
const CARD_DESCRIPTIONS = {
  listProjects: 'Shows the person every project of the workspace in a card, where they can open one, choose one of its tests and run it.',
  listTests: 'Shows the person the recorded tests of a project in a card, where they can choose one, see its steps and run it.',
  listRuns: 'Shows the person past runs in a card, the newest first, where they can open one.',
  listBatches: 'Shows the person the past batches of the workspace in a card, the newest first, where they can open one.',
  listBatchPlans: 'Shows the person the batch plans of the workspace in a card, where they can choose one and run it. A batch plan is a saved set of tests with their order, data and environment.',
  findTests: 'The recorded tests, of all projects, whose name has all the given words: id, name, project and tags. An answer in text, without a card.',
};

const STARTED = {
  runTest: (d) => ({ started: true, runId: d?.run?.id, next: 'Started. A run usually takes about a minute. Its status and result are available from get_run with this run id.' }),
  runBatch: (d) => ({ started: true, next: 'Started. The status of the batch and of its runs is available from get_batch with this batch id.' }),
};
const RUN_DONE = new Set(['completed', 'failed']);
const opById = (id) => OPERATIONS.find((o) => o.id === id);

// get_run on a finished run: its verdict and problem steps in the same answer.
// …and the run's AI summary when one has been written (services/runAiService.js). Read
// only: an assistant cannot ask for one to be written or use the chat, those spend the
// organization's tokens and are a person's to start in the dashboard.
export function aiSummaryOf(data) {
  const row = data?.summary;
  if (!row || row.status !== 'ready' || !row.summary) return null;
  const s = row.summary;
  return row.outcome === 'failed'
    ? { headline: s.headline, cause: CATEGORY_LABEL[s.category] || 'Cause not clear', confidence: s.confidence, whatHappened: s.whatHappened, likelyCause: s.likelyCause, evidence: s.evidence || [], nextSteps: s.nextSteps || [], ...(row.reused_from ? { sameFailureAsRun: row.reused_from } : {}), writtenBy: 'AI, from what the run recorded' }
    : { headline: s.headline, covers: s.tested || [], worthALook: s.notes || [], writtenBy: 'AI, from what the run recorded' };
}

const readResults = (runId, { call }) => call({ method: 'GET', path: `/runs/${runId}/results`, body: null });

async function withVerdict(out, runId, { call, dashboardUrl }, results = readResults(runId, { call })) {
  const [res, ai] = await Promise.all([
    results,
    call({ method: 'GET', path: `/runs/${runId}/ai`, body: null }).catch(() => null),
  ]);
  const aiSummary = ai && ai.status < 400 ? aiSummaryOf(ai.data) : null;
  if (aiSummary) out = { ...out, aiSummary };
  if (res.status >= 400 || res.data?.ok === false) return { ...out, next: 'Call get_run_results for the steps.' };
  const all = opById('getRunResults').compact(res.data, { dashboardUrl }, { runId });
  const notable = all.results.filter((r) => r.status !== 'passed');
  // A run that failed where no step did (the steps with a known fault passed, a run that did not get
  // through) is failed all the same: `failureReason` says why. One that passed because the only steps
  // that failed carry a known fault is neither passed nor failed (`run.knownFault` says which and why).
  const verdict = out.run?.status === 'completed' && out.run.knownFault ? 'known fault'
    : out.run?.status === 'failed' && !all.verdict.startsWith('failed') && all.verdict !== 'no results yet' ? 'failed'
    : out.checksNothing && all.verdict.startsWith('passed') ? `${all.verdict}, but the test checks nothing` : all.verdict;
  return { ...out, verdict, steps: all.steps, problemSteps: notable.slice(0, 30), note: notable.length ? 'problemSteps lists the steps that did not simply pass. get_run_results lists every step.' : 'Every step passed. get_run_results lists them.' };
}

// Arguments → the HTTP request of the operation. Only declared parameters travel, each
// checked against its declaration, so a tool call can never reach an option of the route
// that is not published (for instance `execution: "browser"`).
export function buildRequest(op, args = {}) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error('arguments must be an object');
  const known = new Set(op.params.map((p) => p.name));
  for (const k of Object.keys(args)) if (!known.has(k)) throw new Error(`Unknown argument "${k}"`);
  let path = op.path; const query = new URLSearchParams(); const body = {};
  for (const p of op.params) {
    const v = args[p.name];
    if (v === undefined || v === null || v === '') { if (p.required) throw new Error(`"${p.name}" is required`); continue; }
    const type = p.schema.type;
    if (type === 'boolean') {
      // Only a parameter DECLARED boolean, only a real true or false (never "true", 1 or
      // an object), and only in the body: a path or a query part is text.
      if (typeof v !== 'boolean') throw new Error(`"${p.name}" must be true or false`);
      if (p.in !== 'body') throw new Error(`"${p.name}" cannot be sent`);
      body[p.name] = v;
      continue;
    }
    if (type === 'integer') {
      // A whole number within the declared range, sent as text like every query part.
      if (typeof v !== 'number' || !Number.isInteger(v) || (p.schema.minimum != null && v < p.schema.minimum) || (p.schema.maximum != null && v > p.schema.maximum)) throw new Error(`"${p.name}" must be a whole number${p.schema.minimum != null && p.schema.maximum != null ? ` from ${p.schema.minimum} to ${p.schema.maximum}` : ''}`);
      if (p.in !== 'query') throw new Error(`"${p.name}" cannot be sent`);
      query.set(p.name, String(v));
      continue;
    }
    if (type === 'array') {
      if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !x)) throw new Error(`"${p.name}" must be a list of strings`);
    } else if (typeof v !== 'string') throw new Error(`"${p.name}" must be a string`);
    else if (v.length > 300) throw new Error(`"${p.name}" is too long`);
    if (p.schema.enum && !p.schema.enum.includes(v)) throw new Error(`"${p.name}" must be one of: ${p.schema.enum.join(', ')}`);
    if (p.schema.anyOf && v !== 'none' && !/^[0-9a-f-]{36}$/i.test(v)) throw new Error(`"${p.name}" must be an id (uuid) or none`);
    if (p.schema.format === 'uuid' && !/^[0-9a-f-]{36}$/i.test(v)) throw new Error(`"${p.name}" must be an id (uuid)`);
    if (p.in === 'path') path = path.replace(`{${p.name}}`, encodeURIComponent(v));
    else if (p.in === 'query') query.set(p.name, v);
    else body[p.name] = v;
  }
  if (op.oneOf) {
    // `false` chooses nothing (`all: false` beside a tag is the tag alone).
    const given = op.oneOf.filter((n) => args[n] !== undefined && args[n] !== null && args[n] !== '' && args[n] !== false);
    if (given.length !== 1) throw new Error(`Give exactly one of: ${op.oneOf.join(', ')}`);
  }
  const qs = query.toString();
  return { method: op.method, path: qs ? `${path}?${qs}` : path, body: op.method === 'GET' ? null : body };
}

// One JSON-RPC message → its answer, or null for a notification. `call(request)` performs
// the HTTP request and resolves to { status, data }.
// `looks`: the person may only look (a viewer): their cards offer no run, which would only be refused.
export async function handleMessage(msg, { looks = false, ...ctx } = {}) {
  const out = await answerTo(msg, ctx), card = looks && out?.result?._meta?.[CARD_META];
  if (card) out.result._meta = { ...out.result._meta, [CARD_META]: onlyLooking(card) };
  return out;
}
async function answerTo(msg, { call, dashboardUrl = null, cards = CARDS_FOR_EVERYBODY } = {}) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(msg?.id, -32600, 'Invalid Request');
  const { id, method, params } = msg;
  if (id === undefined) return null;                       // notifications (notifications/initialized, …)
  switch (method) {
    case 'initialize': {
      const asked = params?.protocolVersion;
      return rpcResult(id, { protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0], capabilities: { tools: { listChanged: false }, ...(cards ? { resources: { listChanged: false } } : {}) }, serverInfo: SERVER_INFO, instructions: cards ? CARD_INSTRUCTIONS : INSTRUCTIONS });
    }
    case 'ping': return rpcResult(id, {});
    case 'tools/list': return rpcResult(id, { tools: toolList(MCP_OPERATIONS, { cards }) });
    case 'tools/call': {
      const op = toolByName(params?.name, cards);
      if (!op) return rpcError(id, -32602, `Unknown tool: ${params?.name}`);
      const text = (value, isError = false) => rpcResult(id, { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 1) }], isError });
      let request, args = params?.arguments ?? {};
      try {
        request = buildRequest(op, args);
        if (cards && op.params.includes(project) && args.project) {
          const named = await withProjectId(args, { call });
          if (named.refused) return text({ refused: true, error: named.refused, projects: named.projects }, true);
          request = buildRequest(op, args = named.args);
        }
        if (op.id === 'listRuns' && args.matrixId) request.path = `/runs/matrix/${args.matrixId}`;
      } catch (err) { return text(err.message, true); }
      try {
        const { status, data } = await call(request);
        // A refusal of the API (not allowed, nothing to run on, not found) is an answer
        // the assistant should read and act on, not a protocol failure.
        if (cards && op.id === 'runTest' && data?.code === 'VARIABLES_UNRESOLVED') {
          const ctx = { call }, [of, options] = await Promise.all([read(ctx, `/sessions/${args.sessionId}`), read(ctx, `/sessions/${args.sessionId}/browser-options?everyRow=1`)]);
          const rows = (options?.rows || []).slice(0, 50).map((r) => ({ id: r.id, name: `${r.dataset}: ${r.identifier}` }));
          const answer = text({ refused: true, status, code: data.code, error: data?.error || `HTTP ${status}`, ...(rows.length ? { rows, note: 'Each of these data rows can be given to run_test in `rows`. The person can choose one in the card.' } : {}) }, true);
          if (of?.session) answer.result._meta = { [CARD_META]: needsDataCard(of.session, { dashboardUrl, options, names: (data.variables || []).map((v) => v.name), args }) };
          return answer;
        }
        if (status >= 400 || data?.ok === false) return text({ refused: true, status, code: data?.code, error: data?.error || `HTTP ${status}` }, true);
        if (op.id === 'findTests') return text(await findTests(data.projects || [], args.name, { call, dashboardUrl }));
        const out = op.compact ? op.compact(data, { dashboardUrl }, args) : data;
        if (STARTED[op.id]) {
          const answer = text({ ...out, ...STARTED[op.id](data) });
          // The card of a started run keeps itself up to date; this answer waits for nothing.
          if (cards && op.id === 'runTest') {
            const several = data.runs?.length > 1 && data.matrixId;
            const card = await call({ method: 'GET', path: several ? `/runs/matrix/${data.matrixId}` : `/runs/${data.run.id}`, body: null })
              .then(({ data: d }) => (several ? runsCard(d.runs, { dashboardUrl, matrixId: data.matrixId }) : runCard(d.run, [], { dashboardUrl })))
              // It IS started, also when it could not be read just now: said so, the card reads it again by itself.
              .catch(() => (several ? runsCard(data.runs.map((r) => ({ status: 'queued', ...r })), { dashboardUrl, matrixId: data.matrixId }) : runCard({ status: 'queued', ...data.run }, [], { dashboardUrl })));
            if (card) answer.result._meta = { [CARD_META]: card };
          }
          if (cards && op.id === 'runBatch') {
            const card = await call({ method: 'GET', path: `/runs/batch/${data.batchId}`, body: null }).then(({ data: d }) => batchCard(d, { dashboardUrl })).catch(() => batchCard({ batch: { id: data.batchId, status: 'running', environment_name: data.environmentName || null }, runs: [] }, { dashboardUrl }));
            if (card) answer.result._meta = { [CARD_META]: card };
          }
          return answer;
        }
        if (cards && READ_CARDS[op.id]) {
          const answer = text(out);
          try { answer.result._meta = { [CARD_META]: await READ_CARDS[op.id](data, args, { dashboardUrl, call }) }; } catch { /* the answer stands without its card */ }
          return answer;
        }
        if (op.id === 'getRun') {
          const done = RUN_DONE.has(data?.run?.status);
          const steps = cards || done ? readResults(args.runId, { call }) : null;
          steps?.catch(() => {});                          // read by both below; each says what it does without them
          // What a failed run's card says beside the step: the requests that failed, the AI summary.
          const failed = cards && data?.run?.status === 'failed', ctx = { call };
          const more = failed ? Promise.all([read(ctx, `/runs/${args.runId}/network-log`), read(ctx, `/runs/${args.runId}/ai`)]) : Promise.resolve([]);
          const answer = text(done ? await withVerdict(out, args.runId, { call, dashboardUrl }, steps).catch(() => out) : { ...out, next: 'Not finished yet. A run usually takes about a minute.' });
          // The card is beside the answer: without it (its steps could not be read) the answer stands.
          const card = cards ? await Promise.all([steps, more]).then(([s, [net, ai]]) => runCard(data.run, s.data.results, { dashboardUrl, log: net?.log || null, ai: ai ? aiSummaryOf(ai) : null })).catch(() => null) : null;
          if (card) answer.result._meta = { [CARD_META]: card };
          return answer;
        }
        return text(out);
      } catch (err) { return text(`The request could not be made: ${err.message}`, true); }
    }
    // The pages of the cards (MCP Apps). They hold no data of anybody.
    case 'resources/list': if (cards) return rpcResult(id, { resources: cardResources() }); break;
    case 'resources/templates/list': if (cards) return rpcResult(id, { resourceTemplates: [] }); break;
    case 'resources/read': if (cards) {
      const page = readCard(params?.uri, { dashboardUrl });
      return page ? rpcResult(id, { contents: [page] }) : rpcError(id, -32002, 'Resource not found');
    } break;
    default:
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

export function createMcpRouter({ port = process.env.BACKEND_PORT || 5000, fetchImpl = fetch } = {}) {
  const router = express.Router();
  const dashboardUrl = () => (process.env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '');
  router.post('/', async (req, res) => {
    // The caller's own credential and address travel with every inner request: the API
    // judges it as if the caller had made the request itself (scope, rate limit).
    const call = async ({ method, path, body }) => {
      const r = await fetchImpl(`http://127.0.0.1:${port}/api${path}`, {
        method, signal: AbortSignal.timeout(30_000),
        headers: { authorization: req.headers.authorization || '', 'x-forwarded-for': req.ip || '', ...(body ? { 'content-type': 'application/json' } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      return { status: r.status, data: await r.json().catch(() => null) };
    };
    const ctx = { call, dashboardUrl: dashboardUrl(), cards: cardsFor(req), looks: req.auth?.personRole === 'viewer' || req.auth?.role === 'viewer' };
    const input = req.body;
    if (Array.isArray(input)) {
      if (input.length === 0 || input.length > 20) return res.status(400).json(rpcError(null, -32600, 'Invalid Request'));
      const out = (await Promise.all(input.map((m) => handleMessage(m, ctx)))).filter(Boolean);
      return out.length ? res.json(out) : res.status(202).end();
    }
    const out = await handleMessage(input, ctx);
    return out ? res.json(out) : res.status(202).end();
  });
  // No server-initiated stream and no sessions to end.
  router.all('/', (_req, res) => res.set('Allow', 'POST').status(405).json(rpcError(null, -32000, 'Method not allowed: send JSON-RPC messages with POST')));
  return router;
}
