// The live view of an agent run on this computer: served on the loopback address, behind
// the run's own ticket, for as long as the run lasts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startLiveServer, framePart, BOUNDARY } from './liveServer.js';

const jpeg = (size = 2000, mark = 1) => { const b = Buffer.alloc(size, mark); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[size - 2] = 0xff; b[size - 1] = 0xd9; return b; };
const until = async (fn, ms = 2000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise(r => setTimeout(r, 10)); } return false; };
function watch(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      const seen = { status: res.statusCode, type: res.headers['content-type'], pictures: [], ended: false, req };
      let buf = Buffer.alloc(0);
      res.on('data', (d) => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
          const head = buf.indexOf('\r\n\r\n'); if (head < 0) break;
          const m = /Content-Length: (\d+)/.exec(buf.subarray(0, head).toString()); if (!m) { buf = buf.subarray(head + 4); continue; }
          const start = head + 4, end = start + Number(m[1]); if (buf.length < end) break;
          seen.pictures.push(Buffer.from(buf.subarray(start, end))); buf = buf.subarray(end);
        }
      });
      res.on('close', () => { seen.ended = true; });
      if (res.statusCode !== 200) res.resume();
      resolve(seen);
    });
    req.on('error', () => {});
  });
}

test('the stream is on the loopback address only, at an address nobody can guess', async () => {
  const live = await startLiveServer();
  try {
    assert.match(live.url, /^http:\/\/127\.0\.0\.1:\d+\/live\/[0-9a-f]{48}$/);
    const other = await startLiveServer();
    assert.notEqual(other.ticket, live.ticket, 'a new ticket for every run');
    await other.close();
    const origin = `http://127.0.0.1:${live.port}`;
    // One digit off, whatever the last one is: a fixed digit is the right address one time in sixteen.
    const oneOff = live.ticket.slice(0, -1) + (live.ticket.endsWith('0') ? '1' : '0');
    for (const path of ['/', '/live', '/live/', `/live/${'0'.repeat(48)}`, `/live/${oneOff}`, `/live/${live.ticket}/other`, `/${live.ticket}`, '/live/%zz', `/live/${live.ticket.toUpperCase()}x`]) {
      assert.equal((await fetch(origin + path)).status, 404, path);
    }
    assert.equal((await fetch(live.url, { method: 'POST' })).status, 404, 'reading only');
  } finally { await live.close(); }
});

test('a viewer gets the newest picture at once and each one after it; the page can ask whether it is alive', async () => {
  const live = await startLiveServer();
  try {
    assert.deepEqual(await (await fetch(`${live.url}/state`)).json(), { on: true, connected: false, frames: 0 });
    live.push(jpeg(1000, 1)); live.push(jpeg(1500, 2));
    const seen = await watch(live.url);
    assert.equal(seen.status, 200); assert.equal(seen.type, `multipart/x-mixed-replace; boundary=${BOUNDARY}`);
    assert.ok(await until(() => seen.pictures.length === 1));
    assert.equal(seen.pictures[0][10], 2, 'the newest, not everything that came before');
    live.push(jpeg(1200, 3));
    assert.ok(await until(() => seen.pictures.length === 2)); assert.equal(seen.pictures[1][10], 3);
    const state = await fetch(`${live.url}/state`);
    assert.equal(state.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await state.json(), { on: true, connected: true, frames: 3 });
    live.push('not a buffer'); live.push(Buffer.alloc(0));
    assert.equal(live.stats().frames, 3);
    seen.req.destroy();
    assert.ok(await until(() => live.stats().viewers === 0));
  } finally { await live.close(); }
});

test('when the run is over the stream ends and the address answers nothing', async () => {
  const live = await startLiveServer();
  live.push(jpeg());
  const seen = await watch(live.url);
  await live.close();
  assert.ok(await until(() => seen.ended), 'the viewer is let go');
  await assert.rejects(fetch(`${live.url}/state`), 'nothing listens there any more');
});

test('a picture is written with the boundary that ends it', () => {
  const parts = framePart(jpeg(300), 99);
  assert.match(String(parts[0]), /Content-Length: 300\r\nX-Frame-At: 99\r\n\r\n$/);
  assert.equal(String(parts[2]), `\r\n--${BOUNDARY}\r\n`);
});
