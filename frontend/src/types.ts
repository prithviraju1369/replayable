export interface Project {
  id: string;
  name: string;
  description: string | null;
  /** Not used any more: a design check names its own Figma file. */
  figma_file_key?: string | null;
  has_figma_token?: boolean;
  /** The Figma connection as the API describes it: never the token itself. */
  figma?: ProjectFigmaStatus;
  request_header_names?: string[];  // headers sent with every run (values are write-only)
  created_at: string;
  updated_at: string;
}

export interface ProjectFigmaStatus {
  /** True as soon as a token is saved (a project keeps only the token). */
  configured: boolean;
  fileKey?: string | null;
  tokenSaved: boolean;
  tokenLast4: string | null;
  tokenSavedAt: string | null;
}

/** For which environments ("none" = without one) the server would refuse this person a run in their own browser, and why. */
export interface BrowserRunAccess {
  refused: { none: 'secrets' | 'recorded' | null; environments: Record<string, 'secrets' | 'recorded'> };
  messages: { secrets: string; recorded: string };
}

export interface SessionLineageSummary {
  isSplitChild: boolean;
  isMergeChild: boolean;
  hasSplitChildren: boolean;
  hasMergeChildren: boolean;
}

export interface Environment {
  id: string;
  name: string;
  created_at: string;
}

export interface EnvironmentVariable {
  id?: string;
  key: string;
  value: string;
  is_secret: boolean;
  updated_at?: string;
}

export interface Dataset {
  id: string;
  name: string;
  row_count: number;
  created_at: string;
}

export interface DatasetRow {
  id: string;
  identifier: string;
  username: string | null;
  extra_data: Record<string, any> | null;
  has_password: boolean;
  created_at: string;
}

export interface Session {
  id: string;
  project_id: string;
  title: string;
  status: 'recording' | 'paused' | 'completed';
  action_count: number;
  created_at: string;
  completed_at: string | null;
  tags: string[];
  meta: Record<string, any>;
  default_environment_id: string | null;
  default_environment_name: string | null;
  browser_run?: BrowserRunAccess;
  // AI summaries of this test's runs: 'on', 'off', or null to follow the workspace.
  ai_analysis?: 'on' | 'off' | null;
  /** How many more times a failed run of this test is tried (0 to 3). */
  retries?: number;
  /** "Fail a step when the page…" (More settings): only ticked boxes, null when none is (lib/failWhen.ts). */
  fail_when?: { errorPage?: boolean; scriptError?: boolean; question?: boolean } | null;
  /** What every design check of the test compares (ids of lib/designThings.ts); null = the standard set. */
  design_compare?: string[] | null;
  /** The size of the page area the test was recorded at. */
  viewport?: { width: number; height: number } | null;
  dataset_row_identifier: string | null;
  /** The latest run that finished ('completed' = passed), from the tests list only. */
  last_run?: { id: string; status: 'completed' | 'failed'; at: string | null; /** it checked nothing (a test from code) */ no_checks?: boolean; /** an upload has changed the test since */ outdated?: boolean; /** it passed on a known fault */ known_fault?: import('./lib/knownFault').RunKnownFault; /** steps that only warn and did not pass (added 2026-12-07) */ warned_count?: number; /** how many of its steps were checks (added 2026-12-07); 0: it checked nothing */ check_count?: number } | null;
  // Names of secrets typed while recording (values are encrypted and never returned).
  secret_names?: string[];
  lineage?: SessionLineageSummary;
  /** It came from code (backend services/codeImportService.js); `shared_steps`: steps several tests start with. */
  from_code?: boolean;
  shared_steps?: boolean | null;
  /** A helper test: reused at the start of other tests, listed apart (migration 003); `helper_used_by`: how many tests use it. */
  is_helper?: boolean;
  helper_used_by?: number | null;
  /** What it is linked to in the team's own tools (backend services/traceabilityService.js). */
  test_case_key?: string | null;
  stories?: string[];
  open_bugs?: string[];
  /** It came from code and checks nothing: never shown as passed. */
  no_checks?: boolean;
  code_import_id?: string | null;
  code?: { from?: { file: string; test: string }[]; lost?: CodeLost[]; shared?: boolean; usedBy?: number; part?: string; changedAt?: string } | null;
}

// ── Tests brought over from code ────────────────────────────────────────────
export interface CodeLost { what: string; src: string[]; why: string; check: boolean }
export interface CodeNotConverted { file: string; test: string | null; line: number | null; what: string; why: string }
/** What the checker found in the code when it was last run on the file. */
export interface CodeAccount {
  files: number; testFiles: number; tests: number; converted: number; leftOut: number;
  /** assertions of the code; how many a check cites; how many are left out with a reason */
  assertions: number; checked: number; leftOutLines: number;
  missingTests: number; missingAssertions: number; missingActions: number; missingOthers: number; missingValues: number; unknownLines: number; crowded: number;
  /** checks that differ from their line: without a reason, and with one (`differs`) */
  looser: number; explained: number; differs: { at: string; how: string; note: string | null }[];
  /** tests of other folders of the repository, which the file is not about */
  otherTests: number; otherFiles: number; unused: number; checks: number; conditional: number; strange: number;
  /** lines of the code (assertions, or sentences of a scenario) the checker could not tie to any test, so could not compare (`untiedAt`: where, when it knows) */
  untied: number; untiedAt: string[];
  missing: string[];
  /** the file is the one that was looked at, and the count fits it; made with a kit from before this one */
  current: boolean; old: boolean;
}
/** A step as the page shows it before it is stored. */
export interface CodeSaidStep { /** steps several tests start with: their key in `said` */ shared?: string; action_type: string; url: string | null; value: string | null; only_if_shown: boolean; locator_value_1: null; code: { shown?: string; words?: string; src?: string[]; note?: string; guard?: boolean } | null }
export interface CodeProblem { where: string; what: string }
/** `edited`: changed here by hand and in the code; `kept`: the same, and the person has said that theirs stays. */
export type CodeTestStatus = 'new' | 'same' | 'changed' | 'edited' | 'kept';
export interface CodeImportPreview {
  project: { id: string; name: string; before: boolean } | null;
  /** the project that holds these tests already, when none was named */
  known: { id: string; name: string; tests: number } | null;
  /** tests this project has from other code under the same folder: these cannot come in beside them */
  otherCode: { tests: number; site: string | null; part: string | null; known: boolean } | null;
  /** the sites these tests open or call */
  sites: string[];
  suggestedName: string | null;
  source: { framework: string | null; language: string | null; part: string | null };
  tests: { key: string; title: string; tags: string[]; from: { file: string; test: string }[]; /** how many more times a failed run is tried, as the code says (null: the file says nothing) */ retries?: number | null; /** "Fail a step when the page…" before and after, where the upload changes it (only of tests whose steps it writes) */ failWhen?: { before: Partial<Record<'errorPage' | 'scriptError' | 'question', boolean>> | null; after: Partial<Record<'errorPage' | 'scriptError' | 'question', boolean>> | null }; steps: number; checks: number; conditional: number; /** checks it had when it was brought over before */ before: number | null; fewer: boolean; noChecks: boolean; lost: CodeLost[]; status: CodeTestStatus; id: string | null; uses: string[]; /** one test run once for each row of the code's data, its rows in a dataset of its own */ data?: { rows: number; columns: string[]; labels: string[] } }[];
  shared: { key: string; title: string; steps: number; usedBy: number; status: CodeTestStatus; id: string | null }[];
  /** the environment the plain settings go into, the tests' default (existing: the import has it already) */
  environment: { name: string; existing: boolean } | null;
  values: { name: string; secret: boolean; about: string | null; value: string | null; inFile: string | null; tests: number; stored: boolean }[];
  notConverted: CodeNotConverted[];
  account: CodeAccount | null;
  /** what the agent wrote beside the steps */
  notes: { at: string; note: string; src: string[] }[];
  /** passwords that stay in the file because the agent says they are wrong on purpose */
  wrongOnPurpose: { at: string; text: string }[];
  /** the steps of each test (the first 300), by its key */
  said: Record<string, CodeSaidStep[]>;
  /** the steps several tests start with, by their key */
  saidShared: Record<string, CodeSaidStep[]>;
  gone: { id: string; title: string }[];
}
export interface CodeImportResult { project: { id: string; name: string }; added: { id: string; title: string; shared: boolean }[]; updated: { id: string; title: string; shared: boolean }[]; kept: { id: string; title: string; shared: boolean }[]; same: { id: string; title: string; shared: boolean }[]; gone: { id: string; title: string }[]; missing: { name: string; tests: number }[]; environment?: { id: string; name: string; created: boolean; added: string[]; changed: string[]; kept: string[] } | null; datasets?: { testId: string; title: string; id: string; name: string; created: boolean; rows: number }[] }
export interface CodeImportStatus {
  project: { id: string; name: string };
  createdAt: string; updatedAt: string;
  tests: { id: string; key: string; title: string; shared: boolean; usedBy: number | null; from: { file: string; test: string }[]; part: string | null; steps: number; unread: number; checks: number; lost: CodeLost[]; running: boolean; waiting: boolean; lastRun: { id: string; status: 'completed' | 'failed'; at: string | null; noChecks: boolean; outdated: boolean; /** it passed on a known fault */ knownFault?: import('./lib/knownFault').RunKnownFault } | null; /** its own dataset: it runs once per row */ dataset?: { id: string; name: string; rows: number } }[];
  parts: { name: string | null; at: string; framework: string | null; language: string | null; account: CodeAccount | null; notConverted: CodeNotConverted[]; gone: { id: string; title: string }[]; result: { added: number; updated: number; kept: number; same: number; shared: number; names: { updated: { id: string; title: string }[]; kept: { id: string; title: string }[] }; fewer?: { id: string; title: string; before: number; now: number }[] } | null; tests: number }[];
  values: { name: string; value: string | null }[];
  missing: { name: string; tests: number }[];
  names: string[];
  /** the environment of the import: its plain settings, the tests' default */
  environment?: { id: string; name: string } | null;
}

export interface LineageEntry {
  sessionId: string;
  title: string;
  operation: 'split' | 'merge' | 'copy';
  position: number;
  seqFrom: number;
  seqTo: number;
  actionCount: number;
  created_at: string;
}

export interface SessionLineage {
  session: Session;
  ancestors: LineageEntry[];
  descendants: LineageEntry[];
}

export interface MergeValidationResult {
  canMerge: boolean;
  blockers: { sessionId?: string; reason: string }[];
  warnings: { type: string; message: string }[];
  infos: { type: string; message: string }[];
}

export interface Action {
  id: string;
  session_id: string;
  sequence: number;
  action_type: string;
  url: string | null;
  locator_type: string | null;
  locator_value_1: string | null;
  /** The other ways the step finds its element, in the order they count. */
  locator_value_2?: string | null;
  locator_value_3?: string | null;
  locator_value_4?: string | null;
  locator_value_5?: string | null;
  locator_value_6?: string | null;
  locator_value_7?: string | null;
  input_type: string | null;
  value: string | null;
  visual_check_data: any | null;
  warn_only: boolean;
  /** Run only when the element shows up; skipped (not failed) otherwise (migration 094). */
  only_if_shown?: boolean;
  /** A run finds its element with its first selector, or fails. */
  first_selector_only?: boolean;
  /** How to find another one of its kind when the page shows other data (migration 020, lib/anotherItem.ts). */
  by_kind?: unknown;
  /** A fill entered with the keyboard: replayed key by key (migration 102). */
  typed?: boolean;
  /** A typed fill that types over what the field holds, never emptying it (migration 130). */
  typed_over?: boolean;
  /** "Turn this step off": a run leaves the step out until it is switched on again (migration 131). */
  turned_off?: boolean;
  extra_headers: Record<string, string> | null;
  /** Where the step happened when it was recorded inside an iframe: the frames from the page down. */
  frame_chain?: { selectors: string[]; url: string | null; name: string | null }[] | null;
  /** What the code this step came from says about it (tests brought over from code). */
  code?: import('./lib/stepWords.js').StepCode | null;
  /** A known fault: the run passes while this step fails, and turns red the day it passes (migration 128). */
  known_fault?: import('./lib/knownFault').KnownFault | null;
  /** A network check without a time of its own whose request came late in the recording: how long a run waits (backend lib/recordedWait.js). */
  recorded_wait_ms?: number;
  created_at: string;
}

/** The browser of a cross-browser run (backend lib/browserstack.js, migration 034): either a
 *  BrowserStack target chosen at creation plus the remote session the runner reported
 *  (`provider: 'browserstack'`), or one of the built-in engines our own runner launched
 *  (`provider: 'local'`, `engine`: chromium | firefox | webkit; no os, no session). */
export interface RunGrid {
  provider: 'browserstack' | 'local' | string;
  id: string;
  label: string;
  browser?: string;
  browserVersion?: string;
  os?: string;
  osVersion?: string;
  engine?: 'chromium' | 'firefox' | 'webkit' | string | null;
  /** a sentence about the run, e.g. that the environment's proxy is not used on BrowserStack */
  note?: string | null;
  /** 2, 3, … when this column of a comparison was run again */
  matrixAttempt?: number;
  /** false on Firefox/WebKit: network checks were reported "not checked" (status skipped) */
  networkChecks?: boolean;
  matrixIndex?: number;
  sessionId?: string | null;
  sessionUrl?: string | null;
  publicUrl?: string | null;
  videoUrl?: string | null;
  remoteStatus?: string | null;
}

export interface Run {
  id: string;
  session_id: string;
  session_title?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'skipped';
  triggered_by: string | null;
  batch_id: string | null;
  device_profile?: string;
  /** The size the run took from its test's recording (no device was named), or the window of a run in the person's own browser; null otherwise. */
  viewport?: { width?: number; height?: number } | null;
  /** The window the run had, where it is known (backend runService.screenOf): said by lib/screenWords.ts runScreen. */
  screen?: { width: number; height: number } | null;
  execution?: 'local' | 'desktop' | 'ci' | 'hosted' | 'push' | 'browser' | string | null;
  /** The public address the run's own computer (desktop app, command line) left from. */
  worker_address?: string | null;
  /** The organization's computer that ran it (never a cloud runner's name). */
  worker_name?: string | null;
  grid?: RunGrid | null;
  matrix_id?: string | null;
  /** a short column title for a comparison (a dataset row, …); wins over the browser name */
  label?: string | null;
  environment_id?: string | null;
  started_at: string | null;
  completed_at: string | null;
  /** When a person stopped it (status `skipped`), and who: in the answer of one run. */
  stopped_at?: string | null; stopped_by_name?: string | null;
  /** The tries that failed before the one the run ends with (lib/retried.ts). */
  retried?: import('./lib/retried').RetriedTry[] | null;
  result_count?: number;
  passed_count?: number;
  failed_count?: number;
  warned_count?: number;
  /** How many of its steps were checks, and how those did (lib/runCounts.ts countsOfRun); 0 checks: it checked nothing. */
  check_count?: number | null;
  check_passed_count?: number | null;
  check_failed_count?: number | null;
  check_warned_count?: number | null;
  /** In lists of runs: a failed run in one sentence, as its page's headline says it ("Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”."); absent for older rows of a long list. */
  failure_line?: string | null;
  /** In lists of runs: the step a failed run is said to have failed at, as its page says it ("Failed at step 7"); null when no step failed. */
  first_failed_step?: number | null;
  /** Steps the run was dispatched with (null on runs from before migration 035). */
  expected_steps?: number | null;
  /** Why the run failed when no step result says so (lease lost, variables, missing results). */
  failure_reason?: string | null;
  stories?: string[] | null;
  /** Its test came from code and checks nothing: never shown as passed. */
  no_checks?: boolean;
  /** Of steps an upload has changed since. */
  outdated?: boolean;
  /** The values the run made up for itself, as its page may say them (lib/madeValues.ts); null on older runs. */
  made?: import('./lib/madeValues').MadeValues | null;
  /** It passed because the only steps that failed carry a known fault: never shown as passed. */
  known_fault?: import('./lib/knownFault').RunKnownFault;
}

/** Every step type the recorder or the dashboard can produce (runner ACTION_HANDLERS is the truth). */
export type StepType =
  | 'navigate' | 'click' | 'dblclick' | 'rightclick' | 'fill' | 'select' | 'wait' | 'scroll'
  | 'press' | 'hover' | 'check' | 'upload' | 'dialog' | 'wait-for-url'
  | 'drag' | 'drag-offset'
  | 'assert-element-visible' | 'assert-element-not-visible' | 'assert-element-has' | 'assert-accessible' | 'assert-text-visible' | 'assert-text-not-visible'
  | 'assert-url-contains' | 'assert-page' | 'assert-list' | 'assert-page-health' | 'assert-looks-same' | 'assert-compare' | 'email' | 'remember' | 'set-offline' | 'download' | 'api-call' | 'run-test' | 'force-response' | 'db-query' | 'block-start' | 'block-end' | 'condition' | 'assert-network-request' | 'assert-network-not-called'
  | 'visual-check' | 'spacing-check' | 'storage-snapshot' | 'assert-cookie' | 'assert-storage'
  | 'switch-tab' | 'close-tab' | 'history';

export interface RunResult {
  id: string;
  run_id: string;
  /** null once the step was deleted from the session; the row keeps what ran (snapshot). */
  action_id: string | null;
  step_deleted?: boolean;
  /** where the page was when the step ended (runs from desktop 1.1.33 and the cloud of that time) */
  page_url?: string | null;
  sequence: number;
  status: 'passed' | 'failed' | 'warned' | 'skipped';
  warn_only: boolean;
  /** The step was "Only if shown" when it ran (a skipped one was not there this time). */
  only_if_shown?: boolean;
  /** A run finds its element with its first selector, or fails. */
  first_selector_only?: boolean;
  /** A fill entered with the keyboard: replayed key by key (migration 102). */
  typed?: boolean;
  /** A typed fill that types over what the field holds, never emptying it (migration 130). */
  typed_over?: boolean;
  /** "Turn this step off": a run leaves the step out until it is switched on again (migration 131). */
  turned_off?: boolean;
  /** The step came from another test this one uses: its id and name, and the number of the
   *  step of THIS test that brought it (backend lib/includedTests.js). */
  from_test?: { id: string; title: string; at: number | null } | null;
  /** Which round of which block of the test this step of the run is (backend lib/stepBlocks.js). */
  in_block?: { at: number | null; kind: 'repeat' | 'while'; n: number; of: number } | null;
  /** How the code this step came from names its element, and where it was in the code. */
  code?: import('./lib/stepWords.js').StepCode | null;
  /** The known fault the step had when the run was sent out. */
  known_fault?: import('./lib/knownFault').KnownFault | null;
  screenshot_path: string | null;
  screenshot_storage?: 'runner' | 'cloud' | 'device' | string;
  screenshot_url?: string | null;
  /** Opens the picture we keep of this step, for a while (backend lib/screenshotLinks.js). */
  screenshot_link?: string | null;
  error_message: string | null;
  selector_used: string | null;
  /** Which locator of the chain matched and what happened to the others (runs after migration 029). */
  locator_log?: any | null;
  visual_comparison: any | null;
  execution_time_ms: number | null;
  action_type: string;
  url: string | null;
  value: string | null;
  input_type: string | null;
  visual_check_data: any | null;
  locator_value_1?: string | null;
  locator_value_2?: string | null;
  locator_value_3?: string | null;
  locator_value_4?: string | null;
  locator_value_5?: string | null;
  locator_value_6?: string | null;
  locator_value_7?: string | null;
}

export interface SpacingCheckData {
  element1Selector: string;
  element2Selector: string;
  // Self-healing chains and text samples stored by the extension (absent on dashboard-added checks)
  element1Selectors?: string[];
  element2Selectors?: string[];
  element1Text?: string;
  element2Text?: string;
  element1Tag?: string;
  element2Tag?: string;
  // Readable names stored by the extension at capture time (absent on dashboard-added checks)
  element1Label?: string;
  element2Label?: string;
  label?: string;
  checkKey?: string;
  expectedH: number | null;
  expectedV: number | null;
  tolerance: number;
  // A padding check: element 1 is inside element 2 (its container) and `expectedPadding`
  // holds the distance of each chosen side (absent = a gap check between two elements).
  mode?: 'padding';
  expectedPadding?: Partial<Record<'top' | 'right' | 'bottom' | 'left', number>> | null;
}

export interface SpacingComparisonDetail {
  // A gap check's two directions, or a padding check's sides.
  direction: 'horizontal' | 'vertical' | 'top' | 'right' | 'bottom' | 'left';
  expected: number;
  actual: number;
  tolerance: number;
  passed: boolean;
}

export interface SpacingMatchedElement {
  selectorUsed: string;
  text: string;
}

export interface SpacingComparison {
  passed: boolean;
  actualH: number | null;
  actualV: number | null;
  details: SpacingComparisonDetail[];
  mode?: 'padding';
  actualPadding?: Record<'top' | 'right' | 'bottom' | 'left', number>;
  errorMessage?: string;
  // Which selector found each end and what it read there (runs since chains were stored)
  matched?: { element1: SpacingMatchedElement; element2: SpacingMatchedElement };
}

export interface Report {
  id: string;
  run_id: string;
  functional_pass_rate: number;
  visual_match_score: number;
  total_steps: number;
  passed_steps: number;
  failed_steps: number;
  visual_checks_count: number;
  summary: {
    topFailures: { actionId: string; error: string }[];
    visualMismatches: { property: string; count: number }[];
    spacingPassRate?: number;
  };
  created_at: string;
}

export interface ExportSelection {
  projectIds: string[];
  sessionIds: string[];
  environmentNames: string[];
  datasetNames: string[];
}

export interface ExportBundle {
  formatVersion: number;
  exportedAt: string;
  projects: any[];
  standaloneSessions: any[];
  environments: any[];
  datasets: any[];
}

export interface ImportPreviewSummary {
  newProjectCount: number;
  newSessionCount: number;
  environments: { originalName: string; finalName: string }[];
  datasets: { originalName: string; finalName: string }[];
  secretsNeedingReentry: number;
  secretsToEnter?: { where: string; names: string[] }[];
  projects?: string[];
  droppedEnvironmentRefs: number;
  droppedDatasetRefs: number;
  /** a project of the same name is there already: the file's is added beside it */
  besideExisting?: { name: string; addedAs: string }[];
  /** environments of the file this person may not add (only an owner or admin may) */
  environmentsLeftOut?: number;
  /** steps that cannot run, and variables that cannot be kept; taken only when the person says so */
  problems?: { test: string | null; step: number | null; problem: string }[];
  problemCount?: number;
  /** tests whose steps another test of the file runs, that are neither in the file nor here */
  missingTests?: { test: string; uses: string }[];
  /** names the steps use that nothing in the file gives a value to */
  noValue?: { name: string; tests: number }[];
  emptyTests?: number;
}

export interface ImportResult {
  createdProjects: { id: string; name: string }[];
  environments: { originalName: string; finalName: string }[];
  datasets: { originalName: string; finalName: string }[];
  droppedEnvironmentRefs: number;
  droppedDatasetRefs: number;
}

// Identity
export interface Org {
  id: string;
  name: string;
  slug: string;
  settings?: Record<string, unknown>;
  created_at?: string;
}

export interface OrgSummary extends Org {
  role: string;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string | null;
  has_password?: boolean;
  email_verified?: boolean;
  created_at?: string;
  last_login_at?: string | null;
}

export interface AuthSession {
  token: string;
  user: AuthUser | null;
  org: Org;
  role: string;
  orgs: OrgSummary[];
  sso?: boolean;               // signed in through the organization's identity provider
}

export interface Member {
  id: string;
  email: string;
  name: string | null;
  role: string;
  created_at: string;
  /** whether the service lets them in (invite only) */
  access?: 'pending' | 'approved' | 'declined';
}

export interface Invitation {
  id: string;
  email: string;
  role: string;
  expires_at: string;
  accepted_at: string | null;
  created_at: string;
}

export interface ApiKey {
  id: string;
  name: string;
  kind: 'org' | 'ci' | 'worker' | string;
  prefix: string;
  scopes: string[];
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}
