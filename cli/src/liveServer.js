// The live view of an agent run on this computer: the browser's pictures as a stream the
// dashboard page shows in an <img> (multipart/x-mixed-replace). Like device evidence
// (worker.js), it is served from this machine to the page directly and never touches the
// platform. Unlike evidence it is one run's: it listens on a port of its own choosing, on
// the loopback address only, answers nothing but one unguessable path (the run's ticket),
// and is gone when the run is.
//
//   GET /live/<ticket>         the stream: the newest picture now, then each one as it comes
//   GET /live/<ticket>/state   { on, connected, frames }: what the page asks to know the
//                              stream is alive (an <img> cannot tell a still page from a dead stream)
//
// Nothing is kept: one picture in memory, replaced by the next. A viewer whose connection
// is behind gets the newest picture when it has caught up, never a queue of old ones.
import http from 'http';
import crypto from 'crypto';

export const BOUNDARY = 'qaframe';
const MAX_VIEWERS = 4;

// One picture as a part of the stream. The boundary of the NEXT part is sent with it: a
// browser shows a part when it sees where it ends, and on a page that then stays still
// nothing else would ever arrive to say so.
export function framePart(jpeg, at = Date.now()) {
  return [Buffer.from(`Content-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\nX-Frame-At: ${at}\r\n\r\n`), jpeg, Buffer.from(`\r\n--${BOUNDARY}\r\n`)];
}

const sameText = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export function startLiveServer({ host = '127.0.0.1', port = 0, ticket = crypto.randomBytes(24).toString('hex'), now = Date.now } = {}) {
  let latest = null, frames = 0, bytes = 0;
  const viewers = new Set();
  const write = (res, frame) => { for (const chunk of framePart(frame.jpeg, frame.at)) res.write(chunk); res.sentFrame = frame; };
  const server = http.createServer((req, res) => {
    // Any page the person visits can send requests to this port. Only the holder of the
    // ticket gets an answer; everything else is a plain 404, and nothing may throw.
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      const path = String(req.url || '').split('?')[0];
      const m = /^\/live\/([0-9a-f]{16,128})(\/state)?$/.exec(path);
      if (req.method !== 'GET' || !m || !sameText(m[1], ticket)) { res.statusCode = 404; return res.end('not found'); }
      if (m[2]) {
        // Read by the dashboard's script, which is on another origin; the ticket in the path is the permission.
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Content-Type', 'application/json');
        return res.end(JSON.stringify({ on: true, connected: viewers.size > 0, frames }));
      }
      if (viewers.size >= MAX_VIEWERS) { res.statusCode = 429; return res.end('too many viewers'); }
      res.writeHead(200, { 'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`, Connection: 'close' });
      req.socket.setNoDelay(true);
      res.write(`--${BOUNDARY}\r\n`);
      viewers.add(res);
      res.on('close', () => viewers.delete(res));
      res.on('drain', () => { if (latest && res.sentFrame !== latest) write(res, latest); });
      if (latest) write(res, latest);
    } catch { try { res.statusCode = 500; res.end(); } catch { /* socket gone */ } }
  });
  server.on('clientError', (_err, socket) => { try { socket.destroy(); } catch { /* already closed */ } });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const url = `http://${host}:${server.address().port}/live/${ticket}`;
      resolve({
        url, ticket, port: server.address().port,
        stats: () => ({ frames, bytes, viewers: viewers.size }),
        // The newest picture. A viewer still busy with an earlier one is skipped and gets
        // the newest when its connection has drained.
        push(jpeg, at = now()) {
          if (!Buffer.isBuffer(jpeg) || !jpeg.length) return;
          latest = { jpeg, at }; frames += 1; bytes += jpeg.length;
          for (const res of viewers) { if (res.writableNeedDrain) continue; try { write(res, latest); } catch { viewers.delete(res); } }
        },
        close() {
          latest = null;
          for (const res of viewers) { try { res.destroy(); } catch { /* gone */ } }
          viewers.clear();
          return new Promise(r => { server.close(() => r()); server.closeAllConnections?.(); });
        },
      });
    });
  });
}
