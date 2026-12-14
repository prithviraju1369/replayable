// The AI agent in the cloud (services/agentCloudService.js), mounted at /api/agent/cloud.
//   for a signed-in person:
//     POST /                 { instruction, targetUrl, projectId, variables? } → { run }
//     GET  /current          the run on their screen, whole (or null)
//     GET  /:id/events       ?after=<seq>&shotAt=<ms> → what happened since, and a newer picture
//     GET  /:id/shot/:step   the picture of one turn
//     POST /:id/command      stop | resume | note | confirm | reject | undo | reopen | rewind
//                            | continue | replay | takeover | handback | input (rules.js
//                            cleanCommand); 409 NOT_NOW when the run is not in a state for it,
//                            429 RATE_LIMITED for input sent too fast
//     POST /:id/clear        dismiss a finished run
//     POST /:id/view-ticket  → { ticket, viewer, expiresIn }: a key to the live view below
//   for the hosted runners (the system credential, nobody else):
//     POST /claim            { worker } → the next waiting run, or { run: null }
//     POST /:id/sync         { events } → { commands }   (also the runner's heartbeat)
//     POST /:id/frame        one JPEG of the live view (also X-Live-Key, from the claim)
//   for an <img> on the dashboard, which can send no sign-in (liveViewRouter, mounted
//   before sign-in in app.js):
//     GET  /:id/live?ticket= the live view as a stream of pictures
//
// The live view is services/agentLive.js: pictures are relayed, never stored. `GET
// /:id/events?wait=<seconds>` holds the answer until there is news (so "Thinking…" is on
// the page when it is said, not at the next poll); `viewer` and `ls` let the same call
// say whether that page's stream is alive.
import express, { Router } from 'express';
import { requireOrg } from '../middleware/auth.js';
import * as cloud from '../services/agentCloudService.js';
import { relay, liveKeyMatches, BOUNDARY } from '../services/agentLive.js';

const router = Router();
const fail = (res, err) => {
  const status = { BAD_INPUT: 400, NOT_FOUND: 404, RUN_ACTIVE: 409, NOT_NOW: 409, RATE_LIMITED: 429 }[err.code] || 500;
  if (status === 500) console.error('agent cloud error:', err);
  return res.status(status).json({ ok: false, code: err.code || undefined, error: status === 500 ? 'Internal server error' : err.message });
};

// ---- the runner ----
const systemOnly = (req, res, next) => (req.auth?.type === 'system' ? next() : res.status(404).json({ ok: false, error: 'Not found' }));
router.post('/claim', systemOnly, async (req, res) => {
  try { res.json({ ok: true, run: await cloud.claim(req.body?.worker) }); } catch (err) { fail(res, err); }
});
router.post('/:id/sync', systemOnly, async (req, res) => {
  try {
    const r = await cloud.pushEvents(req.params.id, req.body?.events);
    if (!r) return res.status(404).json({ ok: false, error: 'Run not found' });
    res.json({ ok: true, ...r });
  } catch (err) { fail(res, err); }
});
// One picture of the live view. Only the runner that claimed the run can send it: the
// system key, the run's live key from the claim's answer, and a run that is being done now.
// The body is the JPEG itself, parsed here and nowhere else (never JSON, never the
// database); too large or not a JPEG is refused; too many a second are dropped.
const FRAME_PATH = /^\/[0-9a-f-]{36}\/frame$/;
export const isFramePath = (path) => /^\/agent\/cloud\/[0-9a-f-]{36}\/frame$/.test(String(path || ''));
router.post('/:id/frame', systemOnly,
  (req, res, next) => (liveKeyMatches(req.params.id, req.headers['x-live-key']) ? next() : res.status(403).json({ ok: false, error: 'Not the runner of this run' })),
  express.raw({ type: 'image/jpeg', limit: relay.limits.maxFrameBytes }),
  async (req, res) => {
    try {
      if (!(await cloud.isRunning(req.params.id))) { relay.end(req.params.id); return res.status(410).json({ ok: false, error: 'This run is not going' }); }
      if (req.headers['x-live-idle'] === '1') { relay.ping(req.params.id); return res.status(204).end(); }
      if (!Buffer.isBuffer(req.body)) return res.status(415).json({ ok: false, error: 'A picture of the live view is a JPEG' });
      const r = relay.ingest(req.params.id, req.body, Number(req.headers['x-frame-at']) || Date.now());
      if (!r.ok) return res.status(r.reason === 'too-large' ? 413 : r.reason === 'ended' ? 410 : 415).json({ ok: false, error: r.reason });
      res.status(204).set('X-Live', r.dropped ? 'dropped' : 'relayed').end();
    } catch (err) { fail(res, err); }
  });
router.use((err, req, res, next) => {
  if (FRAME_PATH.test(req.path) && err?.type === 'entity.too.large') return res.status(413).json({ ok: false, error: 'too-large' });
  next(err);
});

// ---- the person ----
// A person only (a run belongs to whoever asked for it), in a workspace where the agent is on
// and runs on our servers.
const person = (req, res, next) => (req.auth?.type === 'user' && req.auth.userId ? next() : res.status(403).json({ ok: false, error: 'Sign in as a person to use the agent in the cloud' }));
const who = (req) => ({ orgId: req.orgId, userId: req.auth.userId });
const gates = [requireOrg, person];

router.post('/', ...gates, async (req, res) => {
  try {
    // Only these five fields are taken from the request. Who is asking comes from the
    // session and nothing a caller sends can replace it.
    const { instruction, targetUrl, projectId, variables, startAfter } = req.body || {};
    res.status(201).json({ ok: true, run: await cloud.start({ instruction, targetUrl, projectId, variables, startAfter, orgId: req.orgId, userId: req.auth.userId }) });
  } catch (err) { fail(res, err); }
});
router.get('/current', requireOrg, person, async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ ok: true, run: await cloud.current(who(req)) }); } catch (err) { fail(res, err); }
});
export const MAX_WAIT_SECONDS = 20;
router.get('/:id/events', requireOrg, person, async (req, res) => {
  try {
    const id = req.params.id, ask = { after: req.query.after, shotAt: req.query.shotAt };
    const viewer = typeof req.query.viewer === 'string' ? req.query.viewer.slice(0, 40) : null;
    const liveNow = () => { const s = relay.status(id, viewer); return { ...s, code: `${s.on ? 1 : 0}${s.connected ? 1 : 0}` }; };
    let r = await cloud.since(id, who(req), ask);
    if (!r) return res.status(404).json({ ok: false, error: 'Run not found' });
    // `wait`: nothing new yet, so the answer is held until there is (the runner reported,
    // the run ended, the live view came or went) or the time is up. This process is told
    // when a runner reports; once a second it also looks for itself, so a report taken by
    // another copy of the backend is still seen within that second.
    const wait = Math.min(MAX_WAIT_SECONDS, Math.max(0, Number(req.query.wait) || 0)) * 1000;
    const known = typeof req.query.ls === 'string' ? req.query.ls : null;
    const first = r;
    const news = (x) => x.events.length > 0 || !!x.shot || !x.active || x.queued !== first.queued || (known != null && liveNow().code !== known);
    if (wait && !news(r)) {
      let gone = false; res.on('close', () => { gone = true; });
      const until = Date.now() + wait;
      while (!gone && Date.now() < until) {
        await relay.wait(id, Math.min(1000, Math.max(1, until - Date.now())));
        if (gone) return;
        const next = await cloud.since(id, who(req), ask);
        if (!next) return res.status(404).json({ ok: false, error: 'Run not found' });
        r = next;
        if (news(next)) break;
      }
      if (gone) return;
    }
    const { code, ...live } = liveNow();
    res.set('Cache-Control', 'no-store').json({ ok: true, ...r, waited: wait > 0, live });
  } catch (err) { fail(res, err); }
});
// A key to the live view of this run, for the <img> that shows it. Asked for by the person
// the run belongs to (the same check as reading its events), used once, within 30 seconds.
router.post('/:id/view-ticket', requireOrg, person, async (req, res) => {
  try {
    if (!(await cloud.viewable(req.params.id, who(req)))) return res.status(404).json({ ok: false, error: 'Run not found' });
    res.set('Cache-Control', 'no-store').json({ ok: true, ...relay.mintTicket({ runId: req.params.id, orgId: req.orgId, userId: req.auth.userId }) });
  } catch (err) { fail(res, err); }
});
router.get('/:id/shot/:step', requireOrg, person, async (req, res) => {
  try { res.set('Cache-Control', 'no-store').json({ ok: true, shot: await cloud.shotOf(req.params.id, who(req), req.params.step) }); } catch (err) { fail(res, err); }
});
router.post('/:id/command', requireOrg, person, async (req, res) => {
  try { res.json(await cloud.command(req.params.id, who(req), req.body)); } catch (err) { fail(res, err); }
});
router.post('/:id/clear', requireOrg, person, async (req, res) => {
  try { res.json(await cloud.clear(req.params.id, who(req))); } catch (err) { fail(res, err); }
});

// The live view itself, for an <img>. Mounted BEFORE sign-in (app.js): the only thing that
// opens it is a ticket from the route above. Everything else on this router falls through
// to the signed-in routes.
export const liveViewRouter = Router();
liveViewRouter.get('/:id/live', (req, res) => {
  const seat = /^[0-9a-f-]{36}$/.test(req.params.id) ? relay.redeem(req.query.ticket, req.params.id) : null;
  if (!seat) return res.status(403).set('Cache-Control', 'no-store').json({ ok: false, error: 'This link to the live view is not valid any more' });
  res.status(200).set({
    'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
    'Cache-Control': 'no-store, no-transform',
    'X-Accel-Buffering': 'no',          // nginx passes each picture on as it comes
    Connection: 'close',
  });
  res.flushHeaders();
  req.socket.setNoDelay(true);
  if (!relay.attach(req.params.id, seat.viewer, res)) res.end();
});

export default router;
