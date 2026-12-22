// What the run dialog needs to know about "This browser" for one test and one caller,
// without a value or a name leaving the backend: for which environments the server would
// refuse (lib/browserRunSecrets.js). The run route remains the authority; this reads only
// names and "is secret" flags, never decrypts, and applies the same layering.
import { query } from '../db/connection.js';
import { scopeVariables } from './runService.js';
import { rowVariables, rowSecretNames } from './datasetService.js';
import { isEnvironmentOnlyKey, isTransportKey, rewriteBaseUrl } from '../lib/variables.js';
import { layerSources, namesCarried, refusalReason, isOwnerOrAdmin, REFUSAL_TEXT } from '../lib/browserRunSecrets.js';

const NONE = { none: null, environments: {} };

// → { refused: { none: reason|null, environments: { [environmentId]: reason } }, messages }
// `none` is a run without an environment; only environments that would be refused are listed.
export async function browserRunAccess({ sessionId, actions = [], auth, orgId }) {
  if (isOwnerOrAdmin(auth)) return { refused: NONE, messages: REFUSAL_TEXT };
  const { rows: [session] } = await query('SELECT created_by, secrets_encrypted, dataset_row_id FROM sessions WHERE id = $1', [sessionId]);
  if (!session) return { refused: NONE, messages: REFUSAL_TEXT };
  // Every name a step mentions (scopeVariables keeps the names it is given that are used).
  const mentioned = (names) => Object.keys(scopeVariables(actions, Object.fromEntries(names.map(n => [n, true]))));

  const recordedNames = Object.keys(session.secrets_encrypted || {}).filter(n => !isEnvironmentOnlyKey(n));
  let rowNames = [], rowSecrets = [];
  if (session.dataset_row_id) {
    const { rows: [row] } = await query('SELECT identifier, username, password_encrypted, extra_data FROM dataset_rows WHERE id = $1', [session.dataset_row_id]);
    // Which columns have a value, without decrypting any: a stored secret counts as a value.
    rowNames = Object.keys(rowVariables(row, { decryptFn: () => 'x' }));
    rowSecrets = rowSecretNames(row);
  }
  const { rows: vars } = await query(
    `SELECT v.environment_id, v.key, v.is_secret FROM environment_variables v
       JOIN environments e ON e.id = v.environment_id
      WHERE e.org_id = COALESCE($1, default_org_id())`, [orgId ?? null]);
  const byEnvironment = new Map();
  for (const v of vars) {
    if (isTransportKey(v.key)) continue; // never put into a step
    if (!byEnvironment.has(v.environment_id)) byEnvironment.set(v.environment_id, []);
    byEnvironment.get(v.environment_id).push({ key: v.key, secret: v.is_secret });
  }
  // Whether a BASE_URL would move the steps to another address, tried with one that is nobody's: the value
  // itself is not read here. (Set to the very address of the recording it moves nothing; the run knows.)
  const moves = rewriteBaseUrl(actions, 'https://moved.invalid');
  const reasonFor = (environment) => {
    const sources = layerSources({ recordedNames, environment, rowNames, rowSecretNames: rowSecrets });
    return refusalReason({ sources, names: namesCarried(mentioned(Object.keys(sources)), sources.BASE_URL ? moves : null), auth, createdBy: session.created_by });
  };
  const refused = { none: reasonFor(null), environments: {} };
  // An environment that defines nothing a step uses behaves like no environment at all.
  const { rows: all } = await query('SELECT id FROM environments WHERE org_id = COALESCE($1, default_org_id())', [orgId ?? null]);
  for (const { id } of all) {
    const reason = reasonFor(byEnvironment.get(id) || []);
    if (reason) refused.environments[id] = reason;
  }
  return { refused, messages: REFUSAL_TEXT };
}
