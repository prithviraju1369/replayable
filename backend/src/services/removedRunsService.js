// The files of runs that are deleted with their test or their project: screenshots and stored network
// logs. The rows go by cascade, so the files would stay for ever, readable by whoever has a picture's
// address, although the person deleted the test to remove its data.
import { query } from '../db/connection.js';
import { deleteRunScreenshots, deleteObjects } from './storageService.js';

const AGAIN_AFTER_MINUTES = 10;
const AT_ONCE = 5;

/** Inside the transaction that deletes: which runs' files are to go. `where` names the runs as `r`, with `s` their test. */
export async function rememberRuns(client, where, param) {
  const { rowCount } = await client.query(
    `INSERT INTO removed_runs (run_id, log_keys, again_after)
     SELECT r.id, COALESCE((SELECT array_agg(l.storage_key) FROM run_network_logs l WHERE l.run_id = r.id AND l.storage_key IS NOT NULL), '{}'),
            -- still going, or ended a moment ago: its computer may not know yet that it is over
            CASE WHEN r.status IN ('queued','running') OR r.completed_at > NOW() - INTERVAL '2 minutes' THEN NOW() + make_interval(mins => $2::int) END
       FROM runs r JOIN sessions s ON s.id = r.session_id WHERE ${where}
     ON CONFLICT (run_id) DO NOTHING`, [param, AGAIN_AFTER_MINUTES]);
  return rowCount;
}

let going = null;
/** Removes what is due. Called right after a delete and by the reaper, so a restart in between loses nothing. */
export function cleanRemovedRuns() {
  going ||= clean().finally(() => { going = null; });
  return going;
}
async function clean() {
  let done = 0;
  for (;;) {
    const { rows } = await query(
      `SELECT run_id, log_keys, again_after FROM removed_runs
        WHERE cleaned_at IS NULL OR again_after <= NOW() ORDER BY cleaned_at NULLS FIRST, created_at LIMIT 200`);
    let removed = 0;
    for (let i = 0; i < rows.length; i += AT_ONCE) {
      await Promise.all(rows.slice(i, i + AT_ONCE).map(async (r) => {
        try {
          await deleteRunScreenshots(r.run_id);
          if (r.log_keys.length) await deleteObjects(r.log_keys);
          if (r.again_after && new Date(r.again_after) > new Date()) await query('UPDATE removed_runs SET cleaned_at = NOW() WHERE run_id = $1', [r.run_id]);
          else await query('DELETE FROM removed_runs WHERE run_id = $1', [r.run_id]);
          removed++;
        } catch (err) { console.error(`[removed runs] ${r.run_id}: ${err.message}`); }
      }));
    }
    done += removed;
    // A file store that refuses is asked again at the reaper's next round, not in a loop.
    if (rows.length < 200 || !removed) return done;
  }
}

/** Runs of these tests that are not over are stopped first, so what waits for them and their batch goes on or ends. */
export async function stopOpenRuns(where, param, by = null) {
  const { rows } = await query(`SELECT r.id FROM runs r JOIN sessions s ON s.id = r.session_id WHERE ${where} AND r.status IN ('queued','running') ORDER BY r.id`, [param]);
  if (!rows.length) return 0;
  const { stopRun } = await import('./stopService.js');
  for (const r of rows) await stopRun(r.id, by).catch(err => console.error(`[removed runs] stop ${r.id}: ${err.message}`));
  return rows.length;
}
