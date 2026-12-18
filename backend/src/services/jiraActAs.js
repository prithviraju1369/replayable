// Whether something may still be done in a person's name, later, without them at the screen: a bug made
// in Jira as the person who asked for it when they started a batch (services/jiraAutoBugService.js).
import { query } from '../db/connection.js';
import { inviteOnly } from '../lib/access.js';
import { settle } from './accessService.js';

/**
 * May anything still be done in this person's name in this workspace? A member who is no viewer, who
 * has access to Replayable, who did not sign out everywhere since `since`, and who could sign in
 * here today (a workspace that requires single sign-on lets only owners in without it).
 * → null, or our code for why not
 */
export async function mayActAs(orgId, userId, since) {
  const { rows: [m] } = await query(
    `SELECT m.role, u.access_status, u.sessions_valid_after,
            EXISTS (SELECT 1 FROM sso_configs c WHERE c.org_id = m.org_id AND c.require_sso) AS sso_required
       FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND m.user_id = $2`, [orgId, userId]);
  if (!m || m.role === 'viewer') return 'NOT_A_MEMBER';
  // A person an administrator removed never acts, also while sign-up is open (middleware/access.js).
  if (m.access_status === 'declined' || (inviteOnly() && m.access_status !== 'approved' && (await settle(userId)) !== 'approved')) return 'NO_ACCESS';
  // Signed out everywhere (or a new password) since asking: nothing more is done in their name.
  if (m.sessions_valid_after && new Date(m.sessions_valid_after) > new Date(since)) return 'SIGNED_OUT';
  if (m.sso_required && m.role !== 'owner') return 'SSO';
  return null;
}
