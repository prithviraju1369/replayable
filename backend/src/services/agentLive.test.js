// The live view's relay: what it takes, what it drops, who a ticket lets in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRelay, isJpeg, liveKeyFor, liveKeyMatches, framePart, BOUNDARY } from './agentLive.js';

const RUN = '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10', OTHER = '7c1d3e90-5a44-4f0e-8a6b-2f9d1c0e4b77';
// A picture of `size` bytes that begins and ends as a JPEG does; `mark` tells two apart.
const jpeg = (size = 2000, mark = 1) => { const b = Buffer.alloc(size, mark); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[size - 2] = 0xff; b[size - 1] = 0xd9; return b; };
// A stand-in for a viewer's response: collects what is written, can be "behind".
function viewerRes() {
  const res = new EventEmitter();
  res.chunks = []; res.writableNeedDrain = false; res.ended = false;
  res.write = (c) => { res.chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)); return !res.writableNeedDrain; };
  res.end = () => { res.ended = true; res.emit('close'); };
  res.pictures = () => res.chunks.filter(c => isJpeg(c));
  return res;
}
function clock(start = 1_000_000) { let t = start; const now = () => t; now.add = (ms) => { t += ms; }; return now; }

test('only a JPEG within the size limit is taken; anything else is refused and never relayed', () => {
  const relay = createRelay({ limits: { maxFrameBytes: 5000, maxFps: 50, maxViewers: 4, ticketSeconds: 30, freshMs: 6000, forgetMs: 1000, maxStreamMs: 1e6 }, now: clock() });
  const res = viewerRes(); relay.attach(RUN, 'v1', res);
  assert.deepEqual(relay.ingest(RUN, jpeg(2000)), { ok: true });
  assert.deepEqual(relay.ingest(RUN, jpeg(5001)), { ok: false, reason: 'too-large' });
  assert.deepEqual(relay.ingest(RUN, Buffer.from('<html><script>alert(1)</script></html>'.repeat(10))), { ok: false, reason: 'not-jpeg' });
  assert.deepEqual(relay.ingest(RUN, Buffer.from('GIF89a' + 'x'.repeat(300))), { ok: false, reason: 'not-jpeg' });
  assert.deepEqual(relay.ingest(RUN, 'data:image/jpeg;base64,AAAA'), { ok: false, reason: 'not-jpeg' });
  assert.deepEqual(relay.ingest(RUN, Buffer.alloc(0)), { ok: false, reason: 'not-jpeg' });
  assert.equal(res.pictures().length, 1, 'the viewer got the one real picture and nothing else');
  assert.equal(isJpeg(jpeg(125)), true); assert.equal(isJpeg(jpeg(60)), false);
});

test('more pictures a second than the limit are dropped, not queued; a second later they flow again', () => {
  const now = clock();
  const relay = createRelay({ limits: { maxFrameBytes: 5000, maxFps: 10, maxViewers: 4, ticketSeconds: 30, freshMs: 6000, forgetMs: 1000, maxStreamMs: 1e6 }, now });
  const res = viewerRes(); relay.attach(RUN, 'v1', res);
  const outcomes = [];
  for (let i = 0; i < 25; i++) { outcomes.push(relay.ingest(RUN, jpeg(1000, i + 1))); now.add(10); }      // 25 in a quarter of a second
  assert.equal(outcomes.filter(o => o.ok && !o.dropped).length, 10);
  assert.equal(outcomes.filter(o => o.dropped === 'rate').length, 15);
  assert.equal(res.pictures().length, 10);
  assert.equal(relay.stats(RUN).dropped, 15);
  now.add(1000);
  assert.deepEqual(relay.ingest(RUN, jpeg(1000, 99)), { ok: true });
  // another run has its own allowance
  assert.deepEqual(relay.ingest(OTHER, jpeg(1000)), { ok: true });
});

test('one picture is held per run, and a viewer that is behind gets the newest, never a backlog', () => {
  const relay = createRelay({ now: clock() });
  const res = viewerRes(); relay.attach(RUN, 'v1', res);
  relay.ingest(RUN, jpeg(1000, 1));
  res.writableNeedDrain = true;                    // its connection is full
  relay.ingest(RUN, jpeg(1000, 2)); relay.ingest(RUN, jpeg(1000, 3)); relay.ingest(RUN, jpeg(1000, 4));
  assert.equal(res.pictures().length, 1, 'nothing was written while it was behind');
  assert.equal(relay.stats(RUN).held, 1000, 'one picture in memory, whatever came');
  res.writableNeedDrain = false; res.emit('drain');
  assert.equal(res.pictures().length, 2);
  assert.equal(res.pictures()[1][10], 4, 'and it is the newest one');
  res.emit('drain');
  assert.equal(res.pictures().length, 2, 'a picture it already has is not sent again');
  // someone who joins later sees the current picture at once
  const late = viewerRes(); relay.attach(RUN, 'v2', late);
  assert.equal(late.pictures().length, 1); assert.equal(late.pictures()[0][10], 4);
  assert.equal(String(late.chunks[0]), `--${BOUNDARY}\r\n`);
});

test('each picture is written with the boundary that ends it, so a browser shows it at once', () => {
  const parts = framePart(jpeg(300), 1234);
  assert.match(String(parts[0]), /^Content-Type: image\/jpeg\r\nContent-Length: 300\r\nX-Frame-At: 1234\r\n\r\n$/);
  assert.equal(String(parts[2]), `\r\n--${BOUNDARY}\r\n`);
});

test('a ticket opens one run, once, for a short time, and is nothing else', () => {
  const now = clock();
  const relay = createRelay({ now });
  const a = relay.mintTicket({ runId: RUN, orgId: 'org-a', userId: 'ada' });
  assert.match(a.ticket, /^qa_view_[A-Za-z0-9_-]{40,}$/); assert.equal(a.expiresIn, 30);
  assert.deepEqual(relay.redeem(a.ticket, RUN), { runId: RUN, orgId: 'org-a', userId: 'ada', viewer: a.viewer, expires: now() + 30000 });
  assert.equal(relay.redeem(a.ticket, RUN), null, 'used once');

  const b = relay.mintTicket({ runId: RUN, orgId: 'org-a', userId: 'ada' });
  assert.equal(relay.redeem(b.ticket, OTHER), null, 'not for another run');
  assert.equal(relay.redeem(b.ticket, RUN), null, 'and trying it there used it up');

  const c = relay.mintTicket({ runId: RUN, orgId: 'org-a', userId: 'ada' });
  now.add(30001);
  assert.equal(relay.redeem(c.ticket, RUN), null, 'too old');

  for (const junk of ['', null, undefined, 'qa_view_', 'qa_view_guess', 'Bearer x', ['qa_view_x'], { ticket: 1 }, `qa_view_${'a'.repeat(400)}`]) assert.equal(relay.redeem(junk, RUN), null);
  assert.notEqual(relay.mintTicket({ runId: RUN }).ticket, relay.mintTicket({ runId: RUN }).ticket);
  assert.equal(relay.stats().tickets <= 3, true, 'expired tickets do not pile up');
});

test('the page can tell a live stream from a dead one: the runner was heard lately, and its own connection is open', () => {
  const now = clock();
  const relay = createRelay({ now });
  assert.deepEqual(relay.status(RUN, 'v1'), { on: false, connected: false });
  relay.ingest(RUN, jpeg());
  assert.deepEqual(relay.status(RUN, 'v1'), { on: true, connected: false });
  const res = viewerRes(); relay.attach(RUN, 'v1', res);
  assert.deepEqual(relay.status(RUN, 'v1'), { on: true, connected: true });
  assert.deepEqual(relay.status(RUN, 'someone-else'), { on: true, connected: false });
  now.add(4000); relay.ping(RUN); now.add(4000);
  assert.equal(relay.status(RUN, 'v1').on, true, 'a still page says "still here"');
  now.add(6001);
  assert.equal(relay.status(RUN, 'v1').on, false, 'a runner that went quiet is not a stream');
  res.emit('close');
  assert.equal(relay.status(RUN, 'v1').connected, false);
});

test('a run that is over lets its viewers go, drops its picture and takes no more', () => {
  const relay = createRelay({ now: clock() });
  const res = viewerRes(); relay.attach(RUN, 'v1', res); relay.ingest(RUN, jpeg());
  relay.end(RUN);
  assert.equal(res.ended, true);
  assert.deepEqual(relay.ingest(RUN, jpeg()), { ok: false, reason: 'ended' });
  assert.deepEqual(relay.ping(RUN), { ok: false, reason: 'ended' });
  assert.equal(relay.stats(RUN).held, 0);
  assert.equal(relay.attach(RUN, 'v2', viewerRes()), false);
  assert.deepEqual(relay.status(RUN, 'v1'), { on: false, connected: false });
});

test('viewers of one run are limited, and a run nobody heard of leaves memory', () => {
  const now = clock();
  const relay = createRelay({ limits: { maxFrameBytes: 5000, maxFps: 10, maxViewers: 2, ticketSeconds: 30, freshMs: 6000, forgetMs: 60000, maxStreamMs: 1e6 }, now });
  const first = viewerRes();
  assert.equal(relay.attach(RUN, 'a', first), true); assert.equal(relay.attach(RUN, 'b', viewerRes()), true);
  assert.equal(relay.attach(RUN, 'c', viewerRes()), false);
  relay.ingest(OTHER, jpeg());
  now.add(60001); relay.sweep();
  assert.equal(relay.stats(OTHER), null, 'forgotten');
  assert.ok(relay.stats(RUN), 'a run someone is watching is kept');
});

test('someone waiting for news of a run is told when the runner reports, or when the time is up', async () => {
  const relay = createRelay();
  let told = false;
  const waiting = relay.wait(RUN, 5000).then(() => { told = true; });
  relay.notify(OTHER); await new Promise(r => setImmediate(r));
  assert.equal(told, false, 'news of another run is not news of this one');
  relay.notify(RUN); await waiting;
  assert.equal(told, true);
  const t = Date.now(); await relay.wait(RUN, 30);
  assert.ok(Date.now() - t >= 25);
});

test('the live key belongs to one run and one server secret', () => {
  const key = liveKeyFor(RUN, 'a'.repeat(40));
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(liveKeyMatches(RUN, key, 'a'.repeat(40)), true);
  assert.equal(liveKeyMatches(OTHER, key, 'a'.repeat(40)), false, 'not another run');
  assert.equal(liveKeyMatches(RUN, key, 'b'.repeat(40)), false, 'not another server');
  for (const junk of ['', null, undefined, 'x', key.slice(1)]) assert.equal(liveKeyMatches(RUN, junk, 'a'.repeat(40)), false);
});
