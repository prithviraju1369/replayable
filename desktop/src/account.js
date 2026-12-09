// Pure helpers for the signed-in account: which organization is active, which worker
// key belongs to it, and where its dashboard lives. Kept free of Electron so they test.

// The dashboard is a separate origin from the API. In local dev the API is on :5000/:5001
// and the dashboard on :3000; in production the user gives an explicit URL.
export function deriveDashboardUrl(apiUrl, explicit = null) {
  if (explicit) return String(explicit).replace(/\/$/, '');
  return String(apiUrl || '').replace(/\/api$/, '').replace(/\/$/, '').replace(/:500[01]$/, ':3000');
}

// A worker key is issued by one organization, so keys are remembered per org and the
// active key follows the active org. `workerKey` (pre-switcher builds) is migrated in.
function keysOf(settings) {
  const map = { ...(settings.workerKeys || {}) };
  if (settings.workerKey && settings.orgId && !map[settings.orgId]) map[settings.orgId] = settings.workerKey;
  return map;
}

// `session` is the body of /auth/login, /auth/switch-org or /auth/me: { token?, user, org, orgs }.
export function applySession(settings, session, { apiUrl = settings.apiUrl, dashboardUrl = settings.dashboardUrl } = {}) {
  const orgId = session.org?.id || null;
  const workerKeys = keysOf(settings);
  return {
    ...settings,
    apiUrl,
    dashboardUrl: dashboardUrl || null,
    token: session.token || settings.token,
    orgId,
    orgName: session.org?.name || null,
    orgPlan: session.org?.plan || null,
    userLabel: session.user?.email || (session.type === 'apikey' ? 'API key' : settings.userLabel || 'API key'),
    canSwitchOrg: !!session.user,
    orgs: (session.orgs || []).map(o => ({ id: o.id, name: o.name, role: o.role || null })),
    workerKeys,
    workerKey: orgId ? workerKeys[orgId] || null : null,
  };
}

export function rememberWorkerKey(settings, key) {
  const workerKeys = { ...keysOf(settings), ...(settings.orgId ? { [settings.orgId]: key } : {}) };
  return { ...settings, workerKeys, workerKey: key };
}

// Signing out forgets the session but keeps the per-org worker keys so a later sign-in
// to the same organization does not need a new key.
export function signedOut(settings) {
  return { ...settings, token: null, orgId: null, orgName: null, orgPlan: null, userLabel: null, orgs: [], canSwitchOrg: false, workerKeys: keysOf(settings), workerKey: null };
}

// The one server an installation talks to: QA_API_URL, else the address saved in the
// settings, else the local backend. API requests go to `<server>/api/...`; the dashboard
// is on :3000 next to it (deriveDashboardUrl).
export const DEFAULT_API_URL = 'http://localhost:5001';
export function serverFor({ envUrl = null, savedUrl = null } = {}) {
  const clean = (u) => String(u || '').trim().replace(/\/$/, '');
  return clean(envUrl) || clean(savedUrl) || DEFAULT_API_URL;
}

// Settings for the server this run talks to. A session, worker keys and a dashboard address
// saved for a different server mean nothing here, so they are dropped with the old address.
export function onServer(settings, apiUrl) {
  if (String(settings.apiUrl || '').replace(/\/$/, '') === apiUrl) return settings;
  return { ...signedOut(settings), workerKeys: {}, apiUrl, dashboardUrl: null };
}
