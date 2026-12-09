// Jira, for the person who asks (services/jiraService.js). Mounted at /api/jira.
//   GET    /            what is connected (any credential that reads; never a token)
//   POST   /start       → { url }: where to agree          a signed-in person
//   POST   /finish      { state, code | error }             the same person, back from Atlassian
//   POST   /choose      { state, siteId }                   when they reach several sites
//   DELETE /connection  their own connection
//   DELETE /site        the workspace's site and everybody's connection   owner, admin
//   POST   /search      { q }: what they can find, at most 10 (in the body: an address is logged)
//   GET    /items?keys=&links=  what they see behind keys, at most 100; `links`: one of them whose links are wanted
//   GET    /bug-spaces  the spaces this person may create issues in
//   GET    /bug-types?space=  the kinds of issue they may create there
//   POST   /bugs        { formId, sessionId, runId, space, typeId, title, text }: a bug in Jira, as this person
//   GET    /schedule-bugs           this person's choices: a bug when a run their schedule starts fails
//   PUT    /schedule-bugs/:testId   { space, typeId, picture }: from now on, for that test
//   DELETE /schedule-bugs/:testId   no more
//   GET    /plans       the sprints and versions of the stories linked here, as Jira shows them to this person
//   GET    /lines       the line on each story: on or off, where, why it stopped (any credential that reads)
//   GET    /spaces      the Jira spaces of linked stories, as Jira names them to this person   owner, admin
//   PUT    /lines       { spaces }: lines on, written as this person                              owner, admin
//   DELETE /lines       lines off: each says once that results are no longer sent              owner, admin
import { Router } from 'express';
import { requireOrg, requireRole } from '../middleware/auth.js';
import * as jira from '../services/jiraService.js';
import * as lines from '../services/jiraLinesService.js';
import { plans } from '../services/jiraPlanService.js';
import * as bugs from '../services/jiraBugService.js';
import * as autoBugs from '../services/jiraAutoBugService.js';
import * as audit from '../services/auditService.js';

const router = Router();

// A person, in their own session: no key, no assistant app, no session cut for one job.
function person(req, res, next) {
  if (req.auth?.type === 'user' && req.auth.userId && !req.auth.scope) return next();
  return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'Sign in to the dashboard to do this: Jira is read as the person who connected it.' });
}
/** What an error says to whoever asked: only what we say ourselves, never what the database or the language calls it, nor what was in it. */
export function publicError(err) {
  const ours = !!err && Number.isInteger(err.status) && err.status >= 400 && err.status < 600 && /^JIRA_[A-Z_]+$/.test(err.code || '');
  return ours ? { status: err.status, body: { ok: false, code: err.code, error: String(err.message) } } : { status: 500, body: { ok: false, code: 'JIRA_FAILED', error: 'Something went wrong. Try again.' } };
}
const answer = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ ok: true, ...(await fn(req)) }); }
  catch (err) {
    const { status, body } = publicError(err);
    if (status === 500) console.error('jira:', err?.name);
    res.status(status).json(body);
  }
};
const who = (req) => [req.orgId, req.auth.userId];
const text = (v) => (typeof v === 'string' ? v : '');
const connected = async (req, r) => {
  if (r.connected) await audit.record(req, { action: 'jira.connected', target: { type: 'settings', name: r.site.name }, details: { site: r.site.url } });
  return r;
};

router.get('/', requireOrg, answer((req) => jira.state(req.orgId, req.auth.type === 'user' && !req.auth.scope ? { userId: req.auth.userId, role: req.auth.role } : {})));
router.post('/start', requireOrg, person, answer((req) => jira.begin(...who(req), req.auth.role)));
router.post('/finish', requireOrg, person, answer(async (req) => connected(req, await jira.finish(...who(req), req.auth.role, req.body || {}))));
router.post('/choose', requireOrg, person, answer(async (req) => connected(req, await jira.choose(...who(req), req.auth.role, req.body || {}))));
router.delete('/connection', requireOrg, person, answer(async (req) => {
  const r = await jira.disconnect(...who(req));
  if (r.removed) await audit.record(req, { action: 'jira.disconnected', target: { type: 'settings', name: 'Jira' } });
  return r;
}));
router.delete('/site', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  const r = await jira.removeSite(req.orgId);
  if (r.removed) await audit.record(req, { action: 'jira.site_removed', target: { type: 'settings', name: r.name } });
  return r;
}));
router.post('/search', requireOrg, person, answer(async (req) => ({ items: await jira.search(...who(req), text(req.body?.q)) })));
router.get('/items', requireOrg, person, answer(async (req) => ({ items: await jira.items(...who(req), text(req.query.keys), text(req.query.links)) })));

router.get('/plans', requireOrg, person, answer(async (req) => ({ ...(await plans(...who(req))) })));
const asPerson = (req) => (req.auth.type === 'user' && !req.auth.scope ? { userId: req.auth.userId, role: req.auth.role } : {});
router.get('/bug-spaces', requireOrg, person, answer(async (req) => ({ spaces: await bugs.bugSpaces(...who(req)) })));
router.get('/bug-types', requireOrg, person, answer(async (req) => bugs.bugTypes(...who(req), text(req.query.space))));
router.post('/bugs', requireOrg, person, answer(async (req) => {
  const b = req.body || {};
  const r = await bugs.createBug(...who(req), { formId: b.formId, sessionId: b.sessionId, runId: b.runId, space: b.space, typeId: b.typeId, title: b.title, text: b.text, picture: b.picture === true });
  if (!r.again) await audit.record(req, { action: 'jira.bug_created', target: { type: 'test', id: b.sessionId, name: await audit.nameOf('test', b.sessionId) }, details: { bug: r.key } });
  return r;
}));

// Bugs from scheduled runs: a schedule lives in the desktop app, the choice here, for each person and test.
router.get('/schedule-bugs', requireOrg, person, answer(async (req) => ({ asks: (await jira.availableTo(req.orgId)) ? await autoBugs.scheduleAsks(...who(req)) : [] })));
router.put('/schedule-bugs/:testId', requireOrg, person, answer(async (req) => {
  const b = req.body || {};
  const ask = await autoBugs.askForSchedule(req.orgId, req.auth, req.params.testId, { space: b.space, typeId: b.typeId, picture: b.picture });
  await audit.record(req, { action: 'jira.schedule_bugs', target: { type: 'test', id: req.params.testId, name: await audit.nameOf('test', req.params.testId) }, details: { space: ask?.space ?? null } });
  return { ask };
}));
router.delete('/schedule-bugs/:testId', requireOrg, person, answer(async (req) => autoBugs.endScheduleAsk(...who(req), req.params.testId)));

// The line on each story. Reading what is on is for everyone who reads; whose connection writes it
// and which stories Jira would not take, for owners and admins.
router.get('/lines', requireOrg, answer(async (req) => ({ lines: (await jira.availableTo(req.orgId)) ? await lines.linesState(req.orgId, asPerson(req)) : { on: false, closing: false, spaces: [], checkedAt: null, stopped: null } })));
router.get('/spaces', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  if (!(await jira.availableTo(req.orgId))) return { spaces: [] };
  return { spaces: await lines.spacesToChoose(...who(req)) };
}));
router.put('/lines', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  if (!(await jira.availableTo(req.orgId))) throw Object.assign(new Error('Jira is not available here.'), { status: 404, code: 'JIRA_OFF' });
  const r = await lines.turnOn(...who(req), req.auth.role, req.body?.spaces);
  await audit.record(req, { action: 'jira.lines_on', target: { type: 'settings', name: 'Jira' }, details: { spaces: r.spaces } });
  return { lines: r };
}));
router.delete('/lines', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  const r = await lines.turnOff(...who(req), req.auth.role);
  await audit.record(req, { action: 'jira.lines_off', target: { type: 'settings', name: 'Jira' } });
  return { lines: r };
}));

export default router;
