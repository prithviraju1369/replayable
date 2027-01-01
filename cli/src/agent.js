// `replayable-runner agent`: one run of the AI agent on this machine, driven over stdin / stdout by
// whatever started it (the desktop app). Not a command for people to type.
//
//   stdin, first line   { apiUrl, token, instruction, targetUrl, projectId, variables?, headless?, proxy? }
//   stdin, later lines  { cmd: "stop" } | { cmd: "resume", note? } | { cmd: "note", text }
//                       | { cmd: "confirm", exclude?: [clientId] } | { cmd: "reject" }
//   stdout              one line per event:  @@agent {"type":"…","payload":{…}}
//
// The live view (the browser's pictures as a stream) does NOT go over stdout: it is served
// from this process on the loopback address (liveServer.js) and the page is told where in
// one event, LIVE { url }. The still pictures go on as before.
//
// The session token and any values for the run arrive on stdin, never as arguments (which
// other programs on the machine could read). Nothing here holds a model key: the planner
// asks the platform.
import readline from 'node:readline';

export const MARK = '@@agent ';

// What a run needs, checked by the shared rule (runner rules.js cleanStart), plus what only
// this transport needs: where the platform is and who is signed in. → problem text or null.
export function checkConfig(c, cleanStart) {
  if (!c || typeof c !== 'object') return 'no configuration';
  if (!/^https?:\/\//.test(c.apiUrl || '')) return 'apiUrl is missing';
  if (!c.token) return 'not signed in';
  try { cleanStart(c); return null; } catch (err) { return err.message; }
}

export async function runAgentCommand({ input = process.stdin, output = process.stdout } = {}) {
  const { runSession, createPlatform } = await import('@replayable/runner/src/agent/session.js');
  const { createRunControls, parseCommand } = await import('@replayable/runner/src/agent/commands.js');
  const { cleanStart } = await import('@replayable/runner/src/agent/rules.js');
  const send = (type, payload = {}) => { output.write(`${MARK}${JSON.stringify({ type, payload })}\n`); };
  const lines = readline.createInterface({ input, crlfDelay: Infinity })[Symbol.asyncIterator]();

  const first = await lines.next();
  let config; try { config = JSON.parse(first.value); } catch { config = null; }
  const problem = checkConfig(config, cleanStart);
  if (problem) { send('ERROR', { message: problem }); return 1; }
  const start = cleanStart(config);

  // The live view, for the length of this run. Without it (the port could not be opened,
  // `live: false`, AGENT_LIVE_VIEW=off) the page shows the still pictures, as it always has.
  const { liveViewEnabled } = await import('@replayable/runner/src/agent/liveView.js');
  let live = null;
  if (config.live !== false && liveViewEnabled()) {
    try { live = await (await import('./liveServer.js')).startLiveServer(); send('LIVE', { url: live.url }); } catch { live = null; }
  }

  const controls = createRunControls(send);
  (async () => {
    for (;;) {
      const next = await lines.next();
      if (next.done) { controls.abandon(); return; }      // the app was quit
      controls.apply(parseCommand(next.value));
    }
  })().catch(() => {});

  try {
    const result = await runSession({
      platform: createPlatform(config.apiUrl, config.token), ...start,
      emit: async (type, payload) => send(type, payload), controls: controls.signals, notes: controls.notes, excluded: () => controls.excluded,
      browserOptions: { headless: config.headless === true, proxy: config.proxy || null, onFrame: live ? live.push : null, ...(config.pace === false ? { pace: false } : {}) },
    });
    return result.status === 'error' ? 1 : 0;
  } finally { await live?.close().catch(() => {}); }
}
