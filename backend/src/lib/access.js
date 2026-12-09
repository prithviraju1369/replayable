// Invite only, or open to everybody? ACCESS_MODE=open lets anyone in who signs up; any other
// value, and no value on the live service, means invite only: a mistake keeps the door shut.
export function accessMode(env = process.env) {
  const set = String(env.ACCESS_MODE || '').trim().toLowerCase();
  if (set === 'open') return 'open';
  return set || env.NODE_ENV === 'production' ? 'invite' : 'open';
}
export const inviteOnly = (env = process.env) => accessMode(env) === 'invite';
/** What a new account starts as. */
export const newAccess = (env = process.env) => (inviteOnly(env) ? 'pending' : 'approved');
