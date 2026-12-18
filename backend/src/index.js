import * as jira from './services/jiraService.js';
import { app } from './app.js';
import { config } from './config.js';
import { closePool, query } from './db/connection.js';
import { startLeaseReaper } from './services/jobService.js';
import { startRetentionSweeper } from './services/retentionService.js';
import { logger, initErrorTracking, installProcessHandlers } from './lib/log.js';
import { productionCheck } from './lib/productionCheck.js';

installProcessHandlers();
initErrorTracking();

// A production process refuses to start on a configuration that is unsafe to serve
// customers with (lib/productionCheck.js lists every reason); elsewhere nothing changes.
if (process.env.NODE_ENV === 'production') {
  const check = productionCheck();
  for (const w of check.warnings) logger.warn('configuration', { warning: w });
  if (!check.ok) { for (const e of check.errors) logger.error('configuration', { error: e }); console.error(`Refusing to start in production: ${check.errors.length} configuration problem(s).`); process.exit(1); }
}

const server = app.listen(config.port, async () => {
  logger.info('backend listening', { port: config.port, executionMode: process.env.EXECUTION_MODE || 'queue' });
  startLeaseReaper();
  if (process.env.RETENTION_SWEEPER !== 'off') startRetentionSweeper();
  // AI summaries of runs are written in the background (services/runAiService.js).
  import('./services/runAiService.js').then(m => m.startAiWorker()).catch(err => logger.warn('ai worker not started', { error: err.message }));
  // Figma tokens saved before migration 088 are plain text; encrypt them now (idempotent).
  import('./services/projectService.js').then(m => m.encryptPlainFigmaTokens()).then(r => r.found && logger.info('figma tokens encrypted', { encrypted: r.encrypted, cleared: r.cleared })).catch(err => logger.warn('figma token encryption failed', { error: err.message }));
  // Tests recorded before page elements existed get theirs (services/pageElementService.js; nothing to do after the first time).
  import('./services/pageElementService.js').then(m => m.linkEveryWorkspace()).then(n => n && logger.info('page elements linked', { steps: n })).catch(err => logger.warn('page elements not linked', { error: err.message }));
  // What became of the emails the app sent (services/emailDelivery.js).
  if (process.env.EMAIL_DELIVERY !== 'off') import('./services/emailDelivery.js').then(m => m.startEmailDelivery()).catch(err => logger.warn('email delivery not started', { error: err.message }));
  // Analytics events are kept for about 13 months.
  const sweepAnalytics = () => import('./services/analyticsService.js').then(m => m.sweep()).then(n => n && logger.info('analytics sweep', { removed: n })).catch(err => logger.warn('analytics sweep failed', { error: err.message }));
  setTimeout(sweepAnalytics, 60_000).unref(); setInterval(sweepAnalytics, 24 * 60 * 60 * 1000).unref();
  const sweepOauth = () => import('./services/oauthService.js').then(m => m.sweep()).catch(err => logger.warn('oauth sweep failed', { error: err.message }));
  setTimeout(sweepOauth, 90_000).unref(); setInterval(sweepOauth, 24 * 60 * 60 * 1000).unref();
  const sweepJira = () => jira.sweep().catch((err) => console.error('jira sweep failed:', err.message));
  setTimeout(sweepJira, 120_000).unref(); setInterval(sweepJira, 60 * 60 * 1000).unref();
  // The line on each story in Jira (services/jiraLinesService.js).
  if (process.env.JIRA_LINES !== 'off') import('./services/jiraLinesService.js').then(m => m.startJiraLines()).catch(err => logger.warn('jira lines not started', { error: err.message }));
  // Finished batches to Zephyr (services/zephyrService.js).
  if (process.env.ZEPHYR_SEND !== 'off') import('./services/zephyrService.js').then(m => m.startZephyr()).catch(err => logger.warn('zephyr not started', { error: err.message }));
  // Jira bugs for the failed tests of a batch whose starter asked for them (services/jiraAutoBugService.js).
  if (process.env.JIRA_AUTO_BUGS !== 'off') import('./services/jiraAutoBugService.js').then(m => m.startAutoBugs()).catch(err => logger.warn('automatic bugs not started', { error: err.message }));
  // Any run left in 'running' state at startup was orphaned by a prior crash.
  try {
    // Only runs nobody is working on: one with a live job lease belongs to a worker that is
    // still going (this used to fail every tenant's running runs on each restart, and on
    // each new instance of a multi-instance deployment).
    const { rowCount } = await query(
      `UPDATE runs r SET status = 'failed', completed_at = NOW(), failure_reason = COALESCE(failure_reason, 'The run was interrupted')
       WHERE r.status = 'running' AND COALESCE(r.execution, '') <> 'browser'
         AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id AND j.status IN ('queued','leased','running'))
         AND r.started_at < NOW() - interval '10 minutes'`
    );
    if (rowCount > 0) console.log(`Recovered ${rowCount} orphaned run(s) → failed`);
  } catch (err) {
    console.error('Startup orphan-run cleanup failed:', err.message);
  }
});

process.on('SIGTERM', async () => {
  server.close();
  await closePool();
  process.exit(0);
});
