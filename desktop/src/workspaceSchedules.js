// The schedules on this computer, by workspace. A schedule starts a test of the workspace it was made
// in; signed in to another one, it could only fail ("not found") at every firing, and its test stood in
// the wrong workspace's list (found 2026-12-28). So each carries its workspace (`orgId`), and only those
// of the workspace signed in to are shown and fire; the others are kept and go on when the person comes back.
//
// One saved by an app before 1.1.62 carries none. It counts everywhere, as it did, until it is known whose
// it is: it has started something in the workspace signed in to.
const list = (schedules) => (Array.isArray(schedules) ? schedules : []);

/** Those of the workspace `orgId`; signed out (no `orgId`) all of them: each firing then says that nobody is signed in. */
export function schedulesOf(schedules, orgId) {
  return list(schedules).filter(s => !orgId || !s?.orgId || s.orgId === orgId);
}

/** The list to keep after the page saved `mine` for `orgId`: the other workspaces' stay, a new one gets this workspace. */
export function withSchedulesOf(schedules, orgId, mine) {
  const before = new Map(list(schedules).map(s => [s.id, s]));
  const shown = new Set(schedulesOf(schedules, orgId));
  const own = mine.map(({ orgId: _said, ...s }) => {
    const was = before.get(s.id);
    const of = was ? was.orgId : orgId;
    return of ? { ...s, orgId: of } : s;
  });
  return [...list(schedules).filter(s => !shown.has(s)), ...own];
}

/** A schedule without a workspace that has just started something, or did so last, is this workspace's. */
export function belongsHere(schedule, orgId) {
  if (schedule && !schedule.orgId && orgId && schedule.lastOutcome?.state === 'queued') schedule.orgId = orgId;
  return schedule;
}

/** The switched-on ones that wait for their workspace: [{ orgId, name, count }]. `orgs`: the person's workspaces ({ id, name }). */
export function waitingElsewhere(schedules, orgId, orgs = []) {
  if (!orgId) return [];
  const count = new Map();
  for (const s of list(schedules)) if (s?.enabled && s.orgId && s.orgId !== orgId) count.set(s.orgId, (count.get(s.orgId) || 0) + 1);
  return [...count].map(([id, n]) => ({ orgId: id, name: orgs.find(o => o.id === id)?.name || null, count: n }));
}

/** What to say when the person goes from workspace `from` to `to`; null when nothing stops. */
export function leftBehindMessage(schedules, from, to) {
  if (!from?.id || !to?.id || from.id === to.id) return null;
  const n = list(schedules).filter(s => s?.enabled && s.orgId === from.id).length;
  if (!n) return null;
  return `${n === 1 ? 'The scheduled test' : `The ${n} scheduled tests`} of ${from.name || 'the other workspace'} ${n === 1 ? 'does' : 'do'} not run while this computer is signed in to ${to.name || 'another workspace'}.`;
}
