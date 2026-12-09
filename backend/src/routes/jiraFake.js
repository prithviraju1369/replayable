// A stand-in for Atlassian, for the tests and for trying the pages on a developer's computer. It
// follows what Atlassian's pages say: codes and refresh tokens work once, a token reaches what
// its person may see, an unknown issue and one that may not be seen look the same.
// Never imported by the app.
import http from 'http';
import crypto from 'crypto';

export const SITE_A = { id: '11111111-2222-4333-8444-555555555555', url: 'https://alpha-trial.atlassian.net', name: 'alpha-trial' };
export const SITE_B = { id: '99999999-2222-4333-8444-555555555555', url: 'https://beta-trial.atlassian.net', name: 'beta-trial' };
const ALL = ['read:issue:jira', 'read:issue-details:jira', 'read:project:jira', 'read:status:jira', 'read:issue-type:jira'];
// sprints: [{ id, name, state }] (the Sprint field, as Jira Cloud answers it); versions: [{ id, name, released }].
export const SPRINT_FIELD = 'customfield_10020';
export const issue = (key, title, { type = 'Story', status = 'To Do', done = false, links = [], movedFrom = [], sprints = [], versions = [] } = {}) => ({ id: String(10000 + Number(key.split('-')[1])), key, movedFrom, fields: { summary: title, status: { name: status, statusCategory: { key: done ? 'done' : 'new' } }, issuetype: { name: type }, issuelinks: links, project: { key: key.split('-')[0] }, fixVersions: versions.map(v => ({ self: 'https://example.invalid/version', archived: false, released: false, ...v })), [SPRINT_FIELD]: sprints.map(s => ({ boardId: 1, goal: '', ...s })) } });

export async function fakeJira(port = 0) {
  const rand = () => crypto.randomBytes(12).toString('hex');
  // The values of our app as Atlassian knows them: what the server sends is compared with these, not with what it has now.
  const ours = { id: process.env.JIRA_CLIENT_ID, secret: process.env.JIRA_CLIENT_SECRET };
  const f = { people: {}, links: {}, created: [], issueLinks: [], codes: new Map(), access: new Map(), refresh: new Map(), asked: [], counts: { token: 0, refresh: 0, api: 0 }, expiresIn: 3600, next: null, refreshAnswer: null, refreshDelay: 0, tokenDelay: 0, sites: null };
  // people: name → { sites: [site], issues: [issue] }
  f.code = (person) => { const c = rand(); f.codes.set(c, person); return c; };
  f.revoke = (person) => { for (const m of [f.access, f.refresh]) for (const [k, v] of m) if (v === person) m.delete(k); };
  f.expire = (person) => { for (const [k, v] of f.access) if (v === person) f.access.delete(k); };
  const pair = (person) => { const a = `ACCESS-${rand()}`, r = `REFRESH-${rand()}`; f.access.set(a, person); f.refresh.set(r, person); return { access_token: a, refresh_token: r, expires_in: f.expiresIn, scope: ALL.join(' ') }; };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let raw = ''; for await (const c of req) raw += c;
    let body = {}; try { body = JSON.parse(raw); } catch { /* none */ }
    const say = (status, data, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(typeof data === 'string' ? data : JSON.stringify(data)); };
    f.asked.push({ method: req.method, path: u.pathname, body, query: Object.fromEntries(u.searchParams) });
    if (u.pathname === '/authorize') {
      const back = (q) => `${u.searchParams.get('redirect_uri')}?${new URLSearchParams({ state: u.searchParams.get('state'), ...q })}`;
      return say(200, `<!doctype html><title>Stand-in for Atlassian</title>${Object.keys(f.people).map(p => `<p><a href="${back({ code: f.code(p) }).replace(/&/g, '&amp;')}">Accept as ${p}</a>`).join('')}<p><a href="${back({ error: 'access_denied' }).replace(/&/g, '&amp;')}">Cancel</a>`, { 'Content-Type': 'text/html' });
    }
    if (u.pathname === '/oauth/token') {
      f.counts.token++;
      if (f.tokenDelay) await new Promise(r => setTimeout(r, f.tokenDelay));
      if (body.client_id !== ours.id || body.client_secret !== ours.secret) return say(401, { error: 'access_denied', error_description: 'Unauthorized' });
      if (body.grant_type === 'authorization_code') { const p = f.codes.get(body.code); f.codes.delete(body.code); return p ? say(200, pair(p)) : say(403, { error: 'invalid_grant' }); }
      f.counts.refresh++;
      if (f.refreshDelay) await new Promise(r => setTimeout(r, f.refreshDelay));
      if (f.refreshAnswer) return say(f.refreshAnswer, { error: 'server' });
      const p = f.refresh.get(body.refresh_token); f.refresh.delete(body.refresh_token);
      return p ? say(200, pair(p)) : say(403, { error: 'unauthorized_client', error_description: 'refresh_token is invalid' });
    }
    const person = f.access.get((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!person) return say(401, { code: 401, message: 'Unauthorized' });
    if (u.pathname === '/oauth/token/accessible-resources') return say(200, f.sites || f.people[person].sites.map(s => ({ scopes: ALL, ...s })));
    f.counts.api++; f.now = (f.now || 0) + 1; f.most = Math.max(f.most || 0, f.now); res.on('close', () => { f.now -= 1; });
    if (f.next) {
      const n = f.next; if (!n.keep) f.next = null; if (n.wait) await new Promise(r => setTimeout(r, n.wait));
      // A body that comes a byte at a time, for as long as it is let.
      if (n.trickle) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"issues":['); const t = setInterval(() => { if (res.destroyed) return clearInterval(t); res.write(' '); }, 50); setTimeout(() => { clearInterval(t); res.end(']}'); }, n.trickle); return; }
      return say(n.status, n.body ?? {}, n.headers);
    }
    const m = /^\/ex\/jira\/([0-9a-f-]{36})(\/.*)$/.exec(u.pathname);
    if (!m || !f.people[person].sites.some(s => s.id === m[1])) return say(404, { message: 'No site' });
    const mine = f.people[person].issues;
    // Only the fields asked for; an issue that was moved is found by its old key too, and comes back under its new one.
    const shown = (i) => { const { movedFrom: _m, ...rest } = i; return { ...rest, fields: Object.fromEntries(Object.entries(i.fields).filter(([k]) => (body.fields || []).includes(k))) }; };
    if (m[2] === '/rest/api/3/issue/bulkfetch') { const asked = body.issueIdsOrKeys.map(k => k.toUpperCase()); return say(200, { issues: mine.filter(i => asked.includes(i.key) || i.movedFrom.some(o => asked.includes(o))).map(shown), issueErrors: [] }); }
    if (m[2] === '/rest/api/3/search/jql') {
      // This person's issues of a space made just now, newest first (looking for a bug a try may have made).
      const recent = /^project = "([A-Z0-9_]+)" AND reporter = currentUser\(\) AND created >= -30m ORDER BY created DESC$/.exec(body.jql);
      if (recent) return say(200, { issues: f.created.filter(c => c.by === person && c.key.startsWith(`${recent[1]}-`)).reverse().slice(0, body.maxResults).map(c => ({ key: c.key, fields: { summary: c.body.fields.summary } })), isLast: true });
      const key = /^issuekey = "([A-Z0-9_]+-\d+)"$/.exec(body.jql);
      if (key) { const one = mine.filter(i => i.key === key[1]); return one.length ? say(200, { issues: one.map(shown) }) : say(400, { errorMessages: [`An issue with key '${key[1]}' does not exist for field 'issuekey'.`] }); }
      const words = [...body.jql.matchAll(/summary ~ "([\p{L}\p{N}]+)\*"/gu)].map(x => x[1].toLowerCase());
      return say(200, { issues: mine.filter(i => words.every(w => i.fields.summary.toLowerCase().split(/[^\p{L}\p{N}]+/u).some(x => x.startsWith(w)))).slice(0, body.maxResults).map(shown), isLast: true });
    }
    // The line on a story: by its global id it is added once and changed after. Kept per site, as Jira does.
    const rl = /^\/rest\/api\/3\/issue\/([^/]+)\/remotelink$/.exec(m[2]);
    if (rl && req.method === 'POST') {
      const key = decodeURIComponent(rl[1]).toUpperCase(), it = mine.find(i => i.key === key || i.movedFrom.includes(key));
      if (!it) return say(404, { errorMessages: ['Issue does not exist or you do not have permission to see it.'] });
      if (f.people[person].noLinking || (f.people[person].noLinkingIn || []).includes(it.key.split('-')[0])) return say(403, { errorMessages: ['You do not have permission to link issues.'] });
      const site = f.links[m[1]] ||= {}, on = site[it.key] ||= {}, had = !!on[body.globalId];
      on[body.globalId] = { ...body, by: person };
      return say(had ? 200 : 201, { id: 10000 + Object.keys(on).length, self: 'https://example.invalid/remotelink' });
    }
    // Making a bug: the kinds of issue of a space, the fields one needs, the issue, and links between issues.
    const spaces = [...new Set(mine.map(i => i.key.split('-')[0]))];
    const meta = /^\/rest\/api\/3\/issue\/createmeta\/([^/]+)\/issuetypes(?:\/(\d+))?$/.exec(m[2]);
    if (meta) {
      if (!spaces.includes(decodeURIComponent(meta[1]))) return say(404, { errorMessages: ['No project could be found'] });
      if (!meta[2]) return say(200, { issueTypes: f.types || [{ id: '10001', name: 'Story', subtask: false }, { id: '10004', name: 'Bug', subtask: false }, { id: '10005', name: 'Subtask', subtask: true }], maxResults: 50, startAt: 0, total: 3 });
      return say(200, { fields: [{ fieldId: 'summary', name: 'Summary', required: true, hasDefaultValue: false }, { fieldId: 'project', name: 'Space', required: true, hasDefaultValue: false }, { fieldId: 'issuetype', name: 'Work type', required: true, hasDefaultValue: false }, { fieldId: 'reporter', name: 'Reporter', required: true, hasDefaultValue: true }, ...(f.noDescription ? [] : [{ fieldId: 'description', name: 'Description', required: false, hasDefaultValue: false }]), ...(f.extraRequired || [])] });
    }
    if (m[2] === '/rest/api/3/issue' && req.method === 'POST') {
      if (f.createAnswer) return say(f.createAnswer, { errors: { summary: 'nope' } });
      // Refuses only the issues whose title matches.
      if (f.refuseTitle && f.refuseTitle.test(String(body?.fields?.summary || ''))) return say(400, { errors: { summary: 'nope' } });
      if (f.noDescription && body.fields.description) return say(400, { errors: { description: "Field 'description' cannot be set." } });
      const sp = body.fields?.project?.key;
      if (!spaces.includes(sp)) return say(400, { errors: { project: 'valid project is required' } });
      const n = Math.max(0, ...mine.filter(i => i.key.startsWith(`${sp}-`)).map(i => Number(i.key.split('-')[1]))) + 1, key = `${sp}-${n}`;
      if (f.createDelay) await new Promise(r => setTimeout(r, f.createDelay));
      const made = issue(key, body.fields.summary, { type: 'Bug' }); made.made = body; mine.push(made); f.created.push({ key, by: person, body });
      return say(201, { id: made.id, key, self: 'https://example.invalid/issue' });
    }
    // A picture added to an issue: multipart, and only with the header Jira asks for.
    const am = /^\/rest\/api\/3\/issue\/([^/]+)\/attachments$/.exec(m[2]);
    if (am && req.method === 'POST') {
      if (req.headers['x-atlassian-token'] !== 'no-check') return say(403, { errorMessages: ['XSRF check failed'] });
      if (!/^multipart\/form-data; ?boundary=/.test(req.headers['content-type'] || '')) return say(415, { errorMessages: ['Unsupported media type'] });
      if (f.attachAnswer) return say(f.attachAnswer, { errorMessages: ['As asked'] });
      if (!mine.some(i => i.key === am[1])) return say(404, { errorMessages: ['Issue does not exist'] });
      const name = /name="file"; filename="([^"]+)"/.exec(raw)?.[1] || null, type = /Content-Type: (image\/[a-z]+)/i.exec(raw)?.[1] || null;
      (f.attachments ||= []).push({ key: am[1], by: person, name, type, bytes: raw.length, picture: raw.includes(f.pictureMark || '\u0000none') });
      return say(200, [{ id: String(f.attachments.length), filename: name }]);
    }
    const cm = /^\/rest\/api\/3\/issue\/([^/]+)\/comment$/.exec(m[2]);
    if (cm && req.method === 'POST') { const key = decodeURIComponent(cm[1]).toUpperCase(); if (!mine.some(i => i.key === key)) return say(404, {}); (f.comments ||= []).push({ key, by: person, body: body.body }); return say(201, { id: String(f.comments.length) }); }
    if (m[2] === '/rest/api/3/issueLinkType') return say(200, { issueLinkTypes: f.linkTypes || [{ id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, { id: '10003', name: 'Relates', inward: 'relates to', outward: 'relates to' }] });
    if (m[2] === '/rest/api/3/issueLink' && req.method === 'POST') {
      const known = (k) => mine.some(i => i.key === k || i.movedFrom.includes(k));
      if (!known(body.inwardIssue?.key) || !known(body.outwardIssue?.key)) return say(404, { errorMessages: ['Issue does not exist'] });
      f.issueLinks.push({ ...body, by: person }); return say(201, '');
    }
    if (m[2] === '/rest/api/3/field') return say(200, [{ id: 'summary', name: 'Summary', custom: false, schema: { type: 'string', system: 'summary' } }, { id: 'customfield_10001', name: 'Team', custom: true, schema: { type: 'team', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:atlassian-team' } }, ...(f.noSprints ? [] : [{ id: SPRINT_FIELD, name: 'Sprint', custom: true, schema: { type: 'array', items: 'json', custom: 'com.pyxis.greenhopper.jira:gh-sprint', customId: 10020 } }])]);
    if (m[2] === '/rest/api/3/project/search') {
      const asked = u.searchParams.getAll('keys'), spaces = [...new Set(mine.map(i => i.key.split('-')[0]))];
      return say(200, { values: spaces.filter(k => !asked.length || asked.includes(k)).map(k => ({ key: k, name: (f.people[person].names || {})[k] || `Space ${k}` })), isLast: true });
    }
    return say(404, { message: 'No such call' });
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  f.url = `http://127.0.0.1:${server.address().port}`; f.close = () => new Promise(r => { server.closeAllConnections?.(); server.close(r); });
  return f;
}
