// replayable/backend/src/services/splitMergeService.js
import { query, withTransaction } from '../db/connection.js';
import { copySecrets } from './sessionSecrets.js';
import { validateMerge } from './mergeValidator.js';
import { buildActionsInsert } from './actionColumns.js';
import { copyAcceptedLooks } from './copyStepsService.js';

export async function splitSession(sessionId, cutPoints, childTitles = [], targetProjectIds = []) {
  const { rows: [session] } = await query(
    'SELECT id, project_id, title, status FROM sessions WHERE id = $1',
    [sessionId]
  );
  if (!session) throw new Error('Session not found');
  if (session.status !== 'completed') throw new Error(`Session is not completed (status: ${session.status})`);

  const { rows: actions } = await query(
    'SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
    [sessionId]
  );
  const N = actions.length;

  for (const pt of cutPoints) {
    if (!Number.isInteger(pt) || pt < 1 || pt >= N) {
      throw new Error(`Invalid cut point ${pt}: must be between 1 and ${N - 1} inclusive`);
    }
  }
  const sortedCuts = [...new Set(cutPoints)].sort((a, b) => a - b);
  const boundaries = [0, ...sortedCuts, N];
  const segments = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    segments.push(actions.slice(boundaries[i], boundaries[i + 1]));
  }
  const total = segments.length;

  // Validate any explicitly specified target project IDs
  const specifiedProjectIds = [...new Set(targetProjectIds.filter(Boolean))];
  if (specifiedProjectIds.length > 0) {
    const { rows: validProjects } = await query(
      'SELECT id FROM projects WHERE id = ANY($1::uuid[])',
      [specifiedProjectIds]
    );
    const validSet = new Set(validProjects.map(p => p.id));
    for (const pid of specifiedProjectIds) {
      if (!validSet.has(pid)) throw new Error(`Target project "${pid}" does not exist`);
    }
  }

  const children = [];
  const lineageIds = [];

  await withTransaction(async (client) => {
    for (let i = 0; i < segments.length; i++) {
      const segActions = segments[i];
      const title = childTitles[i] ?? `${session.title} [${i + 1}/${total}]`;

      // Each part keeps the test's "Fail a step when the page…" and how many times a failed run is
      // tried again, and the screen size the test was recorded at, as a copy does (copyStepsService), so a part
      // runs as the whole did.
      const { rows: [child] } = await client.query(
        `INSERT INTO sessions (project_id, title, status, completed_at, fail_when, retries, viewport, design_compare)
         VALUES ($1, $2, 'completed', NOW(), (SELECT fail_when FROM sessions WHERE id = $3), COALESCE((SELECT retries FROM sessions WHERE id = $3), 0), (SELECT viewport FROM sessions WHERE id = $3), (SELECT design_compare FROM sessions WHERE id = $3))
         RETURNING id, project_id, title, status, created_at, completed_at, viewport`,
        [targetProjectIds[i] || session.project_id, title, session.id]
      );
      await copySecrets(session.id, child.id, client);

      // seqFrom used for both anchorStep rewrite and lineage recording
      const seqFrom = segActions[0].sequence;
      const seqTo = segActions[segActions.length - 1].sequence;

      const lookPairs = [];
      for (let seq = 0; seq < segActions.length; seq++) {
        const src = segActions[seq];

        // Rewrite anchorStep relative to this child's 1-based sequence.
        let valueStr = src.value;
        if ((src.action_type === 'assert-network-request' || src.action_type === 'assert-network-not-called') && src.value) {
          try {
            const spec = JSON.parse(src.value);
            if (spec.anchorStep != null) {
              if (spec.anchorStep < seqFrom || spec.anchorStep > seqTo) {
                spec.anchorStep = null; // refers to a step outside this segment
              } else {
                spec.anchorStep = spec.anchorStep - (seqFrom - 1);
              }
            }
            valueStr = JSON.stringify(spec);
          } catch { /* leave unchanged on parse failure */ }
        }

        const insert = buildActionsInsert([{ src, extra: {
          session_id: child.id, sequence: seq + 1, value: valueStr,
          captured_at: src.captured_at, arrival_index: src.arrival_index, source_session_id: sessionId, source_action_id: src.id,
        } }]);
        const { rows: [made] } = await client.query(insert.sql, insert.params);
        lookPairs.push([src.id, made.id]);
      }
      // The accepted screenshots of its "looks the same" steps go with a part that stays in the project.
      if (child.project_id === session.project_id) await copyAcceptedLooks(client, lookPairs, child.project_id);

      const { rows: [lineage] } = await client.query(
        `INSERT INTO session_lineage (child_session_id, operation)
         VALUES ($1, 'split') RETURNING id`,
        [child.id]
      );
      await client.query(
        `INSERT INTO session_lineage_parents (lineage_id, parent_session_id, position, seq_from, seq_to, action_count)
         VALUES ($1, $2, 0, $3, $4, $5)`,
        [lineage.id, sessionId, seqFrom, seqTo, segActions.length]
      );

      children.push(child);
      lineageIds.push(lineage.id);
    }
  });

  return { children, lineageIds };
}

export async function mergeSessions(sessionIds, targetProjectId, title) {
  const validation = await validateMerge(sessionIds, targetProjectId);
  if (!validation.canMerge) {
    throw new Error(`Merge blocked: ${validation.blockers.map(b => b.reason).join('; ')}`);
  }

  return withTransaction(async (client) => {
    const { rows: [mergedSession] } = await client.query(
      // The merged test runs at the screen size its first part was recorded at (NULL when that part has none).
      `INSERT INTO sessions (project_id, title, status, completed_at, viewport)
       VALUES ($1, $2, 'completed', NOW(), (SELECT viewport FROM sessions WHERE id = $3))
       RETURNING id, project_id, title, status, created_at, completed_at, viewport`,
      [targetProjectId, title, sessionIds[0]]
    );
    await copySecrets(sessionIds, mergedSession.id, client);

    let globalSeq = 0;
    let cumulativeActionCount = 0;
    const parentMeta = [];

    for (let pos = 0; pos < sessionIds.length; pos++) {
      const srcId = sessionIds[pos];
      const { rows: srcActions } = await client.query(
        'SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence ASC',
        [srcId]
      );

      const seqFrom = srcActions[0]?.sequence ?? 1;
      const seqTo = srcActions[srcActions.length - 1]?.sequence ?? 1;

      const lookPairs = [];
      for (const src of srcActions) {
        globalSeq++;

        let valueStr = src.value;
        if ((src.action_type === 'assert-network-request' || src.action_type === 'assert-network-not-called') && src.value) {
          try {
            const spec = JSON.parse(src.value);
            if (spec.anchorStep != null && cumulativeActionCount > 0) {
              spec.anchorStep += cumulativeActionCount;
            }
            valueStr = JSON.stringify(spec);
          } catch { /* leave unchanged on parse failure */ }
        }

        const insert = buildActionsInsert([{ src, extra: {
          session_id: mergedSession.id, sequence: globalSeq, value: valueStr,
          captured_at: src.captured_at, arrival_index: src.arrival_index, source_session_id: srcId, source_action_id: src.id,
        } }]);
        const { rows: [made] } = await client.query(insert.sql, insert.params);
        lookPairs.push([src.id, made.id]);
      }
      // The accepted screenshots of its "looks the same" steps come along from a test of the same project.
      const { rows: [from] } = await client.query('SELECT project_id FROM sessions WHERE id = $1', [srcId]);
      if (from?.project_id === mergedSession.project_id) await copyAcceptedLooks(client, lookPairs, mergedSession.project_id);

      parentMeta.push({ srcId, pos, seqFrom, seqTo, count: srcActions.length });
      cumulativeActionCount += srcActions.length;
    }

    const { rows: [lineageRow] } = await client.query(
      `INSERT INTO session_lineage (child_session_id, operation)
       VALUES ($1, 'merge') RETURNING id`,
      [mergedSession.id]
    );

    for (const { srcId, pos, seqFrom, seqTo, count } of parentMeta) {
      await client.query(
        `INSERT INTO session_lineage_parents (lineage_id, parent_session_id, position, seq_from, seq_to, action_count)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [lineageRow.id, srcId, pos, seqFrom, seqTo, count]
      );
    }

    return { session: mergedSession, lineageId: lineageRow.id };
  });
}

export async function getSessionLineage(sessionId) {
  const { rows: [session] } = await query(
    `SELECT id, project_id, title, status, created_at, completed_at FROM sessions WHERE id = $1`,
    [sessionId]
  );
  if (!session) throw new Error('Session not found');

  const { rows: ancestorRows } = await query(
    `SELECT sl.operation, sl.created_at,
            slp.parent_session_id AS "sessionId", slp.position, slp.seq_from AS "seqFrom",
            slp.seq_to AS "seqTo", slp.action_count AS "actionCount",
            s.title
     FROM session_lineage sl
     JOIN session_lineage_parents slp ON slp.lineage_id = sl.id
     JOIN sessions s ON s.id = slp.parent_session_id
     WHERE sl.child_session_id = $1
     ORDER BY slp.position ASC`,
    [sessionId]
  );

  const { rows: descendantRows } = await query(
    `SELECT sl.operation, sl.created_at,
            sl.child_session_id AS "sessionId", slp.position, slp.seq_from AS "seqFrom",
            slp.seq_to AS "seqTo", slp.action_count AS "actionCount",
            s.title
     FROM session_lineage_parents slp
     JOIN session_lineage sl ON sl.id = slp.lineage_id
     JOIN sessions s ON s.id = sl.child_session_id
     WHERE slp.parent_session_id = $1
     ORDER BY sl.created_at ASC`,
    [sessionId]
  );

  return { session, ancestors: ancestorRows, descendants: descendantRows };
}
