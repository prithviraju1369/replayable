// The published part of the API: the operations a program or an agent needs to find tests,
// run them and read the verdict. ONE list, three readers:
//   - GET /api/openapi.json           (lib/openapi.js builds the OpenAPI document from it)
//   - POST /api/mcp                   (routes/mcp.js offers each operation as an MCP tool)
//   - http://localhost:3000/docs     (scripts/build-api-docs.mjs writes site/docs.html)
// The routes themselves live in routes/*.js and have many more operations (recording,
// editing, organization management, billing); those are the dashboard's and the
// recorder's, may change without notice and are deliberately not listed here.
//
// Promise for what IS listed: fields are added, never renamed or removed, and a parameter
// that is accepted today stays accepted. Change an entry only in that direction.
//
// `params[].in` is path | query | body. `tool` is the MCP tool name. `compact(data, ctx)`
// turns the raw answer into what a tool call returns: the fields an agent decides on,
// without recorder internals (locator chains, snapshots) that would fill its context.
// `example` is a real answer from a development server, shortened.

import { CATEGORY_LABEL, networkProblems, NETWORK_PROBLEM_LIMIT } from './runAi.js';
import { KINDS as PLACEHOLDER_KIND_NAMES } from './placeholderFormat.js';

const ID = { type: 'string', format: 'uuid' };
export const RUN_STATUSES = ['queued', 'running', 'completed', 'failed', 'skipped'];
export const STEP_STATUSES = ['passed', 'failed', 'warned', 'skipped'];
// `browser` (the extension replays the run itself) is not offered here on purpose: its
// answer carries the steps with secret variables resolved.
export const EXECUTIONS = ['auto', 'local', 'hosted'];

const link = (ctx, path) => (ctx?.dashboardUrl ? `${ctx.dashboardUrl}${path}` : undefined);
// How get_run_network says whose server a failed request went to (lib/requestParty.js).
const TO_NOTE = '`to` says whose server a request went to: `site` is the tested site, `other` another company\'s service, `tracker` an analytics, advertising or monitoring service (those often fail in an automated browser and have no effect on the page).';
// `aiHeadline` / `aiCause`: the run's AI summary in one line and the label of its cause,
// on the routes that carry them (a batch's runs) and only when a summary is ready.
const aiReady = (r) => r.ai_status === 'ready';
// Where a run went: nobody picks the place any more (lib/runRoute.js), so the answer says it.
const RAN_ON = { hosted: 'cloud', push: 'cloud', desktop: 'computer', local: 'computer', ci: 'pipeline', browser: 'browser' };
const runSummary = (r, ctx) => r && ({
  id: r.id, testId: r.session_id, status: r.status, failureReason: r.failure_reason ?? undefined,
  // absent until something has taken the run; `computer` names the organization's own computer
  ranOn: RAN_ON[r.execution] ?? undefined, computer: r.worker_name ?? undefined,
  device: r.device_profile, expectedSteps: r.expected_steps, reportedSteps: r.result_count,
  passed: r.passed_count, failed: r.failed_count, warned: r.warned_count,
  startedAt: r.started_at, completedAt: r.completed_at, batchId: r.batch_id ?? undefined,
  // a person ended it before it was over (services/stopService.js)
  stoppedAt: r.stopped_at ?? undefined, stoppedBy: r.stopped_by_name ?? undefined,
  // a site refused it on a computer and the cloud then ran it (lib/blockedReroute.js)
  rerouted: r.rerouted ?? undefined,
  // it passed because the only steps that failed carry a known issue (lib/expectedFailure.js)
  knownFault: r.known_fault ? { steps: r.known_fault.at, why: r.known_fault.why } : undefined,
  // the test asks for a failed run to be tried again, and this run was (lib/runRetry.js):
  // how many tries there were so far, and what each earlier one failed on
  tries: Array.isArray(r.retried) && r.retried.length ? r.retried.length + 1 : undefined,
  failedTries: Array.isArray(r.retried) && r.retried.length ? r.retried.map((t) => ({ try: t.try, step: t.sequence ?? undefined, error: t.error ?? undefined, ranOn: t.on === 'cloud' ? 'cloud' : 'computer' })) : undefined,
  testTitle: r.session_title, project: r.project_name,
  aiHeadline: aiReady(r) && r.ai_headline ? r.ai_headline : undefined,
  aiCause: aiReady(r) && r.ai_category ? CATEGORY_LABEL[r.ai_category] || 'Cause not clear' : undefined,
  url: link(ctx, `/runs/${r.id}/results`),
});
const target = (a) => a.locator_value_1 || a.code?.shown || undefined;

// Dynamic placeholders: values a workspace defines once and any test uses as {{NAME}} (routes/dynamicPlaceholders.js).
const PLACEHOLDER_ID = { name: 'placeholderId', in: 'path', required: true, schema: ID, description: 'The placeholder, from the list of placeholders.' };
const PLACEHOLDER_KINDS = [...PLACEHOLDER_KIND_NAMES];
const PLACEHOLDER_CONFIG = [
  'Its settings, by kind.',
  '`date`: `{ "offset": { "amount": 1, "unit": "day" }, "format": "ddd, MMM D", "timezone": null, "language": "en", "then": null }`. `unit` is `minute`, `hour`, `day`, `working_day` (Monday to Friday only), `week`, `month` or `year`; `amount` may be negative; a month or year keeps the day where the month has it and takes its last day otherwise. `timezone` (a name such as `Europe/Berlin`) is the run\'s own when `null`. The format\'s parts are `YYYY` `YY` `MMMM` `MMM` `MM` `M` `DD` `D` `Do` `dddd` `ddd` `Q` (quarter) `W` (ISO week), `HH` `H` `hh` `h` `mm` `ss` `A` `a` for the time, `Z` for the zone\'s offset (+05:30), `X` and `x` for seconds and milliseconds since 1970; text in [square brackets] is written as it is. `language` (`en`, `de`, `fr`, `es`, `it`, `nl`, `pt` or `ja`) names the months and weekdays; `Do` is English only. `then`, applied after the offset in the placeholder\'s zone: `next_monday` … `next_sunday` (the first such day after the date), `start_of_month`, `end_of_month`, `start_of_next_month`, `skip_weekend` (Saturday and Sunday move to Monday), `start_of_day`, `round_up_5m`, `round_up_15m`, `round_up_30m` or `round_up_hour`.',
  '`timestamp`: `{ "unit": "seconds" }` or `milliseconds`.',
  '`first_name`, `last_name`, `full_name`, `username`, `phone`, `street_address`, `city`, `state`, `postcode`, `country_name`, `company`, `job_title`, `website`: `{ "country": "US" }`, one of `US`, `GB`, `IN`, `DE`, `FR`, `CA`, `AU`; made up, written the way that country writes them, phone numbers from the ranges kept for examples where the country has one, websites under example.com or .example only.',
  '`unique_email`: `{ "base": "qa@yourcompany.com" }` gives qa+…@yourcompany.com, `null` an address at example.com.',
  '`random_number`: `{ "min": 1, "max": 28 }`, both included.',
  '`amount`: `{ "min": 10, "max": 99.95, "decimals": 2, "language": "en", "grouping": true, "currency": "USD" }`; `language` as for a date or `en-IN` (lakh grouping), `currency` `null` or one of `USD`, `EUR`, `GBP`, `INR`, `JPY`, `AUD`, `CAD`.',
  '`counter`: `{ "start": 1, "step": 1, "padding": 0 }`: goes up by `step` for every run that uses it, written with at least `padding` digits; changing `start` starts it again.',
  '`one_of`: `{ "values": ["Standard", "Deluxe"] }`, 1 to 100 texts of up to 500 characters; one is picked for each run.',
  '`uuid`: `{}`.',
  '`unique_text`: `{ "length": 8 }`, 4 to 64. `random_letters`: `{ "length": 8 }`, 1 to 64.',
  '`text`: `{ "mode": "characters", "count": 255, "style": "with_symbols" }`; `mode` `words` (1 to 200) or `characters` (exactly `count`, 1 to 5000; an emoji counts as one); `style` `sentence`, `letters`, `letters_digits`, `with_symbols`, `unicode`, `emoji` or `spaces_around`.',
  '`password`: `{ "length": 16, "upper": true, "lower": true, "digits": true, "symbols": true }`, 8 to 64 characters, each kind chosen at least once; never shown with the run\'s values.',
  '`template`: `{ "text": "Order for {{FULL_NAME}} on {{CHECK_IN}}" }`, up to 1000 characters; its names (other placeholders, built-in values, the environment\'s, the dataset row\'s or the test\'s) are filled in first. A template that uses itself, directly or through others, is refused; a name in it with no value refuses the run as any missing variable does.',
  '`test_card`: `{ "brand": "visa", "outcome": "success" }`: the card numbers payment providers publish for tests only (4242 4242 4242 4242 …); `declined` is published for Visa only.',
  '`iban`: `{ "country": "DE" }`, one of `DE`, `GB`, `FR`, `NL`, `ES`, `IT`: a correctly formed IBAN with valid check digits, in groups of four.',
].join(' ');
const PLACEHOLDER_EXAMPLE = { id: '0b6f3c9e-6a55-4c1e-9d0a-2f1a7c3e8b41', name: 'CHECK_IN', kind: 'date', config: { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D', timezone: null, language: 'en', then: null }, description: 'The first night of a stay', example: 'Mon, Dec 7', createdAt: '2026-12-07T09:12:30.114Z', updatedAt: '2026-12-07T09:12:30.114Z' };
function dynamicPlaceholderOperations() {
  return [
    {
      id: 'listDynamicPlaceholders', tool: null, method: 'GET', path: '/dynamic-placeholders', keys: ['org', 'ci'],
      summary: 'List dynamic placeholders',
      description: 'The values this workspace defines once and any of its tests uses as `{{NAME}}` in a typed value or a check, such as `CHECK_IN`: tomorrow, written like Mon, Dec 7. A run makes each one once, so every step of the run gets the same value, and the run page shows what it was. A variable of the same name on the environment, the dataset row or the test wins. The answer also lists the values every run can make already (`builtIn`), the date formats to start from (`datePresets`), every kind with its group and name (`kinds`), and the choices of the settings: `languages`, `amountLanguages`, `countries`, `ibanCountries` and `currencies`. Each `example` is made now, in the time zone of New York; a counter\'s is the number the next run takes.',
      params: [],
      example: { ok: true, placeholders: [PLACEHOLDER_EXAMPLE], builtIn: [{ name: 'TODAY', label: 'Today', example: '2026-12-07', hint: 'The day of the run, in the time zone of the browser that runs it.' }, { name: 'RANDOM_NUMBER_a_TO_b', label: 'A random number between two', example: '17', hint: 'Both numbers included, such as RANDOM_NUMBER_1_TO_28.' }], datePresets: [{ format: 'ddd, MMM D', label: 'Short weekday, month and day', example: 'Mon, Dec 7' }], kinds: [{ kind: 'date', group: 'dates', label: 'A date or time' }, { kind: 'full_name', group: 'people', label: 'Full name' }], languages: [{ code: 'en', label: 'English' }, { code: 'de', label: 'German' }], amountLanguages: [{ code: 'en-IN', label: 'English (India)' }], countries: [{ code: 'US', label: 'United States' }, { code: 'IN', label: 'India' }], ibanCountries: [{ code: 'DE', label: 'Germany' }], currencies: [{ code: 'USD', label: 'US dollar' }, { code: 'INR', label: 'Indian rupee' }] },
    },
    {
      id: 'createDynamicPlaceholder', tool: null, method: 'POST', path: '/dynamic-placeholders', keys: ['org'],
      summary: 'Create a dynamic placeholder',
      description: 'Defines a value for the whole workspace. The name is 2 to 64 capital letters, digits and underscores and starts with a letter; a name Replayable makes already (`TODAY`, `UNIQUE_EMAIL`, `RANDOM_NUMBER_1_TO_28`, …) is refused. A name the workspace has is 409 `NAME_TAKEN`; settings that cannot be used are 400 `INVALID` with what is wrong in `error`.',
      successStatus: 201,
      params: [
        { name: 'name', in: 'body', required: true, schema: { type: 'string' }, description: 'How tests write it, without the braces: `CHECK_IN` for `{{CHECK_IN}}`.' },
        { name: 'kind', in: 'body', required: true, schema: { type: 'string', enum: PLACEHOLDER_KINDS }, description: 'What it makes.' },
        { name: 'config', in: 'body', required: true, schema: { type: 'object' }, description: PLACEHOLDER_CONFIG },
        { name: 'description', in: 'body', schema: { type: 'string' }, description: 'What it is for, up to 500 characters.' },
      ],
      exampleBody: { name: 'CHECK_IN', kind: 'date', config: { offset: { amount: 0, unit: 'day' }, format: 'ddd, MMM D' } },
      example: { ok: true, placeholder: PLACEHOLDER_EXAMPLE },
    },
    {
      id: 'updateDynamicPlaceholder', tool: null, method: 'PUT', path: '/dynamic-placeholders/{placeholderId}', keys: ['org'],
      summary: 'Change a dynamic placeholder',
      description: 'Changes what is given and keeps the rest. A new `kind` needs its `config` too. Runs that have started keep the value they made. A counter whose `start` changes starts again from it.',
      params: [
        PLACEHOLDER_ID,
        { name: 'name', in: 'body', schema: { type: 'string' }, description: 'A new name. Tests that write the old one are not changed.' },
        { name: 'kind', in: 'body', schema: { type: 'string', enum: PLACEHOLDER_KINDS }, description: 'What it makes.' },
        { name: 'config', in: 'body', schema: { type: 'object' }, description: 'Its settings, as when it is created.' },
        { name: 'description', in: 'body', schema: { type: ['string', 'null'] }, description: 'What it is for; `null` for nothing.' },
      ],
      exampleBody: { config: { offset: { amount: 1, unit: 'day' }, format: 'ddd, MMM D' } },
      example: { ok: true, placeholder: { ...PLACEHOLDER_EXAMPLE, config: { offset: { amount: 1, unit: 'day' }, format: 'ddd, MMM D', timezone: null, language: 'en', then: null }, example: 'Tue, Dec 8' } },
    },
    {
      id: 'deleteDynamicPlaceholder', tool: null, method: 'DELETE', path: '/dynamic-placeholders/{placeholderId}', keys: ['org'],
      summary: 'Delete a dynamic placeholder',
      description: 'Deletes it. `usedBy` counts the tests that still write it: a run of one of them is refused before it starts, as for any name that has no value, until the name has a value again.',
      params: [PLACEHOLDER_ID],
      example: { ok: true, usedBy: 2 },
    },
    {
      id: 'previewDynamicPlaceholder', tool: null, method: 'POST', path: '/dynamic-placeholders/preview', keys: ['org'],
      summary: 'Try the settings of a dynamic placeholder',
      description: 'The value these settings would make now, in the time zone of New York unless they name one. A counter shows its start and takes nothing; a template is filled with the examples of the workspace\'s other placeholders and the built-in values. Nothing is kept.',
      params: [
        { name: 'kind', in: 'body', required: true, schema: { type: 'string', enum: PLACEHOLDER_KINDS }, description: 'What it makes.' },
        { name: 'config', in: 'body', required: true, schema: { type: 'object' }, description: 'Its settings, as when it is created.' },
      ],
      exampleBody: { kind: 'date', config: { offset: { amount: 1, unit: 'day' }, format: 'ddd, MMM D' } },
      example: { ok: true, example: 'Tue, Dec 8' },
    },
  ];
}

export const OPERATIONS = [
  {
    id: 'whoami', tool: 'whoami', method: 'GET', path: '/auth/me', keys: ['org', 'ci', 'worker'],
    summary: 'Who you are connected as',
    description: 'The workspace the key belongs to and what kind of credential is in use. Call it first to check that the key works.',
    params: [],
    example: { ok: true, type: 'apikey', org: { id: '4a788ccd-9b2e-42d7-837b-95a0784f3f0b', name: 'Northwind Store' }, role: 'member' },
    compact: (d) => ({ credential: d.type, role: d.role, organization: d.org && { id: d.org.id, name: d.org.name }, user: d.user && { email: d.user.email, name: d.user.name } }),
  },
  {
    id: 'listProjects', tool: 'list_projects', method: 'GET', path: '/projects', keys: ['org', 'ci'],
    summary: 'List projects',
    description: 'Every project of the workspace. A project groups the recorded tests of one application.',
    params: [],
    example: { ok: true, projects: [{ id: 'c90e5906-4a97-429a-a47b-f240aa8da758', name: 'Shop', description: null, created_at: '2026-11-13T03:20:33.215Z', updated_at: '2026-11-13T03:20:33.215Z' }] },
    compact: (d, ctx) => ({ projects: (d.projects || []).map((p) => ({ id: p.id, name: p.name, description: p.description ?? undefined, url: link(ctx, `/projects/${p.id}/sessions`) })) }),
  },
  {
    id: 'listTests', tool: 'list_tests', method: 'GET', path: '/sessions', keys: ['org', 'ci'],
    summary: 'List the recorded tests of a project',
    description: 'A recorded test is called a session in the API. `status` is `recording` while it is being recorded and `completed` once it can be run.',
    params: [{ name: 'projectId', in: 'query', required: true, schema: ID, description: 'The project, from the list of projects.' }],
    example: { ok: true, sessions: [{ id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', project_id: 'c90e5906-4a97-429a-a47b-f240aa8da758', title: 'Checkout', status: 'completed', created_at: '2026-11-13T03:20:33.271Z', completed_at: '2026-11-13T03:20:33.350Z', action_count: 2, default_environment_id: null, default_environment_name: null }] },
    compact: (d, ctx) => ({ tests: (d.sessions || []).map((s) => ({ id: s.id, title: s.title, status: s.status, tags: Array.isArray(s.tags) && s.tags.length ? s.tags : undefined, steps: s.action_count, defaultEnvironment: s.default_environment_name ?? undefined, testCase: s.test_case_key ?? undefined, stories: s.stories?.length ? s.stories : undefined, openBugs: s.open_bugs?.length ? s.open_bugs : undefined, createdAt: s.created_at, url: link(ctx, `/sessions/${s.id}`) })) }),
  },
  {
    id: 'getTest', tool: 'get_test', method: 'GET', path: '/sessions/{sessionId}', keys: ['org', 'ci'],
    summary: 'One recorded test with its steps',
    description: 'The test and its steps in order. `action_type` says what a step does (`navigate`, `click`, `fill`, `assert-text-visible`, `assert-network-request`, …). Secret values are never returned: a step holds a `{{NAME}}` placeholder and `secret_names` lists the names.',
    params: [{ name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test, from the list of tests.' }],
    example: { ok: true, session: { id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', project_id: 'c90e5906-4a97-429a-a47b-f240aa8da758', title: 'Checkout', status: 'completed', tags: ['smoke'], default_environment_id: null, action_count: 2, secret_names: [] }, actions: [{ id: 'fa84b128-ebd8-45ea-ae44-6fa24d31d9ae', sequence: 1, action_type: 'navigate', url: 'https://example.com', value: null, locator_value_1: null, warn_only: false }] },
    compact: (d, ctx) => ({
      test: d.session && { id: d.session.id, projectId: d.session.project_id, title: d.session.title, status: d.session.status, tags: d.session.tags, testCase: d.session.test_case_key ?? undefined, stories: d.session.stories?.length ? d.session.stories : undefined, openBugs: d.session.open_bugs?.length ? d.session.open_bugs : undefined, secretNames: d.session.secret_names, url: link(ctx, `/sessions/${d.session.id}`) },
      steps: (d.actions || []).map((a) => ({ step: a.sequence, type: a.action_type, url: a.url ?? undefined, value: typeof a.value === 'string' && a.value.length > 300 ? `${a.value.slice(0, 300)}…` : a.value ?? undefined, target: target(a), warnOnly: a.warn_only || undefined, onlyIfShown: a.only_if_shown || undefined })),
    }),
  },
  {
    id: 'runTest', tool: 'run_test', method: 'POST', path: '/sessions/{sessionId}/run', keys: ['org', 'ci', 'worker'],
    summary: 'Run a test',
    description: 'Starts a run and answers at once with the run in status `queued`; read the run until its status is `completed` (passed) or `failed`. With `auto` (the default) Replayable picks the place: a computer of the workspace that is online and free first (the caller\'s own before a teammate\'s), otherwise the server\'s own runners; a run waits no longer than a few seconds for a busy computer before the server\'s runners take it. Refusals: 409 `NO_WORKER` (nothing connected to run on), 422 `VARIABLES_UNRESOLVED` (a variable of the test has no value).',
    params: [
      { name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test to run.' },
      { name: 'execution', in: 'body', schema: { type: 'string', enum: EXECUTIONS, default: 'auto' }, description: 'Where to run. `auto` lets Replayable pick: a computer of the workspace that is online and free first, Replayable\'s browsers when none is. `local` keeps it on the workspace\'s computers and `hosted` on Replayable\'s browsers.' },
      { name: 'environmentId', in: 'body', schema: ID, description: 'The environment whose variables the run uses. Default: the test\'s own default environment.' },
      { name: 'device', in: 'body', schema: { type: 'string', default: 'desktop' }, description: 'A device profile id from the list of devices, for phone and tablet sizes. Left out, the run takes the screen size the test was recorded at when it has one, else `desktop`.' },
      { name: 'datasets', in: 'body', schema: { type: 'array', items: ID }, description: 'A test with a data list runs once for each row of the datasets of its list that are for the run\'s environment (the answer then has `runs`, one per row, and `matrixId`). This narrows it to these datasets of the list; `[]` runs it once, as written.' },
      { name: 'rows', in: 'body', schema: { type: 'array', items: ID }, description: 'Only these rows, for this run only: one run for each. They may also be rows of a dataset that is not in the test\'s list, such as the one a helper inside the test needs. A row that was deleted, or that the list does not give the run\'s environment, refuses the run (400 `ROW_NOT_IN_LIST`).' },
    ],
    successStatus: 201,
    example: { ok: true, run: { id: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', session_id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', status: 'queued', triggered_by: 'dashboard', environment_id: null, device_profile: 'desktop', expected_steps: 2, started_at: null, completed_at: null } },
    compact: (d, ctx) => ({ run: runSummary(d.run, ctx), next: 'Call get_run with this id until status is completed, failed or skipped, then get_run_results.' }),
  },
  {
    id: 'listRuns', tool: 'list_runs', method: 'GET', path: '/runs', keys: ['org', 'ci'],
    summary: 'List runs of a test or a project',
    description: 'Newest first, with the number of passed, failed and warned steps. For one test (`sessionId`) or for every test of a project (`projectId`).',
    params: [
      { name: 'sessionId', in: 'query', schema: ID, description: 'Runs of this test.' },
      { name: 'projectId', in: 'query', schema: ID, description: 'Runs of every test of this project.' },
    ],
    oneOf: ['sessionId', 'projectId'],
    example: { ok: true, runs: [{ id: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', session_id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', status: 'completed', device_profile: 'desktop', expected_steps: 2, failure_reason: null, result_count: 2, passed_count: 2, failed_count: 0, warned_count: 0, started_at: '2026-11-13T03:21:02.000Z', completed_at: '2026-11-13T03:21:09.000Z' }] },
    compact: (d, ctx) => ({ runs: (d.runs || []).slice(0, 50).map((r) => runSummary(r, ctx)), truncated: (d.runs || []).length > 50 ? `${d.runs.length} runs in total; the 50 newest are listed` : undefined }),
  },
  {
    id: 'getRun', tool: 'get_run', method: 'GET', path: '/runs/{runId}', keys: ['org', 'ci', 'worker'],
    summary: 'The status of a run',
    description: `\`status\` is one of ${RUN_STATUSES.map((s) => `\`${s}\``).join(', ')}. \`completed\` means every step reported and none failed: the test passed. \`failed\` means a step failed, or the run itself broke, in which case \`failure_reason\` says why. \`skipped\` means it was not judged: a person stopped it (\`stopped_at\` and \`stopped_by_name\` are set, and the steps it had done stay), or the test it starts from did not pass; \`failure_reason\` says which. A step can carry a known issue (a bug the team knows of and has not fixed): a run whose only failed steps carry one is \`completed\`, with \`known_fault\` set (\`at\`: those step numbers, \`why\`: the issue in the words of whoever marked them); otherwise \`known_fault\` is absent. A run whose steps with a known issue all passed is \`failed\`, and \`failure_reason\` says so. The results say which step and why. \`execution\` is where the run went once something has taken it: \`desktop\`, \`local\` or \`ci\` for a computer of the workspace (named in \`worker_name\`), \`hosted\` for the server's own runners, \`browser\` for the person's own Chrome. \`rerouted\` is set when a site's bot protection refused the run on a computer and Replayable ran it once more in the cloud (\`from\` names the computer, \`vendor\` the protection); otherwise it is null. \`retried\` lists the tries that failed before the current one, when the test asks for a failed run to be tried again (each with \`try\`, \`of\`, the failing step's \`sequence\` and \`error\`, and \`on\`: \`cloud\` or the computer's name); a run that is being tried again is \`queued\` or \`running\`, never \`failed\`. Otherwise it is null. \`made\` holds the values the run made up for itself (\`{{UNIQUE_EMAIL}}\`, \`{{RANDOM_NUMBER_1_TO_28}}\`, \`{{TODAY_MINUS_18_YEARS}}\`, …), so a failure can be repeated with the same data: \`shown\` gives each value by its name; \`hidden\` names the ones whose value is not kept because the run used it as something private, each with why (\`password\` a password field, \`maybePassword\` a field that may be one: it confirms or repeats something and its kind is not known, \`browser\` a cookie or stored value, \`browserCheck\` compared with one, \`sent\` sent as a password or sign-in, \`base\` made from a secret \`UNIQUE_EMAIL_BASE\`, \`same\` the same letters as a hidden \`UNIQUE_TEXT\` or \`UNIQUE_EMAIL\`). It is null when the run made none up, and on older runs.`,
    params: [{ name: 'runId', in: 'path', required: true, schema: ID, description: 'The run.' }],
    example: { ok: true, run: { id: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', session_id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', status: 'queued', device_profile: 'desktop', execution: null, worker_name: null, expected_steps: 2, failure_reason: null, result_count: 0, session_title: 'Sign in and open the dashboard', passed_count: 0, failed_count: 0, warned_count: 0, started_at: null, completed_at: null, rerouted: null, retried: null, made: { shown: { UNIQUE_EMAIL: 'test.k3x9p2ab@example.com', RANDOM_NUMBER_1_TO_28: '17' }, hidden: { RANDOM_LETTERS_12: 'password' } } } },
    compact: (d, ctx) => { const finished = ['completed', 'failed', 'skipped'].includes(d.run?.status); return { run: runSummary(d.run, ctx), finished, testPassed: finished ? d.run.status === 'completed' : undefined, ...(d.run?.no_checks ? { checksNothing: 'This test holds no check: a finished run says that its steps could be done, not that anything was verified.' } : {}) }; },
  },
  {
    id: 'getRunResults', tool: 'get_run_results', method: 'GET', path: '/runs/{runId}/results', keys: ['org', 'ci', 'worker'],
    summary: 'The step results of a run',
    description: `One result per step, in order. \`status\` is one of ${STEP_STATUSES.map((s) => `\`${s}\``).join(', ')}; \`error_message\` says why a step failed. A site that refused the automated browser is reported as a failed step that names the protection, never as a pass. \`screenshot_link\` is there when Replayable keeps the step's screenshot: a path on this server that opens the picture without a key and stops working after some hours; reading the results again gives a new one.`,
    params: [{ name: 'runId', in: 'path', required: true, schema: ID, description: 'The run.' }],
    example: { ok: true, results: [{ id: '0b8c1c44-1c7e-4e0f-9b1e-2f5d6a7c8e90', run_id: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', sequence: 1, status: 'passed', action_type: 'navigate', url: 'https://example.com', error_message: null, selector_used: null, execution_time_ms: 812, screenshot_storage: 'runner', screenshot_url: null, screenshot_link: '/api/screenshots/5473ca7d-ada7-4f2f-a656-751e13c6e31b/step-001.png?until=1794571200&sig=…', created_at: '2026-11-13T03:21:03.000Z' }] },
    compact: (d, ctx, args) => {
      const rows = d.results || [];
      const count = (s) => rows.filter((r) => r.status === s).length;
      return {
        verdict: rows.length === 0 ? 'no results yet' : count('failed') ? 'failed' : count('warned') ? 'passed with warnings' : 'passed',
        steps: { total: rows.length, passed: count('passed'), failed: count('failed'), warned: count('warned'), skipped: count('skipped') },
        results: rows.map((r) => ({ step: r.sequence, type: r.action_type, status: r.status, error: r.error_message ?? undefined, target: r.selector_used ?? undefined, url: r.url ?? undefined, ms: r.execution_time_ms ?? undefined, screenshot: /^https?:/i.test(r.screenshot_url || '') ? r.screenshot_url : undefined })),
        url: link(ctx, `/runs/${args.runId}/results`),
      };
    },
  },
  {
    // Read only. The route is the dashboard's Network tab's; a worker key sends a log and
    // never reads one back (middleware/keyScope.js), so it is not among the keys.
    id: 'getRunNetwork', tool: 'get_run_network', method: 'GET', path: '/runs/{runId}/network-log', keys: ['org', 'ci'],
    summary: 'The network log of a run',
    description: `Every request the run's browser made, in order: the step it happened in, method, address, status, headers and, for the page's own calls (\`xhr\`, \`fetch\`), the bodies. Sign-in headers, cookies, password fields and the run's secret values were removed where the log was captured. \`log\` is \`null\` for a run that saved none (a run in the person's own browser, or an older desktop app). The log can be several megabytes. The MCP tool answers with the problems only: calls that failed or were answered 4xx or 5xx, at most ${NETWORK_PROBLEM_LIMIT}.`,
    params: [{ name: 'runId', in: 'path', required: true, schema: ID, description: 'The run.' }],
    example: { ok: true, log: { version: 1, startedAt: 1763090463000, dropped: 0, bodiesOmitted: 0, savedAt: '2026-11-14T03:21:09.000Z', entries: [{ ts: 1763090463211, step: 1, type: 'document', method: 'GET', url: 'https://example.com/', status: 200, duration: 181, requestHeaders: { accept: 'text/html' }, responseHeaders: { 'content-type': 'text/html', server: 'nginx' } }, { ts: 1763090464020, step: 3, type: 'fetch', method: 'POST', url: 'https://example.com/api/login', status: 401, duration: 96, requestHeaders: { 'content-type': 'application/json' }, responseHeaders: { 'content-type': 'application/json', server: 'nginx' }, requestBody: '{"email":"a@example.com","password":"[REDACTED]"}', responseBody: '{"error":"invalid_credentials"}' }] } },
    compact: (d, ctx, args) => {
      if (!d.log) return { saved: false, note: 'No network log was saved for this run: it ran in the person\'s own browser, in an older desktop app, or before network logs existed.', url: link(ctx, `/runs/${args.runId}/results`) };
      const out = networkProblems(d.log);
      return {
        saved: true, requests: out.requests, problemCount: out.problemCount, siteProblemCount: out.siteProblemCount, problems: out.problems,
        note: out.problemCount === 0 ? 'No request of this run failed or was answered with an error.'
          : `${out.problemCount > out.problems.length ? `${out.problemCount} requests failed or were answered with an error; the ${out.problems.length} most relevant are listed` : 'Every request that failed or was answered with an error is listed'}, the tested site's own first. ${TO_NOTE}${out.siteProblemCount === 0 ? ' None of them went to the tested site itself.' : ''} \`answeredBy\` is the server header of the answer; \`blockPage\` marks an answer that is a bot-protection block page.${out.problemCount > out.problems.length ? " The whole log is on the run page's Network tab." : ''}`,
        url: link(ctx, `/runs/${args.runId}/results`),
      };
    },
  },
  {
    id: 'runBatch', tool: 'run_batch', method: 'POST', path: '/runs/batch', keys: ['org', 'ci'],
    summary: 'Run every test with a tag',
    description: 'Starts one run for each completed test that carries the tag (or the story), or for every completed test when `all` is `true`, all against the named environment, and answers with the batch id. With `asRecorded` the batch has no environment of its own: each test runs on its own default environment, or as it was recorded. Tests are tagged in the dashboard. Read the batch until its status is no longer `running`.',
    params: [
      // Batch plans (2026-12-14): a tag, a story, or "all" of the same projects with a batch plan runs by it.
      { name: 'tag', in: 'body', schema: { type: 'string' }, description: 'Run the tests with this tag. Give one of `tag`, `story` and `all`, never two. When the tag has a batch plan (made on the Batches page; a tag may have one for every project and one for a set of projects, and the plan for exactly the `projectIds` given here comes first), the batch runs by it: its groups in their order, its other tests side by side, and the steps it leaves out left out, in the environment given here, on the device and in the browsers the plan names unless `device` is given here. The same holds for a `story` and for `all`: when a batch plan exists for that story, or for all tests of the same `projectIds`, the batch runs by it.' },
      { name: 'story', in: 'body', schema: { type: 'string' }, description: 'Run the tests linked to this story id.' },
      // `all` and `asRecorded` were added on 2026-12-06 (the dashboard\'s "All tests of a project" and "As recorded").
      { name: 'all', in: 'body', schema: { type: 'boolean', default: false }, description: '`true` runs every completed test of `projectIds`, or of every project without them, instead of the tests with a tag or a story.' },
      // `savedBatch` was added on 2026-12-12 (saved batches: tests in an order of their own).
      { name: 'savedBatch', in: 'body', schema: { type: 'string' }, description: 'The name (or id) of a batch plan (formerly a saved batch), made on the Batches page. It runs its own tests in its own order: a group runs on one computer, in one browser, each test going on where the one before it ended, also after a failure; groups run side by side. It runs on its own environment, or on `environmentName` (or `environmentId`) when one is given (by the plan\'s tab for that environment, when it has one); on its own device or screen size unless `device` is given; in its own browsers (a plan in several browsers runs every test and every group once in each); and with an AI summary when the plan asks for one. Given without `tag`, `story` or `all`.' },
      { name: 'environmentName', in: 'body', schema: { type: 'string' }, description: 'The name of the environment to run against, from the list of environments. Required unless `asRecorded` is `true` or a `savedBatch` is named (then it is used instead of the plan\'s own).' },
      { name: 'asRecorded', in: 'body', schema: { type: 'boolean', default: false }, description: '`true`, sent without `environmentName`, gives the batch no environment of its own: each test runs on its own default environment, or as it was recorded when it has none. The batch then answers `As recorded` as its `environment_name`.' },
      { name: 'projectIds', in: 'body', schema: { type: 'array', items: ID }, description: 'Only tests of these projects. Default: every project.' },
      { name: 'device', in: 'body', schema: { type: 'string', default: 'desktop' }, description: 'A device profile id: every test of the batch runs as that device. Left out, each test runs at the screen size it was recorded at ("as recorded"), and a test that has no recorded size runs as `desktop`. Each run of the batch says the screen it had in `screen` (`{ width, height }`).' },
      { name: 'aiAnalysis', in: 'body', schema: { type: 'boolean', default: false }, description: '`true` has an AI summary written for every run of the batch once it finishes, on plans with automatic AI summaries and with the workspace\'s own Claude, OpenAI or Gemini key saved. A test whose own setting is "off" gets none.' },
    ],
    oneOf: ['tag', 'story', 'all', 'savedBatch'],
    // The call the docs page shows (no single field is required by itself).
    exampleBody: { tag: 'smoke', environmentName: 'staging' },
    successStatus: 201,
    example: { ok: true, batchId: 'bfdd1d7a-1176-4f5e-a2b2-c971207bf8e5', queued: ['a07f0795-8535-4c72-a6b6-17dd2bac4474'], skipped: [], dashboardUrl: 'http://localhost:3000' },
    compact: (d, ctx) => ({ batchId: d.batchId, queuedTests: d.queued, skipped: d.skipped, url: link(ctx, `/batches/${d.batchId}`), next: 'Call get_batch with this id until status is no longer running.' }),
  },
  {
    id: 'listBatches', tool: 'list_batches', method: 'GET', path: '/runs/batch', keys: ['org', 'ci'],
    summary: 'List batches',
    description: 'The batches of the workspace, newest first, a page at a time. `next` is the value to send as `before` for the page of older batches, and `null` when there are none. `took_ms` is how long a finished batch took, in milliseconds, from the first run that started to the last that ended.',
    params: [
      { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100, default: 50 }, description: 'How many batches to return.' },
      { name: 'before', in: 'query', schema: { type: 'string' }, description: 'The `next` of an earlier answer: the list continues with the batches older than that page.' },
    ],
    example: { ok: true, batches: [{ id: 'bfdd1d7a-1176-4f5e-a2b2-c971207bf8e5', tag: 'smoke', story: null, environment_name: 'staging', status: 'running', triggered_by: 'cli', created_at: '2026-11-13T03:24:43.767Z', completed_at: null, took_ms: null }], next: null },
    compact: (d, ctx) => ({ batches: (d.batches || []).map((b) => ({ id: b.id, plan: b.saved_batch_name ?? undefined, tag: b.tag ?? undefined, story: b.story ?? undefined, environment: b.environment_name, status: b.status, createdAt: b.created_at, completedAt: b.completed_at, tookMs: b.took_ms ?? undefined, url: link(ctx, `/batches/${b.id}`) })), older: d.next ? { before: d.next, note: 'There are older batches: list_batches with this value as `before` lists them.' } : undefined }),
  },
  // Added 2026-12-16: an assistant could run a batch plan only by a name it had no way to find.
  {
    id: 'listBatchPlans', tool: 'list_batch_plans', method: 'GET', path: '/saved-batches', keys: ['org', 'ci'],
    summary: 'List batch plans',
    description: 'The batch plans of the workspace, made on the Batches page. A batch plan holds which tests run (a tag, a story, a Jira sprint, all tests of projects, or tests picked by hand), their order in groups, their data and the environment. `environments` are the environments the plan has a tab of its own for; any other environment runs the first tab on its own address. A plan runs with `savedBatch` set to its name on the batch call.',
    params: [],
    example: { ok: true, savedBatches: [{ id: 'b5ccd1c0-63d3-44fc-a5d7-51e428e939d6', name: 'Smoke', selection: { kind: 'tag', tag: 'smoke' }, environment_name: 'staging', tabs: [{ id: 'b5ccd1c0-63d3-44fc-a5d7-51e428e939d6', main: true, environment_name: 'staging' }], project_names: ['Shop'], tests: [[{ id: '0b9a', title: 'Sign in' }]], loose: [], last_status: 'completed', last_batch_id: null }] },
    compact: (d, ctx) => ({ plans: (d.savedBatches || []).map((b) => {
      const sel = b.selection || {};
      const tests = [...(b.tests || []).flat(), ...(b.loose || [])].filter((t) => !t.helper);
      return {
        id: b.id, name: b.name,
        runs: sel.kind === 'tag' ? `tests tagged "${sel.tag}"` : sel.kind === 'story' ? `tests of story ${sel.story}` : sel.kind === 'jira' ? `stories of a Jira ${sel.of}` : sel.kind === 'all' ? 'all tests of its projects' : 'tests picked by hand',
        projects: b.project_names?.length ? b.project_names : undefined,
        environment: b.environment_name || 'as recorded',
        environments: (b.tabs || []).map((t) => t.environment_name).filter(Boolean),
        groups: (b.tests || []).length, tests: tests.length,
        lastStatus: b.last_status ?? undefined, lastBatchId: b.last_batch_id ?? undefined,
        url: link(ctx, `/batches/plans/${b.id}`),
      };
    }) }),
  },
  {
    id: 'getBatch', tool: 'get_batch', method: 'GET', path: '/runs/batch/{batchId}', keys: ['org', 'ci'],
    summary: 'A batch and its runs',
    description: 'The batch with one entry per run. The batch status is `running` until every run finished. A batch a person stopped is `failed` with `stopped_at` and `stopped_by_name` set, and its runs that had not finished are `skipped`. `took_ms` is how long a finished batch took, in milliseconds, from the first run that started to the last that ended. A run whose AI summary has been written carries `ai_status` `ready`, `ai_headline` (the summary in one sentence) and `ai_category` (why it failed).',
    params: [{ name: 'batchId', in: 'path', required: true, schema: ID, description: 'The batch.' }],
    example: { ok: true, batch: { id: 'bfdd1d7a-1176-4f5e-a2b2-c971207bf8e5', tag: 'smoke', environment_name: 'staging', status: 'running', created_at: '2026-11-13T03:24:43.767Z', completed_at: null, took_ms: null, device_profile: 'desktop' }, runs: [{ id: '448a3aeb-8629-4dc7-bace-55c9be827851', session_id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', status: 'queued', expected_steps: 2, failure_reason: null, session_title: 'Checkout', project_name: 'Shop' }], skipped: [] },
    compact: (d, ctx) => ({
      batch: d.batch && { id: d.batch.id, plan: d.batch.saved_batch_name ?? undefined, tag: d.batch.tag ?? undefined, story: d.batch.story ?? undefined, environment: d.batch.environment_name, status: d.batch.status, stoppedAt: d.batch.stopped_at ?? undefined, stoppedBy: d.batch.stopped_by_name ?? undefined, createdAt: d.batch.created_at, completedAt: d.batch.completed_at, tookMs: d.batch.took_ms ?? undefined, url: link(ctx, `/batches/${d.batch.id}`) },
      finished: d.batch ? d.batch.status !== 'running' : undefined,
      runs: (d.runs || []).map((r) => runSummary(r, ctx)), skipped: d.skipped,
    }),
  },
  {
    id: 'getTraceability', tool: 'get_traceability', method: 'GET', path: '/traceability', keys: ['org', 'ci'],
    summary: 'Stories with their test cases, results and bugs',
    description: 'Each story with its test cases, the tests behind them, what they came to in the last 30 days, and the open bugs. A test\'s `outcome` is the worst of the newest results of each environment, browser, device and data row (`results`, those that did not pass first): one that passed in Chrome and failed in Firefox is `failed`, whichever ran last. A result of other steps than the test has now does not count, and neither does one of an environment or a data row that was deleted. A story is judged by all its tests, also with `projectId`; a test that is still being recorded is `notRun`. `outcome` is one of `passed`, `failed`, `blocked` (the run could not be judged: the site refused the visit, no computer took it, a variable was missing), `notChecked` (it ran and no check was made), `knownFault` (it passed because the only steps that failed carry a known issue), `notRun`, `running`; of several it is the worst. A story is `ready` when every test case passed, whatever its bugs. `openBugs` names the bugs that are not done: for a Jira issue as Jira says (when Jira is connected), for another tool as noted on the test. Every test is in `tests` once; test cases and `noStory` (the tests no story is linked to) name them by id.',
    params: [
      { name: 'projectId', in: 'query', schema: ID, description: 'Only tests of this project. Default: every project.' },
      { name: 'environmentId', in: 'query', schema: ID, description: 'Only results against this environment. Default: every environment, each with its newest result.' },
      { name: 'story', in: 'query', schema: { type: 'string' }, description: 'Only this story, by its key.' },
    ],
    example: { ok: true, stories: [{ key: 'WEB-12', outcome: 'failed', passed: 1, total: 2, openBugs: ['WEB-40'], ready: false, testCases: [{ key: 'WEB-T3', outcome: 'failed', testIds: ['a07f0795-8535-4c72-a6b6-17dd2bac4474'] }] }], tests: [{ id: 'a07f0795-8535-4c72-a6b6-17dd2bac4474', title: 'Checkout', project: 'Shop', testCase: 'WEB-T3', stories: ['WEB-12'], bugs: [{ key: 'WEB-40', status: 'open', runId: '5473ca7d-ada7-4f2f-a656-751e13c6e31b' }], outcome: 'failed', run: { id: '448a3aeb-8629-4dc7-bace-55c9be827851', at: '2026-12-01T10:04:00.000Z' }, results: [{ outcome: 'failed', runId: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', at: '2026-12-01T10:00:00.000Z', environment: 'Staging', browser: 'Firefox', device: null, row: null }, { outcome: 'passed', runId: '448a3aeb-8629-4dc7-bace-55c9be827851', at: '2026-12-01T10:04:00.000Z', environment: 'Staging', browser: 'Chromium', device: null, row: null }], moreResults: 0 }], days: 30, noStory: [], summary: { stories: 1, ready: 0, tests: 2, withoutStory: 0, withoutTestCase: 0, openBugs: 1 } },
    compact: (d, ctx, args) => {
      const all = d.stories || [], most = 100, test = (t) => ({ id: t.id, title: t.title, outcome: t.outcome, openBugs: (t.bugs || []).filter((b) => b.status === 'open').map((b) => b.key), notPassed: (t.results || []).filter((r) => r.outcome !== 'passed').slice(0, 5).map((r) => ({ outcome: r.outcome, environment: r.environment ?? undefined, browser: r.browser, device: r.device ?? undefined, row: r.row ?? undefined, run: link(ctx, `/runs/${r.runId}/results`) })), lastRunAt: t.run?.at ?? undefined });
      const full = args?.story || all.length <= 20, by = new Map((d.tests || []).map((t) => [t.id, t])), of = (ids, n) => ids.slice(0, n).map((id) => by.get(id)).filter(Boolean).map(test);
      return {
        summary: d.summary,
        stories: all.slice(0, most).map((s) => ({ key: s.key, outcome: s.outcome, passed: s.passed, total: s.total, openBugs: s.openBugs, ready: s.ready, ...(full ? { testCases: s.testCases.slice(0, 50).map((c) => ({ key: c.key ?? undefined, outcome: c.outcome, tests: of(c.testIds, 20) })) } : {}) })),
        ...(d.truncated ? { incomplete: `Only the first ${d.truncated} tests were looked at, so no story is called ready.` } : {}),
        ...(all.length > most ? { note: `The first ${most} of ${all.length} stories.` } : full ? {} : { note: 'The test cases of a story are in the answer when one story is asked for.' }),
        testsWithoutStory: of(d.noStory || [], 50), url: link(ctx, '/traceability'),
      };
    },
  },
  {
    id: 'getTestData', tool: null, method: 'GET', path: '/sessions/{sessionId}/data', keys: ['org', 'ci'],
    summary: 'Read a test\'s data list',
    description: 'The datasets a test runs with: each for the environments named (`environmentIds` null = every environment), with every row (`rowIds` null) or the rows chosen. A run in an environment runs once for each row of the datasets for it; with none, once as written. `names` are the variables its steps use, with the helper each is in; `offered` are datasets that have them and are not in the list: they are used only when a run names their `rows`. `unused` lists, for each of these datasets, the columns no step names: their values change nothing.',
    params: [{ name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test.' }],
    example: { ok: true, entries: [{ datasetId: 'b1c3e1de-63c4-4b7e-9d3e-2f7f8f0a1c11', datasetName: 'Shop users', rowCount: 3, rowIds: null, environmentIds: ['0e5a3a4b-1d0f-4a8e-9f3e-6c1a2b3c4d5e'] }] },
  },
  {
    id: 'setTestData', tool: null, method: 'PUT', path: '/sessions/{sessionId}/data', keys: ['org'],
    summary: 'Set a test\'s data list',
    description: 'Replaces the list (up to 20 datasets). An empty list makes the test run once, as written. Refusals: 404 `DATASET_NOT_FOUND`, 404 `ENVIRONMENT_NOT_FOUND`, 400 `ROW_NOT_IN_DATASET`.',
    params: [
      { name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test.' },
      { name: 'entries', in: 'body', required: true, schema: { type: 'array', items: { type: 'object' } }, description: 'Each `{ datasetId, rowIds: null | [rowId], environmentIds: null | [environmentId] }`, in the order they run.' },
    ],
    example: { ok: true, entries: [{ datasetId: 'b1c3e1de-63c4-4b7e-9d3e-2f7f8f0a1c11', datasetName: 'Shop users', rowCount: 3, rowIds: null, environmentIds: null }] },
  },
  {
    id: 'setTestLinks', tool: null, method: 'PUT', path: '/sessions/{sessionId}/links', keys: ['org'],
    summary: 'Link a test to its test case and stories',
    description: 'Sets the test case and the stories of a test, by their keys in your own tool (Jira, Zephyr, TestRail, …). What is left out stays as it is. Several tests may name the same test case: it passes when all of them do. The answer also suggests keys that stand in the test\'s title.',
    params: [
      { name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test, from the list of tests.' },
      { name: 'testCase', in: 'body', schema: { type: ['string', 'null'] }, description: 'The key of the test case, `null` for none.' },
      { name: 'stories', in: 'body', schema: { type: 'array', items: { type: 'string' } }, description: 'All stories of the test: the list replaces the one before.' },
      { name: 'addStories', in: 'body', schema: { type: 'array', items: { type: 'string' } }, description: 'Stories to add to those there are. Not together with `stories`.' },
      { name: 'removeStories', in: 'body', schema: { type: 'array', items: { type: 'string' } }, description: 'Stories to take off. Not together with `stories`.' },
    ],
    exampleBody: { testCase: 'WEB-T3', stories: ['WEB-12'] },
    example: { ok: true, links: { testCase: 'WEB-T3', stories: ['WEB-12'], bugs: [], suggested: { testCase: null, stories: [] } } },
  },
  {
    id: 'addTestBug', tool: null, method: 'POST', path: '/sessions/{sessionId}/bugs', keys: ['org'],
    summary: 'Note a bug found with a test',
    description: 'Keeps the key of a bug that a run of this test found. The bug itself is made in your own tool. A key that is already there is opened again.',
    params: [
      { name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test, from the list of tests.' },
      { name: 'key', in: 'body', required: true, schema: { type: 'string' }, description: 'The key of the bug, such as WEB-40.' },
      { name: 'runId', in: 'body', schema: ID, description: 'The run that found it: one of this test.' },
    ],
    example: { ok: true, links: { testCase: 'WEB-T3', stories: ['WEB-12'], bugs: [{ key: 'WEB-40', status: 'open', runId: '5473ca7d-ada7-4f2f-a656-751e13c6e31b', foundAt: '2026-12-01T10:00:00.000Z', closedAt: null }], suggested: { testCase: null, stories: [] } } },
  },
  {
    id: 'updateTestBug', tool: null, method: 'PATCH', path: '/sessions/{sessionId}/bugs', keys: ['org'],
    summary: 'Close or reopen a bug of a test',
    description: 'Says whether a bug noted on a test is open, for a bug kept in another tool than a connected Jira (a Jira issue follows Jira). It decides whether the bug is in `openBugs`; it does not change whether a story is ready.',
    params: [
      { name: 'sessionId', in: 'path', required: true, schema: ID, description: 'The test, from the list of tests.' },
      { name: 'key', in: 'body', required: true, schema: { type: 'string' }, description: 'The key of the bug.' },
      { name: 'status', in: 'body', required: true, schema: { type: 'string', enum: ['open', 'closed'] }, description: 'What it is now.' },
    ],
    example: { ok: true, links: { testCase: 'WEB-T3', stories: ['WEB-12'], bugs: [{ key: 'WEB-40', status: 'closed', runId: null, foundAt: '2026-12-01T10:00:00.000Z', closedAt: '2026-12-02T09:00:00.000Z' }], suggested: { testCase: null, stories: [] } } },
  },
  ...[['getRunJunit', 'get_run_junit', '/runs/{runId}/junit', 'runId', 'run', 'A run'], ['getBatchJunit', 'get_batch_junit', '/runs/batch/{batchId}/junit', 'batchId', 'batch', 'A batch']].map(([id, tool, path, name, what, title]) => ({
    id, tool, method: 'GET', path, keys: ['org', 'ci'],
    summary: `${title} as JUnit XML`,
    description: `The results of the ${what} as JUnit XML, which Zephyr, Xray, TestRail and most CI servers read. A test's test case is in its name and in the property \`test_key\`, its stories are in \`requirements\`. Each browser and data row is an entry of its own. Failed is \`failure\`, a run that could not be judged is \`error\`, and one that checked nothing is \`skipped\`. The file is in \`junit\`; with \`?format=xml\` the answer is the file itself, and with \`&strict=true\` it has no properties inside a test, for a server that checks it against the strict schema.`,
    params: [{ name, in: 'path', required: true, schema: ID, description: `The ${what}.` }],
    example: { ok: true, name: `replayable-${what}.xml`, junit: '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="Checkout" tests="1" failures="0" errors="0" skipped="0" time="4.120">…</testsuites>\n' },
    compact: (d) => (String(d.junit || '').length > 60000 ? { name: d.name, tooLarge: true, bytes: d.junit.length, note: 'The file is too large for a tool answer. It can be downloaded in the dashboard or read from the API.' } : { name: d.name, junit: d.junit }),
  })),
  {
    id: 'listEnvironments', tool: 'list_environments', method: 'GET', path: '/environments', keys: ['org', 'ci', 'worker'],
    summary: 'List environments',
    description: 'The environments (for example staging and production) whose variables a run can use. Variable values are not part of this answer.',
    params: [],
    example: { ok: true, environments: [{ id: 'cc08642b-e249-463e-8229-61d8bd482fa3', name: 'staging', created_at: '2026-11-13T03:20:44.534Z' }] },
    compact: (d) => ({ environments: (d.environments || []).map((e) => ({ id: e.id, name: e.name })) }),
  },
  ...dynamicPlaceholderOperations(),
  {
    id: 'listDevices', tool: 'list_devices', method: 'GET', path: '/devices', keys: ['org', 'ci', 'worker'],
    summary: 'List device profiles',
    description: 'The screen sizes a run can use: desktop, and phone and tablet profiles.',
    params: [],
    example: { ok: true, default: 'desktop', devices: [{ id: 'desktop', label: 'Desktop', kind: 'desktop', viewport: { width: 1920, height: 1080 } }, { id: 'iphone-15', label: 'iPhone 15', kind: 'phone', viewport: { width: 393, height: 659 } }] },
    compact: (d) => ({ default: d.default, devices: (d.devices || []).map((x) => ({ id: x.id, label: x.label, kind: x.kind, viewport: x.viewport })) }),
  },
  {
    id: 'getUsage', tool: 'get_usage', method: 'GET', path: '/orgs/current/entitlements', keys: ['org', 'ci'],
    summary: 'This month\'s usage',
    description: 'How much the workspace used this month: cloud minutes, storage kept and AI use, and how long results are kept. Nothing is limited by a plan.',
    params: [],
    example: { ok: true, entitlements: { features: { hostedRuns: true, ci: true, batches: true }, caps: { seats: null, projects: null, retentionDays: null, concurrentHostedRuns: null }, keep: { results: null, networkLogs: 90, screenshots: 365 }, usage: { hostedMinutes: 12.5, storageGb: 0.4, agentRuns: 3 } } },
    compact: (d) => {
      const e = d.entitlements || d || {};
      return { keep: e.keep, cloudRunsAtOnce: e.caps?.concurrentHostedRuns ?? null, usedThisMonth: e.usage && { hostedMinutes: e.usage.hostedMinutes, storageGb: e.usage.storageGb, agentRuns: e.usage.agentRuns, agentTokens: e.usage.agentTokens } };
    },
  },
];

/** Those an assistant gets as tools: it reads and starts runs, and changes nothing. */
export const MCP_OPERATIONS = OPERATIONS.filter((o) => o.tool);
export const operationByTool = (name) => MCP_OPERATIONS.find((o) => o.tool === name) || null;
