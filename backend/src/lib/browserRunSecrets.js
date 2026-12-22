// "Run in this browser" hands the steps to the caller with the run's values filled in:
// whoever starts such a run can read every value it carries. So a browser run that would
// carry a PRIVATE value is not for everybody:
//
//   - a value of an environment's secret variable or of a dataset's secret column:
//     only an owner or admin, signed in as a person;
//   - a recorded secret (typed while the test was recorded): the person who recorded the
//     test, or an owner or admin. A test without a recorded creator is owner/admin only.
//
// Never an API key, a connected app, a legacy or system key, a scoped session or a viewer.
// The rule looks only at what the run would really send (the variables its steps name,
// after the layers are merged), so a test that uses no private value is not affected.
// Runs on a worker (desktop app, command line, cloud) are not affected either: there the
// values go to the worker, never back to the caller.

export const SECRETS_BROWSER_RUN = 'SECRETS_BROWSER_RUN';

// Where a variable's value comes from, per name. One name has one source: the layer that wins.
export const SOURCE = Object.freeze({
  RECORDED: 'recorded',
  ENVIRONMENT: 'environment',
  ENVIRONMENT_SECRET: 'environment_secret',
  DATASET: 'dataset',
  DATASET_SECRET: 'dataset_secret',
});

// The layering of services/runVariables.js, by NAME only: recorded secrets lowest, the
// environment on top, the dataset row on top of both.
//   recordedNames      names of the test's recorded secrets
//   environment        [{ key, secret }] of the environment in use, or null
//   rowNames           names the dataset row gives a value for
//   rowSecretNames     those of them that are secret columns
export function layerSources({ recordedNames = [], environment = null, rowNames = [], rowSecretNames = [] } = {}) {
  const sources = {};
  for (const name of recordedNames) sources[name] = SOURCE.RECORDED;
  for (const v of environment || []) sources[v.key] = v.secret ? SOURCE.ENVIRONMENT_SECRET : SOURCE.ENVIRONMENT;
  const secret = new Set(rowSecretNames);
  for (const name of rowNames) sources[name] = secret.has(name) ? SOURCE.DATASET_SECRET : SOURCE.DATASET;
  return sources;
}

// A signed-in person with their whole session: not a key, not a connected app, not the
// run-only session of a cloud agent run.
export function isPerson(auth) {
  return auth?.type === 'user' && !!auth.userId && !auth.scope;
}
export function isOwnerOrAdmin(auth) {
  return isPerson(auth) && (auth.role === 'owner' || auth.role === 'admin');
}

const WHERE_ELSE = 'Run it on a computer with the desktop app or in the cloud instead.';
export const REFUSAL_TEXT = Object.freeze({
  secrets: `This test uses private values, so a run in your own browser is for owners and admins. ${WHERE_ELSE}`,
  recorded: `This test uses private values typed while it was recorded, so a run in your own browser is for the person who recorded it, owners and admins. ${WHERE_ELSE}`,
});

// The names a run's steps carry the value of: those they mention, and BASE_URL when it moved them to its
// address (lib/variables.js rewriteBaseUrl): then the value is in the steps and its name in none of them.
//   baseUrl     prepareRun's: { rewritten } = how many steps it moved
export function namesCarried(names, baseUrl) {
  return baseUrl?.rewritten > 0 ? [...new Set([...names, 'BASE_URL'])] : names;
}
export const isSharedSecret = (source) => source === SOURCE.ENVIRONMENT_SECRET || source === SOURCE.DATASET_SECRET;

// Why this caller may not start a browser run that would send `names`, or null when they may.
//   sources     name → SOURCE for the run (layerSources)
//   names       the variables the run would send (scopeVariables of its steps)
//   createdBy   sessions.created_by of the test
//   recordedBy  name → the creator of the test whose recording that value is from, for a
//               value that comes from a test THIS one uses (lib/includedTests.js). The
//               person who made a test that uses "Sign in" did not record the password
//               in it: the one who recorded "Sign in" did. A name in it with no creator
//               (null) has no recorder at all.
// Answers 'secrets' (environment secret or dataset secret column) or 'recorded'.
export function refusalReason({ sources = {}, names = [], auth = null, createdBy = null, recordedBy = {} } = {}) {
  const used = new Set(names.map(n => sources[n]).filter(Boolean));
  const shared = used.has(SOURCE.ENVIRONMENT_SECRET) || used.has(SOURCE.DATASET_SECRET);
  const recorded = used.has(SOURCE.RECORDED);
  if (!shared && !recorded) return null;
  if (isOwnerOrAdmin(auth)) return null;
  if (shared) return 'secrets';
  // Every recorded value the run would carry must be this person's own recording.
  const own = isPerson(auth) && auth.role !== 'viewer';
  const recorders = names.filter(n => sources[n] === SOURCE.RECORDED)
    .map(n => (Object.prototype.hasOwnProperty.call(recordedBy || {}, n) ? recordedBy[n] : createdBy));
  const recorder = own && recorders.every(who => !!who && String(who) === String(auth.userId));
  return recorder ? null : 'recorded';
}

export function refusal(reason) {
  if (!reason) return null;
  return { ok: false, code: SECRETS_BROWSER_RUN, reason, error: REFUSAL_TEXT[reason] || REFUSAL_TEXT.secrets };
}
