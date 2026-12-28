// The variables a run is sent out with: the environment's, then the session's dataset row
// on top (IDENTIFIER / USERNAME / PASSWORD win). Single runs and batches both come through
// here so a session cannot get different data depending on how it was started, and a
// failure is the caller's to report: a run that silently typed '' for a password, or went
// out without its environment, tests the wrong thing and still looks like a result.
import { openedAddress } from '../lib/openedAddress.js';
import { query } from '../db/connection.js';
import * as environmentService from './environmentService.js';
import * as datasetService from './datasetService.js';
import * as sessionSecrets from './sessionSecrets.js';
import { scopeVariables } from './runService.js';
import { layerSources, SOURCE, isSharedSecret } from '../lib/browserRunSecrets.js';
import { variablesWrittenWrong, rewriteBaseUrl, stepVariables, substituteVariables, unresolvedVariables, isTransportKey, withoutEnvironmentOnly, referencedNames, rememberedByStep, rememberedForSure, stepsThatRun } from '../lib/variables.js';
import { generateValues, namesToMake, madeUpProblem, madeForReader, runTimezone, isGeneratedName } from '../lib/generatedValues.js';
import { NAME_RULE, KINDS, SECRET_KINDS, makeValue, newRunId, namesInTemplate, fillTemplate, isReservedForRuns } from '../lib/placeholderFormat.js';
import { cycleProblem, takeCounter } from './dynamicPlaceholderService.js';
import { notOpenable } from '../lib/openableAddress.js';
import { secretConditionRefusal } from '../lib/stepBlocks.js';

export const deps = {
  query: (...a) => query(...a),
  resolveEnvironment: (...a) => environmentService.resolveVariablesDetailed(...a),
  resolveDatasetRow: (...a) => datasetService.resolveDatasetRowVariables(...a),
  resolveSessionSecrets: (...a) => sessionSecrets.resolveSecrets(...a),
  datasetRowSecretNames: (...a) => datasetService.datasetRowSecretNames(...a),
  // The dynamic placeholders of the test's workspace among `names` (dynamic_placeholders, migration 133).
  placeholdersFor: async (sessionId, names) => (await deps.query(
    `SELECT dp.id, dp.name, dp.kind, dp.config, dp.next_value FROM dynamic_placeholders dp
       JOIN projects p ON p.org_id = dp.org_id JOIN sessions s ON s.project_id = p.id
      WHERE s.id = $1 AND dp.name = ANY($2::text[])`, [sessionId, names])).rows,
  // The number a run takes from a counter (one UPDATE … RETURNING; migration 134).
  takeCounter: (...a) => takeCounter(...a),
};

function unresolved(message) {
  return Object.assign(new Error(message), { code: 'VARIABLES_UNRESOLVED', status: 422 });
}

// A secret that cannot be decrypted only matters when this run would have used it: a step
// references it, or it is sent with every request (HEADER_*, PROXY_URL).
export function undecryptableInUse(actions, failedKeys = []) {
  if (!failedKeys.length) return [];
  const referenced = scopeVariables(actions, Object.fromEntries(failedKeys.map(k => [k, true])));
  return failedKeys.filter(k => /^HEADER_/.test(k) || k === 'PROXY_URL' || Object.prototype.hasOwnProperty.call(referenced, k));
}

// "No environment" as a caller says it on purpose (the run dialog's empty choice): the
// test's default environment is NOT used then. Anything else falls back to the default.
export const NO_ENVIRONMENT = 'none';
export function chooseEnvironmentId(requested, sessionDefault = null) {
  if (requested === NO_ENVIRONMENT) return null;
  return requested || sessionDefault || null;
}

const stepList = (steps) => `${steps.length === 1 ? 'step' : 'steps'} ${steps.join(', ')}`;
// The sentence for placeholders nothing defines. It blames the environment only when one
// was used, and says where a value can come from. A name meant as a value the run makes up
// and written slightly wrong ({{RANDOM_NUMBER_10_TO_1}}) is told what is wrong with it instead.
export function unresolvedMessage(missing, { environmentUsed = false } = {}) {
  const parts = [];
  for (const m of missing) {
    const problem = madeUpProblem(m.name);
    if (problem) parts.push(`${m.name} (${stepList(m.steps)}) is written wrong: ${problem}.`);
  }
  missing = missing.filter(m => !madeUpProblem(m.name));
  const transport = missing.filter(m => isTransportKey(m.name));
  const plain = missing.filter(m => !isTransportKey(m.name));
  if (plain.length) {
    const names = plain.map(m => `${m.name} (${stepList(m.steps)})`).join(', ');
    parts.push(`${plain.length === 1 ? 'The variable' : 'These variables'} ${names} ${plain.length === 1 ? 'has' : 'have'} no value for this run. ${environmentUsed
      ? 'Add a value on the environment this run uses, on the dataset row, or as a recorded secret on the test.'
      : 'No environment was used: choose an environment that defines a value, add one as a recorded secret on the test, or let an earlier step remember it.'}`);
  }
  if (transport.length) {
    parts.push(`${transport.map(m => `${m.name} (${stepList(m.steps)})`).join(', ')} ${transport.length === 1 ? 'is a request header or proxy setting' : 'are request header or proxy settings'}: sent with the run's requests, never put into a step. Remove the placeholder from the step.`);
  }
  return parts.join(' ');
}

// {{USERNAME}) and {{{{DAY}}}} are no variable to a run: it would type those letters, or look for
// them, and may even pass. Refused when the name is one this run knows (a page whose own text is
// tested may be given "{{FIRST_NAME" on purpose); braces written twice are never meant.
async function wronglyWritten(actions, variables, sessionId) {
  const found = variablesWrittenWrong(actions);
  if (!found.length) return found;
  const remembered = new Set((actions || []).flatMap(a => rememberedByStep(a)));
  const unsure = found.filter(w => !w.doubled && !Object.prototype.hasOwnProperty.call(variables, w.name) && !remembered.has(w.name) && !isGeneratedName(w.name));
  const own = new Set(unsure.length && sessionId ? ((await deps.placeholdersFor(sessionId, [...new Set(unsure.map(w => w.name))])) || []).map(r => r.name) : []);
  return found.filter(w => !unsure.includes(w) || own.has(w.name));
}
const wrongMessage = (wrong) => wrong.slice(0, 5).map(w => `Step ${w.step} has a variable that is not written right: ${w.text}. Write it as {{${w.name}}}.`).join(' ');

// Everything a run needs before it is dispatched, for single runs, batches, browser runs
// and dataset runs alike: the variables (all layers), the step addresses moved to the
// environment's BASE_URL, and a refusal naming every placeholder that no layer defines
// (422 VARIABLES_UNRESOLVED with `variables: [{ name, steps }]`) instead of a run that
// fails halfway.
//   environmentVariables  the ENVIRONMENT's own variables and nothing else: request headers,
//                         the proxy, browser settings and BASE_URL are read from these ONLY.
//                         Only an owner or admin can change an environment; a dataset row
//                         or a recorded secret must never be able to supply them.
//   variables             every layer merged (recorded secrets, environment, dataset row)
//   stepVariables         the merged ones without HEADER_* / PROXY_URL: what a step may use
//   actions               the steps to dispatch (addresses rewritten when BASE_URL is defined)
//   sources               name → where its value comes from (lib/browserRunSecrets.js SOURCE):
//                         what decides who may start this run in their own browser
//   made                  what the run page may say of the values the run made up for itself
//                         (lib/generatedValues.js madeForReader; null when it made none): kept on
//                         the run (runs.made) by whoever creates it
// A run's steps are one flat list: another test's steps stand in place of the step that names it, and a
// repeated block's steps come once per round. A message names the steps as the test's own page numbers them.
async function ownNumbers(actions, sessionId) {
  const { rows } = await deps.query('SELECT id, sequence FROM actions WHERE session_id = $1', [sessionId]);
  const own = new Map(rows.filter(r => r.id).map(r => [String(r.id), Number(r.sequence)]));
  const at = new Map((actions || []).map(a => [Number(a.sequence), own.get(String(a.id)) ?? (Number(a.from_test?.at) || Number(a.sequence))]));
  return (n) => at.get(Number(n)) ?? n;
}
// `browserTimezone`: for a run in the person's own browser, the time zone that browser says it is in
// (the recorder sends it with the request). The days the run makes up ({{TODAY}}) are that zone's.
// A run that is prepared here is sent out: it takes the next number of each counter it uses, and only
// once nothing refuses it (a refused run used up a number: found 2026-12-28). `checkOnly`: the caller has
// refusals of its own to make first; it takes no number, and when the answer says `counters` the caller
// prepares again without it. Anything else that reads a run's values (resolveRunLayers alone) takes none.
export async function prepareRun({ checkOnly = false, ...args }) {
  const checked = await prepare(args, false);
  return checkOnly || !checked.counters ? checked : prepare(args, true);
}
async function prepare({ environmentId = null, sessionId, actions = [], datasetRowId = null, includedSessionIds = [], browserTimezone = null }, takeCounters) {
  const { variables, environmentVariables, sources, recordedIn, generated, placeholderNames, secretNames, templateUses, counters } = await resolveRunLayers({ environmentId, sessionId, actions, datasetRowId, includedSessionIds, browserTimezone, takeCounters });
  let rewritten;
  try { rewritten = rewriteBaseUrl(actions, environmentVariables.BASE_URL); }
  catch (err) {
    // The message quotes the value, which is not to be read when it is kept secret.
    const message = isSharedSecret(sources.BASE_URL) ? 'BASE_URL is not a full web address. It must look like https://staging.example-shop.com.' : err.message;
    throw Object.assign(new Error(message), { code: 'BASE_URL_INVALID', status: 422 });
  }
  // An "only if" that decides by a secret of this run would tell something of it by whether its
  // steps ran: refused, whatever the secret is called (lib/stepBlocks.js).
  const secretCondition = secretConditionRefusal(rewritten.actions, sources);
  if (secretCondition) throw secretCondition;
  const forSteps = stepVariables(variables);
  for (const name of rememberedForSure(rewritten.actions)) delete forSteps[name];
  // What a step that is turned off says is not looked at: the run leaves it out.
  const live = stepsThatRun(rewritten.actions);
  const found = await wronglyWritten(live, forSteps, sessionId);
  if (found.length) {
    const numbers = await ownNumbers(rewritten.actions, sessionId), wrong = found.map(w => ({ ...w, step: numbers(w.step) }));
    throw Object.assign(unresolved(wrongMessage(wrong)), { variables: wrong.map(w => ({ name: w.name, steps: [w.step] })) });
  }
  const unknown = unresolvedVariables(rewritten.actions, forSteps);
  if (unknown.length) {
    const numbers = await ownNumbers(rewritten.actions, sessionId), missing = unknown.map(m => ({ ...m, steps: [...new Set(m.steps.map(numbers))] }));
    throw Object.assign(unresolved(unresolvedMessage(missing, { environmentUsed: !!environmentId })), { variables: missing });
  }
  // A step that would open something other than a web page (a file of the computer the run
  // is on) is refused before any computer is sent it, whatever version its app is.
  for (const a of substituteVariables(live, forSteps)) {
    const opened = openedAddress(a);
    const refused = opened ? notOpenable(opened) : null;
    if (refused) throw Object.assign(new Error(`Step ${(await ownNumbers(rewritten.actions, sessionId))(a.sequence)} cannot be opened. ${refused}.`), { code: 'ADDRESS_NOT_ALLOWED', status: 422 });
  }
  // Only what the run really carries: the values its steps are sent with (scopeVariables, as the
  // job and a run in the person's own browser get them), not a name only the code's own way of
  // clicking holds.
  const sent = scopeVariables(rewritten.actions, forSteps);
  const madeHere = Object.fromEntries(Object.entries(generated || {}).filter(([name]) => Object.prototype.hasOwnProperty.call(sent, name) && sent[name] === generated[name]));
  const made = hidePrivate(madeForReader(rewritten.actions, madeHere, sources, { also: placeholderNames }), { secretNames, templateUses, sources });
  return { variables, environmentVariables, sources, recordedIn, made, counters, stepVariables: forSteps, actions: rewritten.actions, baseUrl: { from: rewritten.from, to: rewritten.to, rewritten: rewritten.rewritten } };
}

// `datasetRowId` is the row of THIS run ("run once per row"); without it the session's own
// row is used (a copy made for one row).
export async function resolveRunVariables(args) {
  return (await resolveRunLayers(args)).variables;
}

// `includedSessionIds`: the tests this one uses (lib/includedTests.js). What THEIR
// recordings typed into secret fields is needed by their steps, so it is in the run too,
// below everything else: the test's own recorded value of the same name wins over it.
export async function resolveRunLayers({ environmentId = null, sessionId, actions = [], datasetRowId: runRowId = null, includedSessionIds = [], browserTimezone = null, takeCounters = false }) {
  // Lowest priority: what the recording itself typed into secret fields. An environment
  // variable or a dataset row of the same name (PASSWORD) replaces it.
  let variables = {};
  const recordedIn = {};     // name → the test (one this test uses) whose recording the value is from
  if (sessionId) {
    const recorded = await deps.resolveSessionSecrets(sessionId);
    const broken = undecryptableInUse(actions, recorded.failed);
    if (broken.length) throw unresolved(`The recorded ${broken.length === 1 ? 'secret' : 'secrets'} ${broken.join(', ')} could not be decrypted. Enter ${broken.length === 1 ? 'it' : 'them'} again on the session page, or define ${broken.length === 1 ? 'it' : 'them'} on the environment.`);
    // Never a routing or transport key: only the environment supplies those.
    variables = withoutEnvironmentOnly(recorded.values);
    const failedToo = [];
    for (const otherId of includedSessionIds || []) {
      if (!otherId || otherId === sessionId) continue;
      const theirs = await deps.resolveSessionSecrets(otherId);
      // Whose recording a value is from, by name: a browser run that would carry it is for
      // the person who recorded THAT test (lib/browserRunSecrets.js), not for whoever made
      // a test that uses it.
      for (const name of Object.keys(withoutEnvironmentOnly(theirs.values))) if (!Object.prototype.hasOwnProperty.call(variables, name)) recordedIn[name] = otherId;
      variables = { ...withoutEnvironmentOnly(theirs.values), ...variables };
      failedToo.push(...(theirs.failed || []).filter(name => !Object.prototype.hasOwnProperty.call(variables, name)));
    }
    const brokenToo = undecryptableInUse(actions, failedToo);
    if (brokenToo.length) throw unresolved(`The recorded ${brokenToo.length === 1 ? 'secret' : 'secrets'} ${brokenToo.join(', ')} of a test this one uses could not be decrypted. Enter ${brokenToo.length === 1 ? 'it' : 'them'} again on that test's page, or define ${brokenToo.length === 1 ? 'it' : 'them'} in an environment.`);
  }
  const recordedOnly = variables;
  variables = {};
  let environmentVariables = {};
  let environmentKeys = null;
  if (environmentId) {
    let detailed;
    try { detailed = await deps.resolveEnvironment(environmentId); }
    catch (err) { throw unresolved(`Could not read the environment's variables: ${err.message}`); }
    const broken = undecryptableInUse(actions, detailed.undecryptable);
    if (broken.length) {
      throw unresolved(`${broken.length === 1 ? 'Secret variable' : 'Secret variables'} ${broken.join(', ')} could not be decrypted. Enter ${broken.length === 1 ? 'its value' : 'their values'} again on the environment page.`);
    }
    variables = detailed.variables;
    environmentVariables = { ...detailed.variables };
    const secret = new Set(detailed.secretKeys || []);
    environmentKeys = Object.keys(detailed.variables).map(key => ({ key, secret: secret.has(key) }));
  }
  // A test brought over from code reads the file's settings from the environment of its import
  // (services/codeImportService.js). Run in another environment (a batch on "Staging"), the names
  // that one does not have still come from there; never a key that decides where or how a run goes
  // (BASE_URL, headers, the proxy, browser settings): those are the chosen environment's alone.
  if (sessionId) {
    const { rows: [own] } = await deps.query(
      `SELECT ci.environment_id FROM sessions s JOIN code_imports ci ON ci.id = s.code_import_id
        WHERE s.id = $1 AND ci.environment_id IS NOT NULL AND ci.environment_id IS DISTINCT FROM $2::uuid`, [sessionId, environmentId || null]).catch(() => ({ rows: [] }));
    if (own?.environment_id) {
      let theirs = null;
      try { theirs = await deps.resolveEnvironment(own.environment_id); } catch { theirs = null; }
      const below = withoutEnvironmentOnly(theirs?.variables || {});
      const secret = new Set(theirs?.secretKeys || []);
      const added = Object.keys(below).filter(k => !Object.prototype.hasOwnProperty.call(variables, k) && !(theirs?.undecryptable || []).includes(k));
      variables = { ...Object.fromEntries(added.map(k => [k, below[k]])), ...variables };
      environmentKeys = [...(environmentKeys || []), ...added.map(key => ({ key, secret: secret.has(key) }))];
    }
  }
  variables = { ...recordedOnly, ...variables };
  let datasetRowId = runRowId;
  if (!datasetRowId) {
    const { rows } = await deps.query('SELECT dataset_row_id FROM sessions WHERE id = $1', [sessionId]);
    datasetRowId = rows[0]?.dataset_row_id;
  }
  const rowNames = [];
  let rowSecretNames = [];
  if (datasetRowId) {
    let fromRow;
    try { fromRow = await deps.resolveDatasetRow(datasetRowId); rowSecretNames = await deps.datasetRowSecretNames(datasetRowId); }
    catch (err) { throw unresolved(`Could not read this session's dataset row (IDENTIFIER / USERNAME / PASSWORD): ${err.message}`); }
    // A column the row leaves empty is not a value: it must not replace the environment's
    // or the recorded one with '' (a row without a password used to type an empty password).
    // And a row never supplies a routing or transport key (HEADER_*, PROXY_URL, BASE_URL,
    // BROWSER_LOCALE, BROWSER_TIMEZONE): a member who can edit a dataset must not be able
    // to add request headers, a proxy or another host to a run.
    for (const [k, v] of Object.entries(withoutEnvironmentOnly(fromRow || {}))) if (v !== '' && v != null) { variables[k] = v; rowNames.push(k); }
  }
  // Lowest of all: the values a run makes up for itself ({{UNIQUE_EMAIL}}, {{TODAY}}; lib/
  // generatedValues.js), only for the names the steps use and nothing above defines (and never
  // for a name with its limits in it that a step remembers: namesToMake). Its days are the days
  // where the run's browser is: a person's own browser is in the zone it says it is in, whatever
  // the environment sets for the browsers Replayable starts (runTimezone).
  const timezone = runTimezone({ own: browserTimezone, environment: environmentVariables.BROWSER_TIMEZONE });
  // One id for the whole run: UNIQUE_TEXT, UNIQUE_EMAIL and a placeholder's new email address belong together.
  const id = newRunId();
  // Between the two: the workspace's own dynamic placeholders ({{CHECK_IN}}; lib/placeholderFormat.js),
  // for the names the steps use that nothing above defines, made once for the run like the values
  // below. A name a step remembers is the step's (as namesToMake). The placeholder's own time zone
  // wins over the run's. A template's names are filled after everything else (workspaceValues).
  const ws = await workspaceValues({ sessionId, actions, defined: variables, timezone, id, emailBase: variables.UNIQUE_EMAIL_BASE, takeCounters });
  const generated = { ...ws.values, ...ws.builtins };
  variables = { ...generated, ...variables };
  const sources = layerSources({ recordedNames: Object.keys(recordedOnly), environment: environmentKeys, rowNames, rowSecretNames });
  // A template carries the values in it, so it is as private as the most private of them (who may
  // start a run of it in their own browser: lib/browserRunSecrets.js).
  for (const [name, used] of Object.entries(ws.templateUses)) {
    const from = [...used].map(n => sources[n]).filter(Boolean);
    const shared = from.find(s => s === SOURCE.ENVIRONMENT_SECRET || s === SOURCE.DATASET_SECRET);
    if (shared) { sources[name] = shared; continue; }
    if (!from.includes(SOURCE.RECORDED)) continue;
    const recorders = new Set([...used].filter(n => sources[n] === SOURCE.RECORDED).map(n => recordedIn[n] ?? null));
    // Recorded on more than one test: nobody recorded all of it, so it is for owners and admins.
    if (recorders.size > 1) { sources[name] = SOURCE.ENVIRONMENT_SECRET; continue; }
    sources[name] = SOURCE.RECORDED;
    const [other] = recorders;
    if (other) recordedIn[name] = other;
  }
  return { variables, environmentVariables, sources, recordedIn, generated, placeholderNames: Object.keys(ws.values), secretNames: ws.secret, templateUses: ws.templateUses, counters: ws.counters };
}

const PRIVATE_SOURCES = new Set([SOURCE.ENVIRONMENT_SECRET, SOURCE.DATASET_SECRET, SOURCE.RECORDED]);
/** Is a value of this source private (a secret of an environment or dataset, or one typed while recording)? */
export const isPrivateSource = (source) => PRIVATE_SOURCES.has(source);
// What the run page may say of the run's values, with a password placeholder and a template that holds
// anything private hidden ('secret'), and what a hidden template is made of hidden with it.
export function hidePrivate(made, { secretNames = [], templateUses = {}, sources = {} } = {}) {
  if (!made) return made;
  const shown = { ...(made.shown || {}) }, hidden = { ...(made.hidden || {}) };
  const hide = (n) => { if (has(shown, n)) { delete shown[n]; hidden[n] = 'secret'; } };
  for (const n of secretNames) hide(n);
  const isPrivate = (n) => secretNames.includes(n) || PRIVATE_SOURCES.has(sources[n]) || has(hidden, n);
  for (const [t, used] of Object.entries(templateUses)) if ([...used].some(isPrivate)) hide(t);
  for (const [t, used] of Object.entries(templateUses)) if (has(hidden, t)) for (const n of used) hide(n);
  return { shown, hidden };
}

const has = (o, k) => Object.prototype.hasOwnProperty.call(o || {}, k);
// { NAME: value } for the workspace's placeholders the steps use and nothing defines.
export async function placeholderValues(args) {
  return (await workspaceValues(args)).values;
}

const TEMPLATE_DEPTH = 10;
const stepsWord = (steps) => (steps.length ? ` (${stepList(steps)})` : '');
/**
 * The workspace's placeholders a run needs, made for it: those the steps use that nothing defines, and
 * those the templates among them use in turn. Then the values every run makes that the steps or the
 * templates use (made once, so a template and a step get the same RANDOM_NUMBER_1_TO_28), and last the
 * templates, filled from the run's own variables first, then the placeholders, then the built-in values.
 *   takeCounters   a counter's number is taken (the run is going out); otherwise its next one is read
 * Answers { values, builtins, secret: [names of SECRET_KINDS], templateUses: { TEMPLATE: Set of every
 * name it uses, through other templates too } }. A template that uses a name with no value, a name a
 * step remembers, or (by itself or through others) itself is refused (422 VARIABLES_UNRESOLVED).
 */
export async function workspaceValues({ sessionId, actions = [], defined = {}, timezone = null, id = null, now = new Date(), emailBase = null, takeCounters = false }) {
  const remembered = new Set((actions || []).flatMap(a => rememberedByStep(a)));
  const usable = (n) => NAME_RULE.test(n) && !has(defined, n) && !remembered.has(n);
  const rows = new Map();
  if (sessionId) {
    let ask = referencedNames(stepsThatRun(actions)).filter(usable);
    const asked = new Set();
    for (let round = 0; ask.length && round <= TEMPLATE_DEPTH; round++) {
      for (const n of ask) asked.add(n);
      for (const r of (await deps.placeholdersFor(sessionId, ask)) || []) {
        if (typeof r?.name !== 'string' || !ask.includes(r.name) || !KINDS.includes(r.kind)) continue;
        rows.set(r.name, r);
      }
      ask = [...new Set([...rows.values()].filter(r => r.kind === 'template').flatMap(r => namesInTemplate(r.config?.text)))].filter(n => usable(n) && !asked.has(n));
    }
  }
  const templates = [...rows.values()].filter(r => r.kind === 'template');
  const loop = cycleProblem(templates);
  if (loop) throw unresolved(loop);

  const values = {}, secret = [];
  for (const r of rows.values()) {
    if (r.kind === 'template') continue;
    let counter = null;
    if (r.kind === 'counter') counter = takeCounters && r.id ? await deps.takeCounter(r.id) : (r.next_value ?? null);
    values[r.name] = makeValue(r.kind, r.config, { timezone, id, now, counter });
    if (SECRET_KINDS.includes(r.kind)) secret.push(r.name);
  }
  const placeholderNames = { ...values, ...Object.fromEntries(templates.map(t => [t.name, ''])) };
  const forTemplates = templates.flatMap(t => namesInTemplate(t.config?.text)).filter(n => !has(defined, n) && !rows.has(n) && !remembered.has(n) && isGeneratedName(n));
  const builtins = generateValues([...new Set([...namesToMake(actions, { ...defined, ...placeholderNames }), ...forTemplates])], { timezone, emailBase, id, now });

  // Which steps each template is used by, through other templates too (for the refusal's words).
  const byStep = new Map(unresolvedVariables(actions, {}).map(m => [m.name, m.steps]));
  const uses = new Map(templates.map(t => [t.name, namesInTemplate(t.config?.text)]));
  const reach = (name, seen = new Set()) => {
    for (const n of uses.get(name) || []) if (!seen.has(n)) { seen.add(n); if (uses.has(n)) reach(n, seen); }
    return seen;
  };
  const templateUses = Object.fromEntries(templates.map(t => [t.name, reach(t.name)]));
  const stepsOf = (name) => [...new Set([...(byStep.get(name) || []), ...Object.entries(templateUses).filter(([, used]) => used.has(name)).flatMap(([t]) => byStep.get(t) || [])])].sort((a, b) => a - b);

  const filled = {};
  const problems = [], missing = [];
  const fill = (name) => {
    if (has(filled, name)) return filled[name];
    const text = rows.get(name).config?.text;
    const into = {};
    for (const n of namesInTemplate(text)) {
      if (isReservedForRuns(n)) { problems.push(`${name} uses ${n}, which decides how a run reaches the site and cannot be put into a text.`); continue; }
      if (has(defined, n)) into[n] = defined[n];
      else if (uses.has(n)) into[n] = fill(n);
      else if (has(values, n)) into[n] = values[n];
      else if (has(builtins, n)) into[n] = builtins[n];
      else {
        const steps = stepsOf(name);
        if (remembered.has(n)) problems.push(`${name}${stepsWord(steps)} uses ${n}, which a step remembers while the run goes; a placeholder's text is made before the run starts. Write {{${n}}} in the step itself.`);
        else {
          problems.push(`${name}${stepsWord(steps)} uses ${n}, which has no value for this run. Add a value on the environment, on the dataset row or as a recorded secret on the test, or create a placeholder called ${n}.`);
          missing.push({ name: n, steps });
        }
      }
    }
    try { filled[name] = fillTemplate(text, into, { name }); } catch (err) {
      if (!err.tooLong) throw err;
      problems.push(err.message); filled[name] = '';
    }
    return filled[name];
  };
  for (const t of templates) fill(t.name);
  if (problems.length) throw Object.assign(unresolved([...new Set(problems)].join(' ')), missing.length ? { variables: missing } : {});
  return { values: { ...values, ...filled }, builtins, secret, templateUses, counters: [...rows.values()].some(r => r.kind === 'counter') };
}
