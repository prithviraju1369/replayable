// Environments and datasets: the calls and the small rules their pages share.
// The rules (variable names, the "Secret" default) are the backend's
// (backend/src/lib/variables.js); a backend test compares the patterns below with it.
import { apiFetch } from './api';
import { startedHere } from './desktop';

// ── Rules ───────────────────────────────────────────────────────────────────────────────
export const VARIABLE_KEY = /^[A-Z][A-Z0-9_]*$/;
const SECRET_SEGMENT = /^(PASS(WORD|WD|CODE|PHRASE)?|PWD|OTP|PIN|CARD(NUMBER|NO|NUM)?|CVV|CVC|SSN|(API)?KEY|SECRET|TOKEN)$/;

export function isValidKey(key: string): boolean { return key.length <= 100 && VARIABLE_KEY.test(key); }
// "my-key" → "MY_KEY": the fix offered for a name that is not valid.
export function normalizeKey(raw: string): string {
  let k = String(raw ?? '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (/^[0-9]/.test(k)) k = `VAR_${k}`;
  return k;
}
export function isTransportKey(key: string): boolean { return /^HEADER_/.test(key) || key === 'PROXY_URL'; }
// Keys only an environment may supply (they decide where a run goes and how it gets
// there): never a dataset column.
const ENVIRONMENT_ONLY = new Set<string>(['PROXY_URL', 'BASE_URL', 'BROWSER_LOCALE', 'BROWSER_TIMEZONE', 'BROWSER_LOCATION', 'BROWSER_ALLOW']);
export function isEnvironmentOnlyKey(key: string): boolean { return /^HEADER_/.test(key) || ENVIRONMENT_ONLY.has(key); }
// The default of the "Secret" checkbox, guessed from the name. The person decides.
export function guessSecret(key: string): boolean {
  const k = String(key ?? '').toUpperCase();
  if (isTransportKey(k)) return true;
  if (/_(URL|HOST|PATH|NAME)$/.test(k)) return false;
  return k.split('_').some(seg => SECRET_SEGMENT.test(seg));
}
// What to tell someone about a name they typed: null when it is fine.
export function keyProblem(raw: string): { message: string; suggestion: string | null } | null {
  const key = raw.trim();
  if (!key) return { message: 'A name is required', suggestion: null };
  if (isValidKey(key)) return null;
  const fixed = normalizeKey(key);
  const suggestion = fixed && isValidKey(fixed) ? fixed : null;
  // What is allowed, said next to the field as it is typed; a first character that is no letter is the one other slip.
  return { message: /^[A-Z]/i.test(key) ? 'Use capital letters, digits and _ only, for example LOGIN_EMAIL' : 'Start the name with a letter, then capital letters, digits and _ only, for example LOGIN_EMAIL', suggestion };
}
// A name as it is typed: "base url" becomes BASE_URL while the person types, so the usual
// slips (small letters, a space, a hyphen) never show as a mistake.
export function typedKey(raw: string): string { return String(raw ?? '').toUpperCase().replace(/[\s-]+/g, '_'); }

// The website address of an environment (BASE_URL) as it should be stored, or null when the
// text is not an address. The same function as the backend's (lib/variables.js): the server
// refuses what this refuses.
export const WEB_ADDRESS_EXAMPLE = 'Enter a web address, like https://staging.example.com';
export function cleanWebAddress(raw: string): string | null {
  const text = String(raw ?? '').trim();
  if (!text || /\s/.test(text)) return null;
  const hasScheme = /^https?:\/\//i.test(text);
  if (!hasScheme && /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return null;
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?([/?#]|$)/i.test(text);
  const full = hasScheme ? text : `${local ? 'http' : 'https'}://${text}`;
  let host;
  try { const u = new URL(full); if (!/^https?:$/.test(u.protocol)) return null; host = u.hostname; } catch { return null; }
  if (!host) return null;
  if (!hasScheme && !local && !/^[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]|$)/i.test(text)) return null;
  return full;
}

// Settings an environment keeps as ordinary variables but the page shows as real fields.
export const ADVANCED_KEYS = ['PROXY_URL', 'BROWSER_LOCALE', 'BROWSER_TIMEZONE', 'BROWSER_LOCATION', 'BROWSER_ALLOW'] as const;

// ── Environments ────────────────────────────────────────────────────────────────────────
export interface EnvVariable {
  /** a secret: whether a value is stored (an imported one has none yet) */
  secret_set?: boolean;
  id?: string;
  key: string;
  value: string | null;          // null for a secret: the API never returns it
  is_secret: boolean;
  updated_at?: string | null;
  updated_by?: string | null;
  updated_by_name?: string | null;
}
export interface EnvUsage { defaultTests: number; batches: number; runs: number }

export const listEnvironments = () => apiFetch<{ environments: { id: string; name: string; created_at: string }[]; canManage?: boolean }>('/environments');
export const listEnvVariables = (envId: string) => apiFetch<{ variables: EnvVariable[]; canManage?: boolean }>(`/environments/${envId}/variables`);
export const saveEnvVariable = (envId: string, key: string, value: string, isSecret?: boolean) =>
  apiFetch<{ variable: EnvVariable; existed?: boolean }>(`/environments/${envId}/variables/${encodeURIComponent(key)}`, { method: 'PUT', body: JSON.stringify({ value, ...(typeof isSecret === 'boolean' ? { isSecret } : {}) }) });
export const patchEnvVariable = (envId: string, key: string, change: { key?: string; isSecret?: true }) =>
  apiFetch<{ variable: EnvVariable }>(`/environments/${envId}/variables/${encodeURIComponent(key)}`, { method: 'PATCH', body: JSON.stringify(change) });
export const removeEnvVariable = (envId: string, key: string) =>
  apiFetch(`/environments/${envId}/variables/${encodeURIComponent(key)}`, { method: 'DELETE' });
export const renameEnvironment = (envId: string, name: string) =>
  apiFetch<{ environment: { id: string; name: string; created_at: string } }>(`/environments/${envId}`, { method: 'PATCH', body: JSON.stringify({ name }) });
export const duplicateEnvironment = (envId: string, name: string) =>
  apiFetch<{ environment: { id: string; name: string; created_at: string } }>(`/environments/${envId}/duplicate`, { method: 'POST', body: JSON.stringify({ name }) });
export const environmentUsage = (envId: string) => apiFetch<{ usage: EnvUsage }>(`/environments/${envId}/usage`);

// ── Datasets ────────────────────────────────────────────────────────────────────────────
export interface DatasetColumn { name: string; secret: boolean }
export interface DatasetInfo { id: string; name: string; created_at: string; columns: DatasetColumn[]; row_count: number; test_count: number; run_count: number }
export interface DatasetRowData {
  id: string;
  identifier: string;
  values: Record<string, string>;   // readable columns, IDENTIFIER included
  secret_set: string[];             // secret columns that hold a value (never the value)
  test_count: number;
  run_count: number;
  created_at: string;
}

export const listDatasets = () => apiFetch<{ datasets: DatasetInfo[] }>('/datasets');
export const listDatasetRows = (datasetId: string) => apiFetch<{ rows: DatasetRowData[]; columns: DatasetColumn[] }>(`/datasets/${datasetId}/rows`);
export const saveDatasetColumns = (datasetId: string, columns: DatasetColumn[]) =>
  apiFetch<{ columns: DatasetColumn[] }>(`/datasets/${datasetId}/columns`, { method: 'PUT', body: JSON.stringify({ columns }) });
export const addDatasetRowValues = (datasetId: string, identifier: string, values: Record<string, string>) =>
  apiFetch<{ row: DatasetRowData }>(`/datasets/${datasetId}/rows`, { method: 'POST', body: JSON.stringify({ identifier, values }) });
export const updateDatasetRow = (datasetId: string, rowId: string, change: { identifier?: string; values?: Record<string, string | null> }) =>
  apiFetch<{ row: DatasetRowData }>(`/datasets/${datasetId}/rows/${rowId}`, { method: 'PATCH', body: JSON.stringify(change) });
export const importDatasetCsv = (datasetId: string, csv: string, hasHeader?: boolean) =>
  apiFetch<{ rows: DatasetRowData[]; columns: DatasetColumn[]; skipped: number; addedColumns: DatasetColumn[]; imported: number }>(`/datasets/${datasetId}/rows/import`, { method: 'POST', body: JSON.stringify({ csv, ...(typeof hasHeader === 'boolean' ? { hasHeader } : {}) }) });

// Run ONE test once per row: one run per row, shown together on the matrix page.
// `matrixId` with one row runs that row's column of an existing comparison again (no datasetId needed).
export const runDataset = (sessionId: string, body: { datasetId?: string; matrixId?: string; rowIds?: string[]; environmentId?: string; execution?: 'auto' | 'local' | 'hosted'; device?: string }) =>
  apiFetch<{ matrixId: string; runs: { id: string; label: string }[] }>(`/sessions/${sessionId}/run-dataset`, { method: 'POST', body: JSON.stringify(startedHere(body)) });

// "No environment" said on purpose: the test's default environment is not used either.
export const NO_ENVIRONMENT = 'none';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
// What deleting something made from a dataset leaves behind, for the confirmation text.
export function madeFromSentence(tests: number, runs: number): string | null {
  const parts = [];
  if (tests > 0) parts.push(plural(tests, 'test was', 'tests were') + ' copied from it');
  if (runs > 0) parts.push(plural(runs, 'run', 'runs') + ' used it');
  if (parts.length === 0) return null;
  return `${parts.join(' and ')}. They stay, but lose their values from here: the copied tests will need their variables from an environment.`;
}
