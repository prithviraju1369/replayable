import { query } from '../db/connection.js';

export async function generateReport(runId) {
  const results = await query(
    `SELECT rr.status, rr.visual_comparison, rr.error_message, rr.action_id,
            COALESCE(rr.action_snapshot->>'action_type', a.action_type) AS action_type
     FROM run_results rr
     LEFT JOIN actions a ON a.id = rr.action_id
     WHERE rr.run_id = $1`,
    [runId]
  );

  const rows = results.rows;
  const totalSteps = rows.length;
  const passedSteps = rows.filter(r => r.status === 'passed').length;
  const failedSteps = rows.filter(r => r.status === 'failed').length;

  // Functional: exclude visual-check and spacing-check
  const functionalRows = rows.filter(r => r.action_type !== 'visual-check' && r.action_type !== 'spacing-check');
  const functionalPassRate = functionalRows.length > 0
    ? Math.round((functionalRows.filter(r => r.status === 'passed').length / functionalRows.length) * 10000) / 100
    : 0;

  // Visual checks
  const visualChecks = rows.filter(r => r.action_type === 'visual-check' && r.visual_comparison !== null);
  const visualChecksCount = visualChecks.length;
  let visualMatchScore = 0;
  if (visualChecksCount > 0) {
    const totalScore = visualChecks.reduce((sum, r) => sum + (r.visual_comparison?.matchScore || 0), 0);
    visualMatchScore = Math.round((totalScore / visualChecksCount) * 100) / 100;
  }

  // Spacing checks
  const spacingRows = rows.filter(r => r.action_type === 'spacing-check');
  const spacingPassRate = spacingRows.length > 0
    ? Math.round((spacingRows.filter(r => r.status === 'passed').length / spacingRows.length) * 10000) / 100
    : 0;

  const topFailures = rows
    .filter(r => r.status === 'failed')
    .slice(0, 5)
    .map(r => ({ actionId: r.action_id, error: r.error_message || 'Unknown error' }));

  const mismatchCounts = {};
  for (const vc of visualChecks) {
    for (const m of vc.visual_comparison?.mismatches || []) {
      mismatchCounts[m.property] = (mismatchCounts[m.property] || 0) + 1;
    }
  }
  const visualMismatches = Object.entries(mismatchCounts)
    .map(([property, count]) => ({ property, count }))
    .sort((a, b) => b.count - a.count);

  const summary = { topFailures, visualMismatches, spacingPassRate };

  const report = await query(
    `INSERT INTO reports (run_id, functional_pass_rate, visual_match_score,
       total_steps, passed_steps, failed_steps, visual_checks_count, summary)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING *`,
    [runId, functionalPassRate, visualMatchScore, totalSteps, passedSteps, failedSteps, visualChecksCount, JSON.stringify(summary)]
  );

  return report.rows[0];
}

export async function getReportByRun(runId) {
  const result = await query('SELECT * FROM reports WHERE run_id = $1', [runId]);
  return result.rows[0] || null;
}

export async function deleteReport(runId) {
  await query('DELETE FROM reports WHERE run_id = $1', [runId]);
}

export async function getRunStatus(runId) {
  const result = await query('SELECT status FROM runs WHERE id = $1', [runId]);
  return result.rows[0] || null;
}
