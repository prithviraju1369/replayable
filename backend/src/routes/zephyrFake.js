// A stand-in for Zephyr's API (v2, as its published description has it), for the tests. Each region
// at /{us|eu|au|de}/v2; a key is good in one region only. Never imported by the app.
import http from 'http';

export async function fakeZephyr(port = 0) {
  // keys: key → { region, projects: { TT: { statuses: [names], cases: ['TT-T1'] } } }
  const z = { keys: {}, cycles: [], executions: [], links: [], asked: [], next: null };
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'); let raw = ''; for await (const c of req) raw += c;
    let body = {}; try { body = JSON.parse(raw); } catch { /* none */ }
    const say = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    const m = /^\/(us|eu|au|de)\/v2(\/.*)$/.exec(u.pathname);
    z.asked.push({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), body });
    if (!m) return say(404, {});
    // A region that does not answer: { down: ['us'] }.
    if (z.down?.includes(m[1])) return say(503, { errorCode: 503, message: 'Service unavailable' });
    const who = z.keys[(req.headers.authorization || '').replace(/^Bearer /, '')];
    if (!who || who.region !== m[1]) return say(401, { errorCode: 401, message: 'Unauthorized' });
    if (z.next) { const n = z.next; z.next = null; return say(n.status, n.body ?? {}); }
    const path = m[2], project = (k) => who.projects[k];
    // A passing error on one call: { path, status }.
    if (z.failOnce && z.failOnce.path === path) { const f = z.failOnce; z.failOnce = null; return say(f.status, { errorCode: f.status, message: 'Try again' }); }
    if (path === '/projects') return say(200, { values: Object.keys(who.projects).map((k, i) => ({ id: i + 1, key: k })), maxResults: 1, isLast: true });
    if (path === '/testcases' && req.method === 'GET') {
      const p = project(u.searchParams.get('projectKey'));
      if (!p) return say(400, { errorCode: 400, message: 'Project not found' });
      z.caseReads = (z.caseReads || 0) + 1;
      const all = p.cases.map(k => ({ id: k, key: k, name: (p.names || {})[k] || `Case ${k}` })), at = Number(u.searchParams.get('startAt') || 0), most = Number(u.searchParams.get('maxResults') || 10);
      return say(200, { values: all.slice(at, at + most), startAt: at, maxResults: most, total: all.length, isLast: at + most >= all.length });
    }
    if (path === '/statuses') {
      const p = project(u.searchParams.get('projectKey'));
      if (!p) return say(400, { errorCode: 400, message: 'Project not found' });
      return say(200, { values: p.statuses.map((name, i) => ({ id: i + 1, name })), isLast: true });
    }
    if (path === '/testcycles' && req.method === 'GET') {
      const all = z.cycles.filter(c => c.projectKey === u.searchParams.get('projectKey')), at = Number(u.searchParams.get('startAt') || 0), most = Number(u.searchParams.get('maxResults') || 10);
      return say(200, { values: all.slice(at, at + most).map(c => ({ key: c.key, name: c.name })), startAt: at, maxResults: most, isLast: at + most >= all.length });
    }
    if (path === '/testexecutions' && req.method === 'GET') {
      const found = z.executions.filter(e => e.testCycleKey === u.searchParams.get('testCycle') && e.testCaseKey === u.searchParams.get('testCase'));
      return say(200, { values: found.slice(0, Number(u.searchParams.get('maxResults') || 10)).map(e => ({ id: z.executions.indexOf(e) + 1, ...e })), isLast: true });
    }
    // Bugs on executions: links by Jira's own number of the issue.
    const lm = /^\/testexecutions\/(\d+)\/links(\/issues)?$/.exec(path);
    if (lm) {
      const id = Number(lm[1]);
      if (!lm[2] && req.method === 'GET') return say(200, { self: 'https://example.invalid', issues: z.links.filter(l => l.execution === id).map((l, i) => ({ id: i + 1, issueId: l.issueId, type: 'RELATED' })) });
      if (lm[2] && req.method === 'POST') {
        if (!z.executions[id - 1]) return say(404, { errorCode: 404, message: 'Test execution not found' });
        if (!Number.isInteger(body.issueId) || body.issueId < 1) return say(400, { errorCode: 400, message: 'issueId must be a number' });
        // An answer of our choosing, after the link is made or not: { status, made }.
        if (z.linkAnswer) { const a = z.linkAnswer; z.linkAnswer = null; if (a.made) z.links.push({ execution: id, issueId: body.issueId }); return say(a.status, { errorCode: a.status, message: 'As asked' }); }
        z.links.push({ execution: id, issueId: body.issueId }); return say(201, { id: z.links.length, self: 'https://example.invalid' });
      }
    }
    if (path === '/testcycles' && req.method === 'POST') {
      if (!project(body.projectKey)) return say(400, { errorCode: 400, message: 'Project not found' });
      if (z.slowCycles) await new Promise(r => setTimeout(r, z.slowCycles));
      const key = `${body.projectKey}-R${z.cycles.filter(c => c.projectKey === body.projectKey).length + 1}`;
      z.cycles.push({ key, ...body }); return say(201, { id: z.cycles.length, key, self: 'https://example.invalid' });
    }
    if (path === '/testexecutions' && req.method === 'POST') {
      // A key that stops being good after so many executions.
      if (z.dieAfter != null && z.executions.length >= z.dieAfter) return say(401, { errorCode: 401, message: 'Unauthorized' });
      if (z.slow) await new Promise(r => setTimeout(r, z.slow));
      const p = project(body.projectKey);
      if (!p || !p.cases.includes(body.testCaseKey) || !z.cycles.some(c => c.key === body.testCycleKey && c.projectKey === body.projectKey)) return say(400, { errorCode: 400, message: 'Not found' });
      if (!p.statuses.includes(body.statusName)) return say(400, { errorCode: 400, message: `The TEST_RESULT_STATUS: '${body.statusName}' does not exist` });
      z.executions.push(body); return say(201, { id: z.executions.length, self: 'https://example.invalid' });
    }
    return say(404, { errorCode: 404, message: 'No such call' });
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  z.url = `http://127.0.0.1:${server.address().port}`; z.close = () => new Promise(r => { server.closeAllConnections?.(); server.close(r); });
  return z;
}
