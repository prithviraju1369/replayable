// What a workspace may do (lib/capabilities.js). In this edition every feature is on and nothing
// is limited by count, so there is nothing to refuse; these helpers give the rest of the server
// the workspace's capabilities in one shape.
import { query } from '../db/connection.js';
import { capabilities, EDITOR_ROLES } from '../lib/capabilities.js';

/** The workspace's capabilities: the same for every workspace. */
export async function loadPlan(_orgId) {
  return capabilities();
}

/** People who change things (owner, admin, member), pending invitations to those roles included. */
export async function editorCount(orgId) {
  const { rows } = await query(
    `SELECT (SELECT COUNT(*) FROM memberships WHERE org_id = $1 AND role = ANY($2))
          + (SELECT COUNT(*) FROM invitations WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > NOW() AND role = ANY($2)) AS n`,
    [orgId, EDITOR_ROLES]);
  return Number(rows[0].n);
}

/** No count is limited: what a create may check against is "no limit". */
export async function capStatus(_orgId, cap) {
  return { cap, limit: null, used: 0, remaining: null };
}
