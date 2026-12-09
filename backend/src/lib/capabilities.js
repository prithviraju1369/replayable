// What a workspace may do. In this edition there are no plans and no payments: every feature
// is on for everyone and nothing is limited by count. The only limits are the ones the person
// running the server chooses, in .env:
//   CLOUD_RUNS_AT_ONCE   how many runs the server's own runners take at once per workspace (empty = no limit)
//   KEEP_RESULTS_DAYS    how long a test's run results are kept (empty = kept)
//   KEEP_NETWORK_LOGS_DAYS / KEEP_SCREENSHOTS_DAYS   the heavy parts of a run (defaults 90 and 365 days)
// The functions keep the shape the rest of the server calls (a feature check, a workspace's
// capabilities), so a fork can bring limits back in one place.

export const FEATURES = [
  'localRuns', 'desktopApp', 'batches', 'hostedRuns', 'agent', 'aiAutomation', 'schedules', 'viewers', 'ci',
  'cloudEvidence', 'notifications', 'crossBrowser', 'sso', 'auditLog', 'trackerSync',
];

// Roles that change things. A `viewer` reads everything and changes nothing.
export const EDITOR_ROLES = ['owner', 'admin', 'member'];

const days = (v, fallback) => {
  if (v === undefined || v === null || String(v).trim() === '') return fallback;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export function capabilities(env = process.env) {
  return {
    id: 'all',
    features: Object.fromEntries(FEATURES.map(f => [f, true])),
    caps: { seats: null, projects: null, batchSize: null, retentionDays: days(env.KEEP_RESULTS_DAYS, null), concurrentHostedRuns: days(env.CLOUD_RUNS_AT_ONCE, null) },
    keep: { results: days(env.KEEP_RESULTS_DAYS, null), networkLogs: days(env.KEEP_NETWORK_LOGS_DAYS, 90), screenshots: days(env.KEEP_SCREENSHOTS_DAYS, 365) },
    agentStepCap: 50,
  };
}

/** Every feature is on. Kept as a function so callers read the same in a fork that limits some. */
export function hasFeature(_workspace, feature) {
  return FEATURES.includes(feature);
}

/** The runs a workspace may have on the server's runners at once, for a statement deciding in the database. */
export function hostedCapParams(env = process.env) {
  return { cap: capabilities(env).caps.concurrentHostedRuns ?? 1000000 };
}
export function hostedCapSql(_orgIdSql, param) {
  return `((${param}::jsonb ->> 'cap')::int)`;
}
