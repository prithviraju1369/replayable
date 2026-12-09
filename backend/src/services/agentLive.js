// The live view of an AI agent run in the cloud: the runner sends the browser's pictures,
// this process hands each one straight on to the people watching. A relay, not a store:
//
//   - ONE picture per run is held, in memory, and the next replaces it. No picture here is
//     ever written to the database, to disk, to a log or to analytics. (The still pictures
//     of a run, which the model sees and the Activity cards open, are a different thing
//     and go where they always went: agentCloudService.)
//   - Bounded per run, by dropping and never by queueing: a picture over `maxFrameBytes`
//     or one that is not a JPEG is refused; more than `maxFps` a second are dropped; a
//     viewer whose connection is behind is skipped and gets the newest picture when it has
//     caught up.
//   - A viewer is an <img>, which cannot send a sign-in header. It shows a TICKET instead:
//     asked for by the person the run belongs to (a signed-in route), good for one run,
//     for 30 seconds, for one connection. A ticket is nothing but a key to that one
//     stream: it is not a session and no other route knows it.
//   - The runner proves the run is the one it took: the system key AND the run's live key
//     (`liveKeyFor`), which only the answer to its claim carries.
//
// ONE backend process holds all of this (pictures, tickets, the people waiting for news of
// a run). A second copy of the backend would need requests for a run to reach the copy
// that has it: route /api/agent/cloud/<run>/(frame|live|view-ticket|events) by the run id
// in the path, or put a shared relay (Redis pub/sub, say) behind this file's interface.
import crypto from 'crypto';
import { jwtSecret } from '../lib/tokens.js';

export const BOUNDARY = 'qaframe';
export const LIVE_LIMITS = {
  maxFrameBytes: Number(process.env.AGENT_LIVE_MAX_FRAME_BYTES) || 400 * 1024,
  maxFps: Number(process.env.AGENT_LIVE_MAX_FPS) || 12,
  maxViewers: 4,                 // open streams per run
  ticketSeconds: 30,
  freshMs: 6000,                 // the runner says "still here" every 2 s; older than this = no stream
  forgetMs: 3 * 60 * 1000,       // a run nothing was heard of for this long is dropped from memory
  maxStreamMs: 3 * 60 * 60 * 1000,
};

// A JPEG by content: its first and last bytes. (The pictures come from our own runner; this
// keeps anything else that reaches the route from being relayed to a person's browser.)
export function isJpeg(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 125 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9;
}

// What a runner must show, next to the system key, to send pictures for a run: derived
// from the run's id with the server's secret and given out only in the answer to a claim.
export function liveKeyFor(runId, secret = jwtSecret()) {
  return crypto.createHmac('sha256', secret).update(`agent-live:${String(runId).toLowerCase()}`).digest('hex');
}
export function liveKeyMatches(runId, given, secret = jwtSecret()) {
  const a = Buffer.from(liveKeyFor(runId, secret)), b = Buffer.from(String(given || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// One picture as a part of the stream, with the boundary of the NEXT part: a browser shows
// a part when it sees where it ends, and on a page that then stays still nothing else
// would arrive to say so.
export function framePart(jpeg, at) {
  return [Buffer.from(`Content-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\nX-Frame-At: ${at}\r\n\r\n`), jpeg, Buffer.from(`\r\n--${BOUNDARY}\r\n`)];
}

const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

export function createRelay({ limits = LIVE_LIMITS, now = () => Date.now() } = {}) {
  const runs = new Map();          // runId → { frame, sourceAt, recent[], viewers: Map<viewerId, res>, waiters: Set, ended }
  const tickets = new Map();       // sha256(ticket) → { runId, orgId, userId, viewer, expires }
  const counters = { frames: 0, bytes: 0, dropped: 0, refused: 0 };
  const of = (runId) => {
    let r = runs.get(runId);
    if (!r) { r = { frame: null, sourceAt: 0, touched: now(), recent: [], viewers: new Map(), waiters: new Set(), ended: false, frames: 0, bytes: 0, dropped: 0 }; runs.set(runId, r); }
    return r;
  };
  const write = (res, frame) => { for (const chunk of framePart(frame.jpeg, frame.at)) res.write(chunk); res.sentFrame = frame; };

  return {
    limits,
    // The runner is there and the page it shows has not changed.
    ping(runId) { const r = of(runId); if (r.ended) return { ok: false, reason: 'ended' }; r.sourceAt = r.touched = now(); return { ok: true }; },

    // One picture from the runner. → { ok } | { ok: false, reason: 'ended' | 'not-jpeg' | 'too-large' } | { ok: true, dropped: 'rate' }
    ingest(runId, jpeg, at = now()) {
      const r = of(runId);
      if (r.ended) return { ok: false, reason: 'ended' };
      if (Buffer.isBuffer(jpeg) && jpeg.length > limits.maxFrameBytes) { counters.refused += 1; return { ok: false, reason: 'too-large' }; }
      if (!isJpeg(jpeg)) { counters.refused += 1; return { ok: false, reason: 'not-jpeg' }; }
      const t = now();
      r.sourceAt = r.touched = t;
      r.recent = r.recent.filter(x => t - x < 1000);
      if (r.recent.length >= limits.maxFps) { r.dropped += 1; counters.dropped += 1; return { ok: true, dropped: 'rate' }; }
      r.recent.push(t);
      r.frame = { jpeg, at: Number(at) > 0 ? Math.round(Number(at)) : t };
      r.frames += 1; r.bytes += jpeg.length; counters.frames += 1; counters.bytes += jpeg.length;
      for (const [id, res] of r.viewers) {
        if (res.writableNeedDrain) continue;      // behind: it gets the newest picture on 'drain'
        try { write(res, r.frame); } catch { r.viewers.delete(id); }
      }
      return { ok: true };
    },

    // A ticket for one viewer of one run. The caller has already checked that this person
    // may watch this run.
    mintTicket({ runId, orgId, userId }) {
      const t = now();
      for (const [k, v] of tickets) if (v.expires <= t) tickets.delete(k);
      const ticket = `qa_view_${crypto.randomBytes(32).toString('base64url')}`;
      const viewer = crypto.randomBytes(9).toString('base64url');
      tickets.set(hash(ticket), { runId: String(runId), orgId, userId, viewer, expires: t + limits.ticketSeconds * 1000 });
      of(runId).touched = t;
      return { ticket, viewer, expiresIn: limits.ticketSeconds };
    },

    // Uses a ticket up. → { runId, orgId, userId, viewer } or null: unknown, used before,
    // too old, or presented for another run (which also uses it up).
    redeem(ticket, runId) {
      if (typeof ticket !== 'string' || !ticket.startsWith('qa_view_') || ticket.length > 200) return null;
      const key = hash(ticket), found = tickets.get(key);
      if (!found) return null;
      tickets.delete(key);
      if (found.expires <= now() || found.runId !== String(runId)) return null;
      return found;
    },

    // Opens the stream on `res` (a response whose multipart headers the caller has sent).
    attach(runId, viewer, res) {
      const r = of(runId);
      if (r.ended || r.viewers.size >= limits.maxViewers) return false;
      r.viewers.set(viewer, res); r.touched = now();
      const timer = setTimeout(() => { try { res.end(); } catch { /* gone */ } }, limits.maxStreamMs); timer.unref?.();
      res.on('close', () => { clearTimeout(timer); if (r.viewers.get(viewer) === res) r.viewers.delete(viewer); });
      res.on('drain', () => { if (r.frame && res.sentFrame !== r.frame) { try { write(res, r.frame); } catch { /* closing */ } } });
      res.write(`--${BOUNDARY}\r\n`);
      if (r.frame) write(res, r.frame);
      return true;
    },

    // What a page asks to know its stream is alive: `on` = the runner has been heard from
    // lately; `connected` = that viewer's stream is open here.
    status(runId, viewer = null) {
      const r = runs.get(runId);
      if (!r || r.ended) return { on: false, connected: false };
      return { on: now() - r.sourceAt < limits.freshMs, connected: !!viewer && r.viewers.has(viewer) };
    },

    // The run is over: its picture is dropped and its viewers are let go. Kept as "ended"
    // for a while so a late picture is refused rather than starting it again.
    end(runId) {
      const r = runs.get(runId);
      if (!r) return;
      r.ended = true; r.frame = null; r.touched = now();
      for (const res of r.viewers.values()) { try { res.end(); } catch { /* gone */ } }
      r.viewers.clear();
      for (const wake of [...r.waiters]) wake();
    },

    // Something happened to the run (the runner reported): whoever is waiting for news of
    // it is answered now instead of at their next poll.
    notify(runId) { const r = runs.get(runId); if (r) for (const wake of [...r.waiters]) wake(); },
    wait(runId, ms) {
      const r = of(runId);
      return new Promise((resolve) => {
        const done = () => { clearTimeout(timer); r.waiters.delete(done); resolve(); };
        const timer = setTimeout(done, ms);
        r.waiters.add(done);
      });
    },

    // Runs nothing was heard of for a while leave memory (called on a timer by the routes).
    sweep() {
      const t = now();
      for (const [id, r] of runs) {
        if (t - r.touched < limits.forgetMs || r.viewers.size || r.waiters.size) continue;
        runs.delete(id);
      }
      for (const [k, v] of tickets) if (v.expires <= t) tickets.delete(k);
    },

    // Numbers only, for the admin page and tests: never a picture.
    stats(runId = null) {
      if (runId) { const r = runs.get(runId); return r ? { frames: r.frames, bytes: r.bytes, dropped: r.dropped, viewers: r.viewers.size, held: r.frame ? r.frame.jpeg.length : 0 } : null; }
      let held = 0, viewers = 0;
      for (const r of runs.values()) { held += r.frame ? r.frame.jpeg.length : 0; viewers += r.viewers.size; }
      return { runs: runs.size, tickets: tickets.size, heldBytes: held, viewers, ...counters };
    },
  };
}

export const relay = createRelay();
const sweeper = setInterval(() => relay.sweep(), 60 * 1000);
sweeper.unref?.();
