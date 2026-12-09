// The live view of the agent's browser: a continuous picture for the person watching, next
// to (never instead of) the still pictures the model is given.
//
//   LiveView        Chromium's own screencast of the tab the agent is on (CDP), handed on
//                   as JPEG frames. Chromium only produces a frame when the page changes,
//                   so a still page costs almost nothing; while something moves the frames
//                   are held to about ten a second.
//   pointerPath     the points the mouse passes on its way to an element.
//   typingPlan      how much of a typed value is shown character by character.
//   createFramePoster   the cloud transport: frames go to the platform over one kept-alive
//                   connection, the newest replacing any that is still waiting.
//
// Everything here is for the person watching the run. None of it is what a test records or
// what the model sees, and none of it is there to make the browser look like a person to a
// site: the pace is chosen so a human eye can follow, and the browser still says it is automated.

export const LIVE_DEFAULTS = { maxWidth: 1280, maxHeight: 800, quality: 60, minGapMs: 100 };
// AGENT_LIVE_VIEW=off: no stream at all (stills only), on any transport.
export const liveViewEnabled = (env = process.env) => String(env.AGENT_LIVE_VIEW || '').toLowerCase() !== 'off';

// ── the pointer ──
// From where the mouse is to where it is going, as the points of a straight line passed
// with a gentle start and stop, about 60 a second, over 250 ms (a short hop) to 400 ms
// (across the window). Nothing when it is already there.
export const POINTER = { minMs: 250, maxMs: 400, stepMs: 16, farPx: 1000 };
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
export function pointerPath(from, to, { minMs = POINTER.minMs, maxMs = POINTER.maxMs, stepMs = POINTER.stepMs, farPx = POINTER.farPx } = {}) {
  const ok = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y);
  if (!ok(to)) return { points: [], stepMs, durationMs: 0 };
  if (!ok(from)) return { points: [{ x: to.x, y: to.y }], stepMs, durationMs: 0 };
  const dx = to.x - from.x, dy = to.y - from.y, distance = Math.hypot(dx, dy);
  if (distance < 2) return { points: [], stepMs, durationMs: 0 };
  const durationMs = Math.round(minMs + (maxMs - minMs) * Math.min(1, distance / farPx));
  const steps = Math.max(2, Math.round(durationMs / stepMs));
  const points = [];
  for (let i = 1; i < steps; i++) { const t = ease(i / steps); points.push({ x: Math.round((from.x + dx * t) * 10) / 10, y: Math.round((from.y + dy * t) * 10) / 10 }); }
  points.push({ x: to.x, y: to.y });      // it ends exactly on the target
  return { points, stepMs, durationMs };
}

// A point inside the window: an element that is partly outside still gets a pointer the
// person can see.
export function clampToViewport(point, viewport) {
  if (!viewport) return point;
  return { x: Math.min(Math.max(point.x, 1), Math.max(1, viewport.width - 1)), y: Math.min(Math.max(point.y, 1), Math.max(1, viewport.height - 1)) };
}

// ── typing ──
// The beginnings of a value that are shown one after another before the whole value is
// set: one more character every `msPerChar`, for at most `maxMs`. A longer value shows its
// first characters that way and the rest arrives at once with the real fill. The whole
// value itself is never in the list: setting it is the engine's own `fill`.
export const TYPING = { msPerChar: 25, maxMs: 1500 };
export function typingPlan(value, { msPerChar = TYPING.msPerChar, maxMs = TYPING.maxMs } = {}) {
  const chars = Array.from(String(value ?? ''));
  const shown = Math.max(0, Math.min(chars.length - 1, Math.floor(maxMs / msPerChar)));
  const prefixes = [];
  for (let k = 1; k <= shown; k++) prefixes.push(chars.slice(0, k).join(''));
  return { prefixes, delayMs: msPerChar, durationMs: prefixes.length * msPerChar };
}

// ── the stream ──
// Frames are passed on at most one per `minGapMs`. A frame that arrives sooner waits (the
// newest replaces it) and goes out when the gap has passed, so the last picture of a burst
// is never lost: what the person ends up looking at is what the page ended up showing.
export function createFrameGate(onFrame, { minGapMs = LIVE_DEFAULTS.minGapMs, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  let last = -Infinity, held = null, timer = null, closed = false;
  const out = (frame) => { last = now(); try { onFrame(frame.data, frame.at); } catch { /* the view is best-effort */ } };
  return {
    offer(data, at = now()) {
      if (closed) return;
      const wait = last + minGapMs - now();
      if (wait <= 0 && !timer) return out({ data, at });
      held = { data, at };
      if (!timer) { timer = setTimer(() => { timer = null; const h = held; held = null; if (h && !closed) out(h); }, Math.max(1, wait)); timer?.unref?.(); }
    },
    close() { closed = true; held = null; if (timer) clearTimer(timer); timer = null; },
  };
}

export class LiveView {
  // `onFrame(jpegBuffer, takenAtMs)`.
  constructor({ onFrame, maxWidth = LIVE_DEFAULTS.maxWidth, maxHeight = LIVE_DEFAULTS.maxHeight, quality = LIVE_DEFAULTS.quality, minGapMs = LIVE_DEFAULTS.minGapMs, now = Date.now } = {}) {
    this.options = { maxWidth, maxHeight, quality };
    this.gate = createFrameGate(onFrame, { minGapMs, now });
    this.page = null; this.session = null; this.generation = 0; this.frames = 0;
  }

  // Shows this tab from now on (the agent's first page, a tab it switched to, the one left
  // when a tab closed). The tab shown before stops being recorded.
  async follow(page) {
    if (page === this.page) return;
    const mine = ++this.generation;
    const before = this.session;
    this.page = page; this.session = null;
    if (before) { before.send('Page.stopScreencast').catch(() => {}); before.detach().catch(() => {}); }
    if (!page) return;
    try {
      const session = await page.context().newCDPSession(page);
      if (mine !== this.generation) { session.detach().catch(() => {}); return; }
      this.session = session;
      session.on('Page.screencastFrame', (frame) => {
        // Chromium waits for the acknowledgement before it produces the next frame.
        session.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
        if (this.session !== session) return;
        this.frames += 1;
        const taken = Number(frame.metadata?.timestamp) > 0 ? Math.round(frame.metadata.timestamp * 1000) : Date.now();
        this.gate.offer(Buffer.from(frame.data, 'base64'), taken);
      });
      await session.send('Page.startScreencast', { format: 'jpeg', quality: this.options.quality, maxWidth: this.options.maxWidth, maxHeight: this.options.maxHeight, everyNthFrame: 1 });
    } catch { /* a tab that is closing, or a browser without the screencast: stills only */ }
  }

  async stop() {
    this.generation += 1;
    const session = this.session;
    this.page = null; this.session = null;
    this.gate.close();
    if (session) { try { await session.send('Page.stopScreencast'); } catch { /* gone */ } try { await session.detach(); } catch { /* gone */ } }
  }
}

// ── the cloud transport ──
// Frames to the platform: POST <url> with the frame as the body. One request at a time on
// a connection that stays open; while one is on its way only the NEWEST waiting frame is
// kept (never a queue, so the view cannot fall behind). A quiet page sends a small "still
// here" every `idleMs`, which is how the platform tells a still page from a dead stream.
// A platform without the route (an older one), or a run that has ended, switches it off;
// repeated failures pause it. None of this can fail or slow the run.
export function createFramePoster({ url, headers = {}, fetchFn = fetch, idleMs = 2000, now = Date.now, setTimer = setInterval, clearTimer = clearInterval, timeoutMs = 5000 } = {}) {
  let busy = false, held = null, failures = 0, pausedUntil = 0, off = false, stopped = false, lastSent = 0;
  const stats = { sent: 0, bytes: 0, replaced: 0, failed: 0 };
  async function send(data, at) {
    busy = true;
    try {
      const idle = !data;
      const res = await fetchFn(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/jpeg', ...(idle ? { 'X-Live-Idle': '1' } : { 'X-Frame-At': String(at) }) }, body: idle ? undefined : data, signal: AbortSignal.timeout(timeoutMs) });
      try { await res.arrayBuffer?.(); } catch { /* nothing to read */ }      // the connection is free for the next frame
      if (res.status === 404 || res.status === 410 || res.status === 403) off = true;
      else if (!res.ok) throw new Error(`frame → ${res.status}`);
      failures = 0;
      if (!idle) { stats.sent += 1; stats.bytes += data.length; }
    } catch { failures += 1; stats.failed += 1; if (failures >= 5) { pausedUntil = now() + 15000; failures = 0; } }
    finally {
      busy = false; lastSent = now();
      if (held && !stopped && !off && now() >= pausedUntil) { const h = held; held = null; send(h.data, h.at); } else held = null;
    }
  }
  const beat = setTimer(() => { if (!stopped && !off && !busy && now() >= pausedUntil && now() - lastSent >= idleMs) send(null, now()); }, Math.max(250, Math.round(idleMs / 2)));
  beat?.unref?.();
  return {
    stats,
    push(data, at = now()) {
      if (stopped || off || now() < pausedUntil) return;
      if (busy) { if (held) stats.replaced += 1; held = { data, at }; return; }
      send(data, at);
    },
    stop() { stopped = true; held = null; clearTimer(beat); },
  };
}
