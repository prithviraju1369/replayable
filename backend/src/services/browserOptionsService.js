// What a person may choose for a run in their own browser, before it starts, and the sites it will open:
// the dashboard's run window and the recorder's popup ask here, so both offer the same as a run in the
// cloud does. Names and addresses only, never a value.
import { query } from '../db/connection.js';
import { actionsForRun } from './includedTestsService.js';
import { chooseEnvironmentId, resolveRunLayers, NO_ENVIRONMENT } from './runVariables.js';
import { entryRows, listFor, offeredFor } from './testDataService.js';
import { rewriteBaseUrl, stepVariables, substituteVariables } from '../lib/variables.js';
import { cleanStart } from '../lib/cleanStart.js';
import { stepsVersion } from '../lib/stepsVersion.js';
import { editorCount } from '../middleware/entitlements.js';
import { EDITOR_ROLES } from '../lib/capabilities.js';
import { isOwnerOrAdmin, isSharedSecret, SOURCE } from '../lib/browserRunSecrets.js';

const MAX_ROWS = 200;
const isPrivate = (source) => isSharedSecret(source) || source === SOURCE.RECORDED;

/** The web addresses (scheme and host only) steps act on: their pages, an API step's own address and the
 * frames they are in. The recorder's src/replay/runHosts.js reads the same three places of the run it is given. */
export function runSites(actions) {
  const out = new Set();
  const add = (url) => { try { const u = new URL(String(url)); if (u.protocol === 'http:' || u.protocol === 'https:') out.add(u.origin); } catch { /* not an address */ } };
  const parsed = (v) => { if (typeof v !== 'string') return v; try { return JSON.parse(v); } catch { return null; } };
  for (const a of actions || []) {
    add(a.url);
    if (a.action_type === 'api-call') add(parsed(a.value)?.url);
    const chain = parsed(a.frame_chain);
    for (const hop of Array.isArray(chain) ? chain : []) add(hop?.url);
  }
  return [...out].sort();
}

/** Can anything but this one person change a test here: another editor (also one who has left or only
 * reads now), or a workspace key? The other keys and the connected assistants cannot edit steps (middleware/keyScope.js);
 * what a run learns of a step that came from code is asked about by the step itself (`learned`). A key never used changed nothing;
 * one switched off since may have (a leaked key is switched off because of what it did), so it still counts. */
export async function othersCanEdit(orgId) {
  if (!orgId || (await editorCount(orgId)) > 1) return true;
  const { rows } = await query(`SELECT 1 FROM api_keys WHERE org_id = $1 AND kind = 'org' AND last_used_at IS NOT NULL LIMIT 1`, [orgId]);
  if (rows.length) return true;
  const { rows: left } = await query(
    `SELECT 1 FROM audit_events WHERE org_id = $1 AND ((action = 'member.removed' AND details->>'role' = ANY($2))
        OR (action = 'member.role_changed' AND details->>'from' = ANY($2) AND NOT details->>'to' = ANY($2))) LIMIT 1`, [orgId, EDITOR_ROLES]);
  return left.length > 0;
}

/** `environmentId`: an id, 'none', or nothing (the test's default). `row`: a row id of `rows`, or nothing.
 * → { environments: [{ id, name }], environmentId (null = none), rows: [{ id, identifier, dataset, listed }],
 *     row: the one chosen, or the one suggested (null = no data: it runs once, as written), sites: [origin],
 *     clean: the site this browser can forget before the run (lib/cleanStart.js), or null,
 *     version: a mark of its steps (lib/stepsVersion.js), othersEdit: whether somebody or something else can change them }
 * `everyRow`: also the rows of the other environments, each with the ones it is for (`environmentIds`, null = all).
 * `listed`: a row of the test's own data; the others are of datasets that fit its steps. */
export async function browserOptions({ sessionId, environmentId = null, row = null, auth = null, orgId = null, everyRow = false }) {
  const { rows: [test] } = await query('SELECT default_environment_id FROM sessions WHERE id = $1', [sessionId]);
  if (!test) return null;
  const { rows: environments } = await query('SELECT id, name FROM environments WHERE org_id = COALESCE($1, default_org_id()) ORDER BY lower(name)', [orgId]);
  const known = (id) => (id && environments.some(e => e.id === id) ? id : null);
  const env = environmentId === NO_ENVIRONMENT ? null : known(chooseEnvironmentId(known(environmentId), test.default_environment_id));

  const { offered, inUse } = await offeredFor(sessionId);
  const here = (e) => everyRow || !e.environmentIds || (env && e.environmentIds.includes(env));
  const rows = [];
  for (const [entries, listed] of [[(await listFor(sessionId)) || [], true], [offered, false]]) {
    for (const e of entries.filter(here)) for (const r of await entryRows(e)) if (rows.length < MAX_ROWS) rows.push({ id: r.id, identifier: r.identifier, dataset: e.datasetName, datasetId: e.datasetId, listed, ...(everyRow ? { environmentIds: e.environmentIds || null } : {}) });
  }
  // The test's own data, when a step that runs uses it, as a run in the cloud would. Never one only offered.
  const suggested = rows.find(r => r.listed && inUse.includes(r.datasetId))?.id || null;
  const chosen = row === NO_ENVIRONMENT ? null : rows.find(r => r.id === row)?.id || suggested;

  // Where it goes with those choices. A value that cannot be read is the run's own refusal to give.
  const { actions, includedSessionIds } = await actionsForRun(sessionId);
  let steps = actions;
  try {
    const layers = await resolveRunLayers({ environmentId: env, sessionId, actions, datasetRowId: chosen, includedSessionIds });
    const all = stepVariables(layers.variables);
    // A private value in an address is only for who may start such a run (lib/browserRunSecrets.js), and
    // so is a BASE_URL kept secret: the others are told the addresses as recorded, and the run refuses them.
    const mayRead = (name) => isOwnerOrAdmin(auth) || !isPrivate(layers.sources?.[name]);
    const values = Object.fromEntries(Object.entries(all).filter(([name]) => mayRead(name)));
    steps = substituteVariables(mayRead('BASE_URL') ? rewriteBaseUrl(actions, layers.environmentVariables.BASE_URL).actions : actions, values);
  } catch { /* the addresses as written */ }
  const sites = runSites(steps);
  return { environments, environmentId: env, rows: rows.map(({ datasetId, ...r }) => r), row: chosen, sites, clean: cleanStart(steps, sites, process.env.DASHBOARD_URL),
    version: stepsVersion(actions), othersEdit: actions.some(a => a.code?.learned) || await othersCanEdit(orgId) };
}
