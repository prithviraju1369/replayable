import type { FailWhenKey } from './failWhen';
import type { ExportSelection, ExportBundle, ImportPreviewSummary, ImportResult, CodeImportPreview, CodeImportResult, CodeImportStatus, CodeProblem } from '../types';
import { startedHere } from './desktop';

export const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api';
// One storage slot for whichever credential the user signed in with: a user JWT from
// /api/auth/* or an organization API key. The old key name is read for compatibility.
const AUTH_TOKEN_STORAGE_KEY = 'qa_auth_token';
const LEGACY_KEY_STORAGE_KEY = 'qa_dashboard_api_key';

export function getAuthToken(): string | null {
  try { return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY) || localStorage.getItem(LEGACY_KEY_STORAGE_KEY); } catch { return null; }
}

export function setAuthToken(token: string): void {
  try { localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token); localStorage.removeItem(LEGACY_KEY_STORAGE_KEY); } catch { /* ignore */ }
}

export function clearAuthToken(): void {
  try { localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY); localStorage.removeItem(LEGACY_KEY_STORAGE_KEY); } catch { /* ignore */ }
}

// Backwards-compatible names used by older components
export const getApiKey = getAuthToken;
export const setApiKey = setAuthToken;
export const clearApiKey = clearAuthToken;

/** Set when a session ended by itself, so the sign-in page can say why it is there. */
export const SESSION_ENDED_KEY = 'qa_session_ended';

type FetchOptions = RequestInit & { auth?: boolean };

// A request path with nothing secret or customer-specific in it: no query, ids and the
// codes of invitation / hand-off addresses replaced. (The server scrubs again.)
const routeShape = (path: string) => path.split(/[?#]/)[0]
  .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id')
  .replace(/\/(invitations|handoff|secrets)\/[^/]+/g, '/$1/:token')
  .replace(/[A-Za-z0-9_-]{20,}/g, ':id');

export async function apiFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { auth = true, ...init } = options;
  const token = auth ? getAuthToken() : null;
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init.headers,
    },
  });
  if (res.status === 401 && auth) {
    // Only for a session that was still the stored one: not after "Sign out", not without a token.
    if (token && getAuthToken() === token) { try { sessionStorage.setItem(SESSION_ENDED_KEY, '1'); } catch { /* ignore */ } }
    clearAuthToken();
    window.location.reload();
    throw new Error('Session expired — please sign in again');
  }
  const data = await res.json().catch(() => ({ ok: false, error: res.status === 429 ? 'Too many requests at once. Wait a minute and try again.' : 'Replayable did not answer properly. Try again in a moment.' }));
  if (!res.ok || !data.ok) {
    const err: any = new Error(data.error || 'Request failed');
    err.code = data.code; err.existing = data.existing; err.summary = data.summary; err.ssoOrg = data.ssoOrg; err.status = res.status;
    // For the usage numbers (lib/analytics.ts): which requests people see fail, and why.
    try { window.dispatchEvent(new CustomEvent('qa:api-error', { detail: { status: res.status, code: data.code || '', request: `${(init.method || 'GET').toUpperCase()} ${routeShape(path)}` } })); } catch { /* ignore */ }
    if (data.code === 'ACCESS_REQUIRED' && auth && !path.startsWith('/auth/')) window.dispatchEvent(new Event('qa:access'));
    throw err;
  }
  return data;
}

// A file the server makes for the signed-in person (the audit log's CSV): fetched with the
// session, then handed to the browser as a download.
export async function apiDownload(path: string, filename: string): Promise<void> {
  const token = getAuthToken();
  const res = await fetch(`${API_BASE}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const data = await res.json().catch(() => ({} as any));
    throw new Error(data.error || 'The download did not work');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const fetchProjects = () => apiFetch<{ projects: any[] }>('/projects');
export const createProject = (body: any) => apiFetch('/projects', { method: 'POST', body: JSON.stringify(body) });
export const updateProject = (id: string, body: any) => apiFetch(`/projects/${id}`, { method: 'PUT', body: JSON.stringify(body) });
// The project's Figma token (any member who is not a viewer). It is checked with Figma, stored encrypted and never returned.
// `link` is optional: a Figma link to try the token with. The answer may say which file it opened (`fileName`) or that
// Figma would not confirm it without a file (`unchecked`).
export const saveProjectFigma = (id: string, body: { token: string; link?: string }) =>
  apiFetch<{ project: import('../types').Project; fileName?: string; unchecked?: boolean }>(`/projects/${id}/figma`, { method: 'PUT', body: JSON.stringify(body) });
export const removeProjectFigmaToken = (id: string) =>
  apiFetch<{ project: import('../types').Project }>(`/projects/${id}/figma/token`, { method: 'DELETE' });
export const deleteProject = (id: string) => apiFetch(`/projects/${id}`, { method: 'DELETE' });
export const addProjectHeaders = (id: string, headers: Record<string, string>) =>
  apiFetch<{ request_header_names: string[] }>(`/projects/${id}/request-headers`, { method: 'PUT', body: JSON.stringify({ headers }) });
export const removeProjectHeader = (id: string, name: string) =>
  apiFetch<{ request_header_names: string[] }>(`/projects/${id}/request-headers/${encodeURIComponent(name)}`, { method: 'DELETE' });

export const fetchSessions = (projectId: string) => apiFetch<{ sessions: any[] }>(`/sessions?projectId=${projectId}`);
export const fetchSession = (id: string) => apiFetch<{ session: any; actions: any[] }>(`/sessions/${id}`);
// `bulk`: one of a selection deleted together (the audit log says so).
export const fetchTestsUsing = (id: string) => apiFetch<{ tests: { id: string; title: string }[] }>(`/sessions/${id}/used-by`);
// What a delete dialog adds when other tests run these tests' steps ('' when none does).
export async function usedByWarning(ids: string[]): Promise<string> {
  const lists = await Promise.all(ids.slice(0, 50).map(id => fetchTestsUsing(id).then(r => r.tests).catch(() => [])));
  const names = [...new Map(lists.flat().filter(t => !ids.includes(t.id)).map(t => [t.id, t.title])).values()];
  return names.length ? ` Used by ${names.slice(0, 5).map(n => `“${n}”`).join(', ')}${names.length > 5 ? ` and ${names.length - 5} more` : ''}: ${names.length === 1 ? 'that test' : 'those tests'} will not run any more.` : '';
}
export const deleteSession = (id: string, opts: { bulk?: boolean } = {}) => apiFetch(`/sessions/${id}${opts.bulk ? '?bulk=1' : ''}`, { method: 'DELETE' });
export const patchSession = (id: string, body: { tags?: string[]; meta?: Record<string, any>; default_environment_id?: string | null; ai_analysis?: 'on' | 'off' | null; retries?: number; title?: string; /** A helper test: reused at the start of other tests. */ helper?: boolean; /** "Fail a step when the page…": the boxes named are ticked or unticked, the others stay; null unticks all. */ fail_when?: Partial<Record<FailWhenKey, boolean>> | null; /** What the test's design checks compare (ids of lib/designThings.ts), at least one; null = the standard set. */ design_compare?: string[] | null }) =>
  apiFetch<{ session: any }>(`/sessions/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
/** How many other tests the project has, and how many of them have each box of "Fail a step when the page…" ticked. */
export const fetchFailWhenInProject = (id: string) => apiFetch<{ others: number; ticked: Record<FailWhenKey, number> }>(`/sessions/${id}/fail-when/project`);
/** Ticks one box for every test of this test's project (a one-time copy, not a project default): how many tests have it now. */
export const tickFailWhenForProject = (id: string, key: FailWhenKey) => apiFetch<{ tests: number }>(`/sessions/${id}/fail-when/project`, { method: 'POST', body: JSON.stringify({ key }) });
export const updateAction = (actionId: string, body: any) => apiFetch<{ action: any }>(`/sessions/actions/${actionId}`, { method: 'PUT', body: JSON.stringify(body) });
/** "This is fixed: remove the known fault": from this step, or (`all`) from every step of the test with the same fault. */
export const removeKnownFault = (actionId: string, all: boolean) => apiFetch<{ removed: string[] }>(`/sessions/actions/${actionId}/remove-known-fault`, { method: 'POST', body: JSON.stringify({ all }) });
// "Leave this part out of the scan", beside a problem an accessibility check found (backend lib/partsLeftOut.js).
export const leaveOutOfScan = (actionId: string, part: { selector: string; name: string }) => apiFetch<{ action: any }>(`/sessions/actions/${actionId}/leave-out`, { method: 'POST', body: JSON.stringify(part) });
export const deleteAction = (actionId: string) => apiFetch(`/sessions/actions/${actionId}`, { method: 'DELETE' });
export const insertAction = (sessionId: string, afterSequence: number | null, action: any, opts: { onlyIfShown?: boolean } = {}) =>
  apiFetch<{ action: any }>(`/sessions/${sessionId}/actions/insert`, {
    method: 'POST',
    body: JSON.stringify({ afterSequence, action, ...(opts.onlyIfShown !== undefined ? { onlyIfShown: opts.onlyIfShown } : {}) }),
  });
// Several steps at one place, in order, in one go (pasted steps, steps from another recording).
export const insertActions = (sessionId: string, afterSequence: number | null, actions: any[], onlyIfShown?: boolean[]) =>
  apiFetch<{ actions: import('../types').Action[] }>(`/sessions/${sessionId}/actions/insert-many`, {
    method: 'POST',
    body: JSON.stringify({ afterSequence, actions, ...(onlyIfShown ? { onlyIfShown } : {}) }),
  });
export const addVisualCheck = (sessionId: string, body: { figmaUrl: string; elementSelector: string }) =>
  apiFetch<{ inserted: number }>(`/sessions/${sessionId}/actions`, { method: 'PUT', body: JSON.stringify({ actions: [{ sequence: 0, actionType: 'visual-check', url: null, locatorType: null, locatorValues: [], inputType: 'figma-comparison', value: null, visualCheckData: parseFigmaUrl(body.figmaUrl, body.elementSelector) }] }) });

export const addSpacingCheck = (
  sessionId: string,
  body: {
    element1Selector: string;
    element2Selector: string;
    element1Tag?: string;
    element2Tag?: string;
    expectedH: number | null;
    expectedV: number | null;
    tolerance: number;
  }
) =>
  apiFetch<{ inserted: number }>(`/sessions/${sessionId}/actions`, {
    method: 'PUT',
    body: JSON.stringify({
      actions: [{
        sequence: 0,
        actionType: 'spacing-check',
        url: null,
        locatorType: null,
        locatorValues: [],
        inputType: 'spacing-comparison',
        value: null,
        visualCheckData: {
          element1Selector: body.element1Selector,
          element2Selector: body.element2Selector,
          element1Tag: body.element1Tag || '',
          element2Tag: body.element2Tag || '',
          expectedH: body.expectedH,
          expectedV: body.expectedV,
          tolerance: body.tolerance,
        },
      }],
    }),
  });

// No token here: a design check is read with the project's own Figma token (Projects → Figma).
function parseFigmaUrl(url: string, selector: string) {
  const fileMatch = url.match(/figma\.com\/(?:design|file)\/([a-zA-Z0-9]+)/);
  const nodeMatch = url.match(/node-id=([^&]+)/);
  return {
    figmaNodeId: nodeMatch ? decodeURIComponent(nodeMatch[1]).replace('-', ':') : '',
    figmaFileKey: fileMatch?.[1] || '',
    // One part, in the form the recorder writes (several parts of the page per design):
    // the run reports it part by part, and a difference is said without failing the test.
    parts: [{ key: 'p1', elementSelector: selector, elementSelectors: [selector] }],
    elementSelector: selector,
    properties: [],
  };
}

export interface DeviceProfile { id: string; label: string; kind: 'desktop' | 'phone' | 'tablet'; viewport: { width: number; height: number }; playwright: string | null }
export const fetchDevices = () => apiFetch<{ devices: DeviceProfile[]; default: string }>('/devices');
export type EngineId = 'chromium' | 'firefox' | 'webkit';
export const triggerRun = (sessionId: string, options?: { basicAuth?: { username: string; password: string }; environmentId?: string; execution?: 'auto' | 'local' | 'hosted'; device?: string; grid?: { browsers: string[] }; engines?: string[]; matrixId?: string; matrixIndex?: number; stepDelayMs?: number; /** Of the test's data list: only these datasets ([] = once, as written). */ datasets?: string[]; /** Only these rows of them, for this run. */ rows?: string[] }) =>
  apiFetch<{ run: any; runs?: any[]; matrixId?: string }>(`/sessions/${sessionId}/run`, { method: 'POST', body: JSON.stringify(startedHere(options || {})) });

// Cross-browser runs on the organization's own BrowserStack account.
export interface GridBrowser { id: string; label: string; os: string; osVersion: string; browser: string; browserVersion: string; cdp: boolean; engine?: string; suggested?: boolean }
/** A built-in engine: Playwright's own browser, launched by our runner, no BrowserStack. */
export interface LocalEngine { id: EngineId; label: string; cdp: boolean }
export const fetchGridBrowsers = () => apiFetch<{ browsers: GridBrowser[]; default: string[]; configured: boolean; engines?: LocalEngine[]; defaultEngine?: string; hostedOrchestration?: boolean; parallels?: number | null }>('/grid/browsers');
export const fetchMatrix = (matrixId: string) => apiFetch<{ matrixId: string; session: { id: string; title: string; projectId: string }; runs: any[]; steps: any[]; results: any[] }>(`/runs/matrix/${matrixId}`);
export interface BrowserStackSettings { configured: boolean; username: string | null; keyLast4: string | null; /** when a run last failed because BrowserStack refused these credentials; null once saved again or accepted */ refusedAt?: string | null; plan: { plan: string | null; parallelsMax: number | null; parallelsRunning: number | null; queuedMax: number | null } | null }
export const fetchBrowserStackSettings = () => apiFetch<BrowserStackSettings>('/orgs/current/settings/browserstack');
export const saveBrowserStackSettings = (username: string, accessKey: string) => apiFetch<BrowserStackSettings>('/orgs/current/settings/browserstack', { method: 'PATCH', body: JSON.stringify({ username, accessKey }) });
export const removeBrowserStackSettings = () => apiFetch<BrowserStackSettings>('/orgs/current/settings/browserstack', { method: 'DELETE' });
export const fetchRuns = (projectId: string) => apiFetch<{ runs: any[] }>(`/runs?projectId=${projectId}`);
export const fetchRun = (runId: string) => apiFetch<{ run: any }>(`/runs/${runId}`);
export const fetchRunResults = (runId: string) => apiFetch<{ results: any[] }>(`/runs/${runId}/results`);
/** One finished run, deleted for good with its results, screenshots and network log (owner, admin or member). */
export const deleteRun = (runId: string) => apiFetch<{ ok: boolean }>(`/runs/${runId}`, { method: 'DELETE' });
/** Stop: a run, every run of a comparison, or a batch ends now (owner, admin or member). `already`: it had just ended. */
export type StopAnswer = { stopped: number; already: boolean };
export const stopRun = (runId: string) => apiFetch<StopAnswer>(`/runs/${runId}/stop`, { method: 'POST' });
export const stopMatrix = (matrixId: string) => apiFetch<StopAnswer>(`/runs/matrix/${matrixId}/stop`, { method: 'POST' });
export const stopBatch = (batchId: string) => apiFetch<StopAnswer>(`/runs/batch/${batchId}/stop`, { method: 'POST' });
// AI analysis of a run: the summary and the chat (backend routes/runAi.js).
export const fetchRunAi = (runId: string) => apiFetch<any>(`/runs/${runId}/ai`);
export const requestRunAiSummary = (runId: string) => apiFetch<any>(`/runs/${runId}/ai/summary`, { method: 'POST' });
export const askRunAi = (runId: string, message: string) => apiFetch<{ messages: any[] }>(`/runs/${runId}/ai/chat`, { method: 'POST', body: JSON.stringify({ message }) });
export const sendRunAiFeedback = (runId: string, value: 1 | -1 | 0) => apiFetch<any>(`/runs/${runId}/ai/feedback`, { method: 'POST', body: JSON.stringify({ value }) });
export const fetchRunNetworkLog = (runId: string) => apiFetch<{ log: any | null }>(`/runs/${runId}/network-log`);
// "Looks the same as last time": the picture a run took for a step and the accepted one.
export interface LookPicture { width: number; height: number; at: string; dataUrl: string }
export interface RunLooks { where: { device: string; engine: string; platform: string; headed?: boolean }; taken: LookPicture; accepted: (LookPicture & { fromThisRun?: boolean }) | null; same: boolean }
export const fetchRunLooks = (runId: string, sequence: number) => apiFetch<{ looks: RunLooks | null }>(`/runs/${runId}/looks-of/${sequence}`);
export const acceptRunLook = (runId: string, sequence: number) => apiFetch<{ accepted: { device: string; engine: string; platform: string } }>(`/runs/${runId}/looks-of/${sequence}/accept`, { method: 'POST', body: JSON.stringify({}) });
export type ProtectionRefusal = { method: string; address: string; status: number; step: number | null; vendor: string; reference: string | null };
export const fetchRunProtection = (runId: string) => apiFetch<{ refused: ProtectionRefusal[] }>(`/runs/${runId}/protection`);

export const fetchReport = (runId: string) => apiFetch<{ report: any }>(`/runs/${runId}/report`);

export const getExportUrl = (sessionId: string, format: 'json' | 'excel') =>
  `${API_BASE}/sessions/${sessionId}/export?format=${format}`;

export const splitSession = (sessionId: string, cutPoints: number[], childTitles?: string[], targetProjectIds?: string[]) =>
  apiFetch<{ children: any[]; lineageIds: string[] }>(`/sessions/${sessionId}/split`, {
    method: 'POST',
    body: JSON.stringify({ cutPoints, childTitles, targetProjectIds }),
  });

export const validateMerge = (sessionIds: string[], targetProjectId: string) =>
  apiFetch<any>('/sessions/merge/validate', {
    method: 'POST',
    body: JSON.stringify({ sessionIds, targetProjectId }),
  });

export const mergeSessions = (sessionIds: string[], targetProjectId: string, title: string) =>
  apiFetch<{ session: any; lineageId: string }>('/sessions/merge', {
    method: 'POST',
    body: JSON.stringify({ sessionIds, targetProjectId, title }),
  });

export const fetchSessionLineage = (sessionId: string) =>
  apiFetch<{ session: any; ancestors: any[]; descendants: any[] }>(`/sessions/${sessionId}/lineage`);

export const reorderActions = (sessionId: string, order: string[]) =>
  apiFetch<{ ok: boolean; steps?: { id: string; value: string }[] }>(`/sessions/${sessionId}/actions/reorder`, {
    method: 'PATCH',
    body: JSON.stringify({ order }),
  });

export const fetchTags = () => apiFetch<{ tags: string[] }>('/sessions/tags');
export const fetchStories = () => apiFetch<{ stories: string[] }>('/sessions/stories');

export const fetchEnvironments = () => apiFetch<{ environments: any[] }>('/environments');
export const createEnvironment = (name: string) =>
  apiFetch<{ environment: any }>('/environments', { method: 'POST', body: JSON.stringify({ name }) });
export const deleteEnvironment = (id: string) => apiFetch(`/environments/${id}`, { method: 'DELETE' });
export const fetchEnvVariables = (environmentId: string) => apiFetch<{ variables: any[] }>(`/environments/${environmentId}/variables`);
// `isSecret` omitted lets the server decide (tokens, passwords, keys and request headers
// are stored encrypted by default).
export const upsertEnvVariable = (environmentId: string, key: string, value: string, isSecret?: boolean) =>
  apiFetch<{ variable: any }>(`/environments/${environmentId}/variables/${encodeURIComponent(key)}`, {
    method: 'PUT',
    body: JSON.stringify({ value, ...(typeof isSecret === 'boolean' ? { isSecret } : {}) }),
  });
export const deleteEnvVariable = (environmentId: string, key: string) =>
  apiFetch(`/environments/${environmentId}/variables/${encodeURIComponent(key)}`, { method: 'DELETE' });

export const fetchDatasets = () => apiFetch<{ datasets: any[] }>('/datasets');
/** A test's data list: datasets, each for some environments (null = every one), with all rows (null) or the ones chosen. */
export interface TestDataEntry { datasetId: string; datasetName?: string; rowCount?: number; rowIds: string[] | null; environmentIds: string[] | null; fromCode?: boolean; /** Offered, not in the list: the helper whose dataset it is. */ helper?: string | null }
/** `names`: the variables the steps use and the helper each is in; `offered`: datasets that fit them, not in the list. */
export interface TestData { entries: TestDataEntry[]; names?: { name: string; helper: string | null }[]; offered?: TestDataEntry[]; /** Per dataset, the columns no step names: their values change nothing. */ unused?: Record<string, string[]>; /** Datasets of the list that a step the run does uses (a step turned off does not count). */ inUse?: string[] }
export const fetchTestData = (sessionId: string) => apiFetch<TestData>(`/sessions/${sessionId}/data`);
/** What a run in this browser may be started with (backend services/browserOptionsService.js): the rows for that
 *  environment and the one chosen or suggested (null: no data, it runs once as written). */
export interface BrowserOptions { environmentId: string | null; rows: { id: string; identifier: string; dataset?: string; listed: boolean }[]; row: string | null; /** the site this browser can forget before the run; `advised`: the test signs in there */ clean?: { host: string; site: string; advised: boolean } | null }
export const fetchBrowserOptions = (sessionId: string, environmentId: string) =>
  apiFetch<BrowserOptions>(`/sessions/${sessionId}/browser-options?environmentId=${encodeURIComponent(environmentId)}`);
export const saveTestData = (sessionId: string, entries: TestDataEntry[]) =>
  apiFetch<TestData>(`/sessions/${sessionId}/data`, { method: 'PUT', body: JSON.stringify({ entries: entries.map(({ datasetId, rowIds, environmentIds }) => ({ datasetId, rowIds, environmentIds })) }) });
export const createDataset = (name: string) =>
  apiFetch<{ dataset: any }>('/datasets', { method: 'POST', body: JSON.stringify({ name }) });
export const deleteDataset = (id: string) => apiFetch(`/datasets/${id}`, { method: 'DELETE' });
export const fetchDatasetRows = (datasetId: string) => apiFetch<{ rows: any[] }>(`/datasets/${datasetId}/rows`);
export const addDatasetRow = (datasetId: string, row: any) =>
  apiFetch<{ row: any }>(`/datasets/${datasetId}/rows`, { method: 'POST', body: JSON.stringify(row) });
export const importDatasetRows = (datasetId: string, csv: string) =>
  apiFetch<{ rows: any[] }>(`/datasets/${datasetId}/rows/import`, { method: 'POST', body: JSON.stringify({ csv }) });
export const deleteDatasetRow = (datasetId: string, rowId: string) =>
  apiFetch(`/datasets/${datasetId}/rows/${rowId}`, { method: 'DELETE' });
export const generateSessionsFromDataset = (datasetId: string, templateSessionId: string, targetProjectId: string) =>
  apiFetch<{ count: number }>(`/datasets/${datasetId}/generate`, {
    method: 'POST',
    body: JSON.stringify({ templateSessionId, targetProjectId }),
  });

export type CopyStepsTarget =
  | { mode: 'new'; projectId: string; title: string }
  | { mode: 'existing'; sessionId: string; insertAfterSequence: number | null };

export const copySteps = (sourceId: string, actionIds: string[], target: CopyStepsTarget) =>
  apiFetch<{ session: any; lineageId: string; warnings: { type: string; message: string }[] }>(
    `/sessions/${sourceId}/copy-steps`,
    { method: 'POST', body: JSON.stringify({ actionIds, target }) }
  );

// Steps of a test that are next to each other become a shared test; the test runs them from it.
export const extractSharedSteps = (sourceId: string, actionIds: string[], title: string) =>
  apiFetch<{ shared: { id: string; title: string }; warnings: { type: string; message: string }[] }>(
    `/sessions/${sourceId}/extract-shared`,
    { method: 'POST', body: JSON.stringify({ actionIds, title }) }
  );

export const generateSessionsMulti = (
  sessionId: string,
  datasetIds: string[],
  targetProjectId: string,
  environmentId?: string,
  fieldMappings?: Record<string, string>,
  // Copies of this test for these datasets that already exist are refused (409
  // COPIES_EXIST, `existing` on the error) unless this is true.
  allowDuplicates?: boolean
) =>
  apiFetch<{ sessions: any[] }>(`/sessions/${sessionId}/generate-multi`, {
    method: 'POST',
    body: JSON.stringify({ datasetIds, targetProjectId, environmentId, fieldMappings, ...(allowDuplicates ? { allowDuplicates: true } : {}) }),
  });

export const fetchDatasetCopies = (sessionId: string, datasetId: string) =>
  apiFetch<{ existing: number }>(`/sessions/${sessionId}/dataset-copies?datasetId=${datasetId}`);

export interface RunBatchSummary {
  id: string;
  /** The device every test of the batch was asked to run as ('desktop' also when none was named: then each run took its test's recorded size). */
  device_profile?: string | null;
  /** While it runs: it waits for the app to be opened on a computer (lib/runTrace computerWaitWords). */
  waiting_for_computer?: string | null;
  tag: string | null;
  story: string | null;
  /** A batch of a Jira sprint or version: which kind, and the keys of its stories (never Jira's names). */
  jira_scope?: { kind: 'sprint' | 'version'; stories: string[] } | null;
  environment_name: string;
  status: 'running' | 'completed' | 'failed';
  triggered_by: string | null;
  created_at: string;
  completed_at: string | null;
  /** How long it took: from the first run that started to the last that ended. Null while it runs and when nothing ran. */
  took_ms?: number | null;
  project_ids: string[] | null;
  project_names?: string[] | null;
  /** In the list of batches (added 2026-12-07): how its tests went, counted as the batch's own page counts them. */
  run_count?: number; passed_count?: number; failed_count?: number;
  /** A person stopped it: when, who (on its own page), and how many of its runs that ended (in the list). */
  stopped_at?: string | null; stopped_by_name?: string | null; stopped_count?: number;
  /** tests that ran without errors and check nothing */
  unchecked_count?: number; known_issue_count?: number;
  /** the sentence the batch's page leads with; null while it runs or when nothing ran */
  verdict_line?: string | null;
  /** Jira bugs asked for when it started: where, made as whom, and why no more are made, if so. */
  jira_bugs?: { space: string | null; kind: string | null; by: string | null; stopped: { code: string; words: string } | null } | null;
  /** Why it ran nothing, in one sentence ("None of the 4 tests could run: they have no steps."). Only a batch that started no run has one. */
  failure_reason?: string | null;
  /** It was started for every test of its projects, not for a tag, a story or a Jira scope. */
  all_tests?: boolean;
  /** Started from a saved batch (its name when it was started). */
  saved_batch_id?: string | null;
  saved_batch_name?: string | null;
  /** The built-in browsers its runs ran in (null = Chrome alone). */
  browsers?: string[] | null;
}

/** What "Start batch" would do (GET /runs/batch/preview): how many tests the selection names, how many can run, why the others cannot. */
export interface RunBatchPreview { matched: number; canRun: number; noSteps: number; recording: number; environmentMissing: boolean; canStart: boolean; reason: string | null; runPlan?: { id: string; name: string; groups: number } }
export const previewRunBatch = ({ tag, story, all }: { tag?: string; story?: string; all?: boolean }, projectIds?: string[], environmentId?: string | null) => {
  const q = new URLSearchParams();
  if (tag) q.set('tag', tag); else if (story) q.set('story', story); else if (all) q.set('all', '1');
  for (const id of projectIds || []) q.append('projectIds', id);
  if (environmentId) q.set('environmentId', environmentId);
  return apiFetch<{ preview: RunBatchPreview }>(`/runs/batch/preview?${q}`).then(d => d.preview);
};

export interface RunBatchRunRow {
  /** Batch plans: the row it ran with ("copy · row"), its group (`group_key`, in order by `group_pos`), which group of
   * the plan (`group_ref`) and the steps the plan left out. */
  label?: string | null; group_key?: string | null; group_pos?: number | null;
  group_ref?: { name: string | null; copy: string | null; rowId: string | null; /** The name of that row. */ row?: string; /** A row this test has of its own in the group (“Words: hats”). */ own?: string; /** The browser this group ran in, when the plan runs in several. */ engine?: string } | null;
  left_out?: { sequence: number; type: string; helper?: string; after?: string }[] | null;
  /** Its test came from code and checks nothing: never shown as passed. */
  no_checks?: boolean;
  /** It passed because the only steps that failed carry a known fault: never shown as passed. */
  known_fault?: import('./knownFault').RunKnownFault;
  id: string;
  session_id: string;
  status: string;
  started_at: string | null;
  completed_at: string | null;
  /** A person stopped it (its status is then `skipped`). */
  stopped_at?: string | null;
  session_title: string;
  project_name: string;
  /** The screen the run had (lib/screenWords.ts runScreen): its device, the recorded size it took, where it ran, and the window as the server names it. */
  device_profile?: string | null; viewport?: { width?: number; height?: number } | null; execution?: string | null; screen?: { width: number; height: number } | null;
  stories: string[] | null;
  expected_steps?: number | null;
  /** How its steps did, and how many of them were checks (backend lib/runCounts.js); added 2026-12-06. */
  result_count?: number; /** Of those, steps of a helper the group ran already: not listed on the run page. */ helper_left_count?: number; passed_count?: number; failed_count?: number; check_count?: number; check_passed_count?: number; check_failed_count?: number; check_warned_count?: number;
  /** The step a failed run is said to have failed at (the first without a known issue), as it ran. */
  first_failure?: import('../types').RunResult | null;
  /** A failed run in one sentence, as its page's headline says it (added 2026-12-07). */
  failure_line?: string | null;
  failure_reason?: string | null;
  /** the built-in engine of this run when the batch ran every test once per engine */
  grid?: import('../types').RunGrid | null;
  // The run's AI summary, when it has one (backend run_ai_summaries).
  ai_status?: string | null;
  ai_headline?: string | null;
  ai_category?: string | null;
  ai_reused_from?: string | null;
  /** In a batch that asked for Jira bugs: what became of this run ('MADE:TT-6', 'NOT_A_FAILURE', …); null while not looked at. */
  jira_bug?: string | null;
}

export interface RunBatchSkipRow {
  session_id: string;
  session_title: string;
  project_name: string;
  reason: string;
}

export const createRunBatch = (
  // `all`: every recorded test of `projectIds` (of every project without them), no tag or story needed.
  { tag, story, jiraSprint, jiraVersion, all }: { tag?: string; story?: string; jiraSprint?: string; jiraVersion?: string; all?: boolean },
  // The environment by id (what the dashboard sends) or by name (`environmentName`, the
  // published field API and MCP callers use). null: as recorded (each test on its own
  // default environment, or on the address it was recorded on).
  environment: string | { id: string } | null,
  projectIds?: string[],
  device?: string,
  aiAnalysis?: boolean,
  engines?: string[],
  /** A Jira bug for each test that really fails, made as the person starting it. */
  jiraBugs?: { space: string; typeId: string; picture: boolean }
) =>
  apiFetch<{ batchId: string; queued: string[]; skipped: { sessionId: string; reason: string }[]; status?: 'running' | 'failed'; failureReason?: string | null }>(
    '/runs/batch',
    { method: 'POST', body: JSON.stringify(startedHere({ ...(tag && { tag }), ...(story && { story }), ...(jiraSprint && { jiraSprint }), ...(jiraVersion && { jiraVersion }), ...(all && { all: true }), ...(environment === null ? { asRecorded: true } : typeof environment === 'string' ? { environmentName: environment } : { environmentId: environment.id }), ...(projectIds && projectIds.length > 0 && { projectIds }), ...(device && { device }), ...(aiAnalysis && { aiAnalysis: true }), ...(engines && engines.length > 0 && { engines }), ...(jiraBugs && { jiraBugs }) })) }
  );

export const fetchRunBatch = (id: string) =>
  apiFetch<{ batch: RunBatchSummary; runs: RunBatchRunRow[]; skipped: RunBatchSkipRow[] }>(`/runs/batch/${id}`);

export const rerunGroupOfBatch = (id: string, group: string) =>
  apiFetch<{ batchId: string; started: number; skipped: { reason: string }[] }>(`/runs/batch/${id}/rerun-group`, { method: 'POST', body: JSON.stringify(startedHere({ group })) });
export const rerunFailedOfBatch = (id: string) =>
  apiFetch<{ batchId: string; started: number; skipped: { reason: string }[] }>(`/runs/batch/${id}/rerun-failed`, { method: 'POST', body: JSON.stringify(startedHere({})) });

// One page, newest first. `next` (null on the last page) is sent back as `before` for the
// page of older batches.
export const listRunBatches = (before?: string | null) =>
  apiFetch<{ batches: RunBatchSummary[]; next: string | null }>(`/runs/batch${before ? `?before=${encodeURIComponent(before)}` : ''}`);

export const exportBundle = (selection: ExportSelection) =>
  apiFetch<{ bundle: ExportBundle; added?: string[] }>('/export', { method: 'POST', body: JSON.stringify(selection) });

export const previewImportBundle = (bundle: ExportBundle) =>
  apiFetch<{ summary: ImportPreviewSummary }>('/import/preview', { method: 'POST', body: JSON.stringify(bundle) });

// `acceptProblems`: the person was shown the steps that cannot run and takes the file as it is.
export const runImport = (bundle: ExportBundle, acceptProblems = false) =>
  apiFetch<{ result: ImportResult }>(`/import${acceptProblems ? '?acceptProblems=1' : ''}`, { method: 'POST', body: JSON.stringify(bundle) });

// ── Tests brought over from code ────────────────────────────────────────────
// The file travels as text, so that nothing in it is taken for a field of the request.
export interface CodeUpload { file: string; projectId?: string | null; projectName?: string; values?: Record<string, string>; share?: boolean; replace?: string[]; same?: boolean }
export const previewCodeImport = (upload: CodeUpload) =>
  apiFetch<{ readable: boolean; problems?: CodeProblem[]; total?: number; forAgent?: string; preview?: CodeImportPreview }>('/code-import/preview', { method: 'POST', body: JSON.stringify(upload) });
export const runCodeImport = (upload: CodeUpload) =>
  apiFetch<{ result: CodeImportResult }>('/code-import', { method: 'POST', body: JSON.stringify(upload) });
export const fetchCodeImport = (projectId: string) =>
  apiFetch<{ codeImport: CodeImportStatus | null }>(`/projects/${projectId}/code-import`);
export const saveCodeValues = (projectId: string, values: Record<string, string>) =>
  apiFetch<{ tests: number; missing: { name: string; tests: number }[] }>(`/projects/${projectId}/code-import/values`, { method: 'PUT', body: JSON.stringify({ values }) });
export const fetchCodeForAgent = (projectId: string) =>
  apiFetch<{ text: string }>(`/projects/${projectId}/code-import/for-agent`);

// Stories, test cases and bugs (lib/traceability.ts).
import type { TestLinks, Trace } from './traceability';
export const fetchTrace = (q: { projectId?: string; environmentId?: string; story?: string } = {}) => apiFetch<Trace>(`/traceability?${new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])}`);
export const fetchLinks = (sessionId: string) => apiFetch<{ links: TestLinks }>(`/sessions/${sessionId}/links`).then(d => d.links);
export const saveLinks = (sessionId: string, body: { testCase?: string | null; addStories?: string[]; removeStories?: string[] }) => apiFetch<{ links: TestLinks }>(`/sessions/${sessionId}/links`, { method: 'PUT', body: JSON.stringify(body) }).then(d => d.links);
export const noteBug = (sessionId: string, key: string, runId?: string) => apiFetch<{ links: TestLinks }>(`/sessions/${sessionId}/bugs`, { method: 'POST', body: JSON.stringify({ key, ...(runId ? { runId } : {}) }) }).then(d => d.links);
export const setBug = (sessionId: string, key: string, status: 'open' | 'closed') => apiFetch<{ links: TestLinks }>(`/sessions/${sessionId}/bugs`, { method: 'PATCH', body: JSON.stringify({ key, status }) }).then(d => d.links);
export const removeBug = (sessionId: string, key: string) => apiFetch<{ links: TestLinks }>(`/sessions/${sessionId}/bugs`, { method: 'DELETE', body: JSON.stringify({ key }) }).then(d => d.links);
export const downloadJunit = (what: 'run' | 'batch', id: string) => apiDownload(`/runs/${what === 'batch' ? 'batch/' : ''}${id}/junit?format=xml`, `replayable-${what}-${id}.xml`);

// Batch plans (saved batches, helpers and batch order part 4; batch plans 2026-12-14): a name, an
// environment, and tests in lines (groups). The tests of a group run one after another, each starting
// from the one before it; groups run side by side. A plan is for a tag (`tag`: its tests are the tag's
// tests; `loose` = those in no group) or for tests picked by hand. `left_out`: steps a test leaves out
// in this plan only.
export interface SavedBatchTest { id: string; title: string | null; project?: string; helper?: boolean; gone?: boolean; untagged?: boolean; helpers?: { id: string; title: string }[]; /** It has a data list. */ data?: boolean; /** In a group: the dataset row of its own it runs with there, with the names. `gone`: deleted since. */ row?: OwnRow & { dataset: string | null; name: string | null; gone?: boolean } }
/** A row for one test at its place in a group, used instead of the row the group runs with. */
export interface OwnRow { datasetId: string; rowId: string }
/** What a batch plan is for: a tag, a story, every test of some projects, a Jira sprint or version, or tests picked by hand. */
export type PlanSelection = { kind: 'tag'; tag: string } | { kind: 'story'; story: string } | { kind: 'all' } | { kind: 'jira'; of: 'sprint' | 'version'; id: string; name: string | null; stories: string[]; readAt: string | null } | { kind: 'picked' };
export interface SavedBatch {
  id: string; name: string; tag: string | null; environment_id: string | null; environment_name: string | null; /** The deleted environment it ran in: it does not start until another one, or as recorded, is chosen. */ environment_gone?: string | null;
  selection: PlanSelection; project_ids: string[] | null; project_names: string[] | null;
  /** How it runs: the device (null = each test at its recorded size), the browsers, BrowserStack's by their id (null = Chrome), an AI summary of its batches. */
  device: string | null; engines: string[] | null; ai_analysis: boolean;
  lines: string[][]; tests: SavedBatchTest[][]; group_names: string[]; group_helpers: Record<string, 'once' | 'each'>[]; group_copies: PlanCopy[][]; /** By place, as `lines`. */ group_rows: (OwnRow | null)[][]; test_copies: Record<string, PlanCopy[]>; loose: SavedBatchTest[];
  left_out: Record<string, string[]>;
  last_batch_id: string | null; last_status: string | null;
  /** Set on a tab (the plan's copy for one environment): the main plan. `tabs`: the main plan first, then its tabs. */
  parent_id: string | null; tabs: PlanTab[];
}
export interface PlanTab { id: string; main: boolean; environment_id: string | null; environment_name: string | null; /** Tests with a row of their own in a group of this tab. */ own_rows?: string[] }
export type SavedBatchInput = { name?: string; environmentId?: string | null; lines?: string[][]; tag?: string | null; groupNames?: string[]; groupHelpers?: Record<string, 'once' | 'each'>[]; groupCopies?: PlanCopy[][]; groupRows?: (OwnRow | null)[][]; /** With `lines`: where each place stood before ([line, place]), null for a new one. */ from?: ([number, number] | null)[][]; /** The groups the change was made on: refused (GROUPS_CHANGED) when the plan has others now. */ seen?: { lines: string[][]; groupNames: string[] }; testCopies?: Record<string, PlanCopy[]>; leftOut?: Record<string, string[]>; scope?: { kind: 'all' } | { kind: 'story'; story: string }; jira?: { sprint?: string; version?: string }; projectIds?: string[] | null; device?: string | null; engines?: string[] | null; aiAnalysis?: boolean };
/** A copy of a group or a test in a batch plan: the same tests and steps, run once per row of its own data. */
export interface PlanCopy { name: string; datasetId: string; rowIds: string[] | null; environmentIds: string[] | null; /** Its group or test also runs once without data (said by any one of its datasets). */ alsoPlain?: boolean }
export const listSavedBatches = () => apiFetch<{ savedBatches: SavedBatch[] }>('/saved-batches');
export const fetchSavedBatch = (id: string) => apiFetch<{ savedBatch: SavedBatch }>(`/saved-batches/${id}`);
export const createSavedBatch = (b: SavedBatchInput) => apiFetch<{ savedBatch: SavedBatch }>('/saved-batches', { method: 'POST', body: JSON.stringify(b) });
export const updateSavedBatch = (id: string, b: SavedBatchInput) => apiFetch<{ savedBatch: SavedBatch }>(`/saved-batches/${id}`, { method: 'PUT', body: JSON.stringify(b) });
/** A tab for another environment: the same groups, with its own data, helper choices and settings (first those of the plan or tab it is made from). */
export const addPlanEnvironment = (id: string, environmentId: string) => apiFetch<{ savedBatch: SavedBatch }>(`/saved-batches/${id}/environments`, { method: 'POST', body: JSON.stringify({ environmentId }) });
export const deleteSavedBatch = (id: string) => apiFetch<{ ok: true }>(`/saved-batches/${id}`, { method: 'DELETE' });
/** A plan for a Jira sprint or version reads its stories again, as the person signed in. */
export const readJiraForPlan = (id: string) => apiFetch<{ savedBatch: SavedBatch }>(`/saved-batches/${id}/read-jira`, { method: 'POST', body: '{}' });
export const runSavedBatch = (id: string, jiraBugs?: { space: string; typeId: string; picture: boolean }) =>
  apiFetch<{ batchId: string; queued: string[]; skipped: { sessionId: string; reason: string }[]; status?: 'running' | 'failed'; failureReason?: string | null }>(
    '/runs/batch', { method: 'POST', body: JSON.stringify(startedHere({ savedBatch: id, ...(jiraBugs ? { jiraBugs } : {}) })) });
