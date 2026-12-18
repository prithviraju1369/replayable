// Open to everybody who signs up (the owner, 2026-12-18: "remove ask for access"). Invite only
// (every new account waits for an administrator) is kept only as a lever: ACCESS_MODE=invite.
// A person an administrator removed stays out either way (middleware/access.js).
export function accessMode(env = process.env) {
  return String(env.ACCESS_MODE || '').trim().toLowerCase() === 'invite' ? 'invite' : 'open';
}
export const inviteOnly = (env = process.env) => accessMode(env) === 'invite';
/** What a new account starts as. */
export const newAccess = (env = process.env) => (inviteOnly(env) ? 'pending' : 'approved');
