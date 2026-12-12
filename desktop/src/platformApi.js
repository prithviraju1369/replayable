// Minimal platform client for the desktop shell (login, worker key, sessions, runs).
// `PlatformApi.fetch` is Node's fetch by default; the app sets it to Electron's net.fetch,
// which goes through Chromium's network stack: the system proxy (also PAC files) and the
// operating system's certificates. Node's fetch uses neither, so on a company laptop
// (a proxy, or TLS inspection with the company's own root certificate) it fails with a
// bare "fetch failed" while the dashboard window, which is Chromium, loads fine.
export class PlatformApi {
  static fetch = (...args) => globalThis.fetch(...args);

  constructor(apiUrl, token) {
    this.base = String(apiUrl || '').replace(/\/$/, '');
    this.token = token;
  }

  async call(method, path, body) {
    const res = await send(`${this.base}/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) throw Object.assign(new Error(data.error || `${method} ${path} → ${res.status}`), { status: res.status });
    return data;
  }

  // Sign-in hand-off: the dashboard's /connect page does the actual sign-in.
  authConfig() { return this.call('GET', '/auth/config'); }
  startHandoff(label) { return this.call('POST', '/auth/handoff/start', { client: 'desktop', label }); }
  async claimHandoff(code, secret) {
    const res = await send(`${this.base}/api/auth/handoff/${encodeURIComponent(code)}/claim`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ secret }) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 202) return { status: 'pending' };
    if (!res.ok || data.ok === false) throw Object.assign(new Error(data.error || `claim → ${res.status}`), { gone: res.status === 410 });
    this.token = data.token;
    return { status: 'approved', session: data };
  }

  async login(email, password) {
    const session = await this.call('POST', '/auth/login', { email, password });
    this.token = session.token;
    return session;
  }

  // Current session with the list of organizations the user belongs to.
  me() { return this.call('GET', '/auth/me'); }

  // Issues a token scoped to another organization the user is a member of.
  async switchOrg(orgId) {
    const session = await this.call('POST', '/auth/switch-org', { orgId });
    this.token = session.token;
    return session;
  }

  // A fresh 7-day token for the same user and organization. The backend has no refresh
  // endpoint; switch-org to the organization already active issues exactly that, and
  // only while the current token is still valid (user sessions only).
  renewSession(orgId) { return this.switchOrg(orgId); }

  async useApiKey(apiKey) {
    this.token = apiKey;
    const me = await this.call('GET', '/auth/me');
    return { token: apiKey, type: me.type, org: me.org, user: me.user, orgs: me.orgs };
  }

  createWorkerKey(name) {
    return this.call('POST', '/orgs/current/api-keys', { name, kind: 'worker' });
  }

  // "This computer is mine": the person signed in (this call's own token) plus the worker
  // key this computer registered with, which is the proof that it is this computer.
  claimComputer(workerKey, hostname) {
    return this.call('POST', '/workers/claim', { workerKey, hostname });
  }

  async listSessionsAcrossProjects() {
    const { projects } = await this.call('GET', '/projects');
    const sessions = [];
    for (const p of projects) {
      const r = await this.call('GET', `/sessions?projectId=${p.id}`);
      for (const s of r.sessions) sessions.push({ id: s.id, title: s.title, project: p.name, status: s.status });
    }
    return { sessions };
  }

  // Status of one run (queued | running | completed | failed); null when it no longer exists.
  async runStatus(runId) {
    try { return (await this.call('GET', `/runs/${encodeURIComponent(runId)}`)).run?.status || null; }
    catch (err) { if (/not found|404/i.test(err.message)) return null; throw err; }
  }

  // What started or ended and concerns the person signed in (runNotices.js): { now, runs }.
  // `since` is the `now` of the answer before; without it, only `now`. `cloud=1`: their own
  // runs in the cloud too (this app has the words for them; 1.1.22 did not and did not ask).
  runNotices(since = null) {
    return this.call('GET', `/runs/notices?cloud=1${since ? `&since=${encodeURIComponent(since)}` : ''}`);
  }

  // A saved batch (helpers and batch order, part 4), started by a schedule: its own tests, order and
  // environment; the platform places its runs as it places any batch's. Answers the batch id.
  async startSavedBatch(savedBatchId) {
    return (await this.call('POST', '/runs/batch', { savedBatch: savedBatchId, triggeredBy: 'schedule' })).batchId || null;
  }
  async batchStatus(batchId) {
    try { return (await this.call('GET', `/runs/batch/${encodeURIComponent(batchId)}`)).batch?.status || null; }
    catch (err) { if (/not found|404/i.test(err.message)) return null; throw err; }
  }

  // `scheduled`: a run a schedule started, which the server holds to plans with schedules.
  async triggerLocalRun(sessionId, { scheduled = false } = {}) {
    const { run } = await this.call('POST', `/sessions/${sessionId}/run`, { execution: 'local', triggeredBy: scheduled ? 'schedule' : 'desktop' });
    return run;
  }
}

// A failed connection says why (Node and Electron put the reason in `cause`), not just "fetch failed".
async function send(url, opts) {
  try {
    return await PlatformApi.fetch(url, opts);
  } catch (err) {
    const why = err?.cause?.code || err?.cause?.message || (err?.message !== 'fetch failed' ? err?.message : '');
    throw new Error(`Could not reach ${new URL(url).host}${why ? ` (${why})` : ''}. If this computer is on a company network, its proxy or firewall may be blocking the app.`);
  }
}
