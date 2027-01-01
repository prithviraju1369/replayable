// Is anything there that can take a run? The server's own runners ask for work every couple of
// seconds and report every 30 s while they run a test, so RUNNER_SILENCE_SECONDS of silence means
// none is running. A run only they could take would then wait unseen: it is refused instead, with
// the reason (409 NO_WORKER), and the dashboard says so before anybody presses Run (GET /run-route).
import { query } from '../db/connection.js';
import { routeJob } from '../lib/runRoute.js';
import { listComputers } from './jobService.js';
import { RUNNER_SILENCE_SECONDS } from '../routes/status.js';

export const deps = { query: (...a) => query(...a), listComputers: (...a) => listComputers(...a) };

// RUNNERS_ON_DEMAND=true: runners are started when runs wait for them (autoscaling), so none being
// there now is no reason to refuse. Runs posted straight to a runner (EXECUTION_MODE=push) ask nobody.
export async function serverRunnerOnline(env = process.env) {
  if (String(env.RUNNERS_ON_DEMAND || '').toLowerCase() === 'true' || env.EXECUTION_MODE === 'push') return true;
  const { rows } = await deps.query(
    `SELECT EXISTS (SELECT 1 FROM workers WHERE org_id IS NULL AND kind = 'hosted' AND last_seen_at > NOW() - make_interval(secs => $1)) AS online`, [RUNNER_SILENCE_SECONDS]);
  return rows[0]?.online === true;
}

const START_IT = 'The person who runs this server can start it: docker compose up -d runner.';
export const RUNNER_OFF = `The server's own runner is not running. ${START_IT}`;

/** May this run be started? → { refusal: null | the body of a 409, waitsForComputer: it waits until a
 *  computer that is known but not online is opened }. `scope`: lib/runRoute.js testScope. */
export async function canBeTaken({ orgId, auth = null, execution = 'auto', scope = 'public', proxy = false }, env = process.env) {
  const open = { refusal: null, waitsForComputer: false };
  if (auth?.type === 'system') return open;
  const serverMay = execution === 'hosted' || (execution !== 'local' && routeJob({ execution, hostedFeature: true, cloudAllowed: true, sharing: true, scope, proxy }).cloud === null);
  if (serverMay && await serverRunnerOnline(env)) return open;
  const refuse = (error) => ({ refusal: { ok: false, code: 'NO_WORKER', error }, waitsForComputer: false });
  if (execution === 'hosted') return refuse(`Nothing can run this now. ${RUNNER_OFF}`);
  const computers = await deps.listComputers(orgId);
  if (computers.some(c => c.online)) return open;
  if (serverMay) return refuse(`Nothing can run this now: no computer of your workspace is online, and the server's own runner is not running. Open the Replayable desktop app on your computer, or start the runner. ${START_IT}`);
  if (computers.length) return { refusal: null, waitsForComputer: true };
  const why = scope === 'loopback' ? 'This test opens a site on your own computer (localhost), so only that computer can run it, and'
    : scope === 'private' ? 'This test opens a site on your own network, so only a computer there can run it, and' : 'Nothing can run this yet:';
  return refuse(`${why} no computer of your workspace is connected. Open the Replayable desktop app on your computer and run the test again.`);
}
