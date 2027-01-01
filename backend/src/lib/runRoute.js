import { openedAddress } from './openedAddress.js';
import { tooOldFor } from './stepVersions.js';
// Where a run goes. Nobody picks a place any more: the platform does, by these rules.
//
// The order, best first:
//   1. the computer of the person who asked (free, sees their own network, they can watch it);
//   2. another computer of the organization that is online and takes teammates' runs (free);
//   3. the server's own runners ("the cloud"): at once when no
//      computer can take the run, after CLOUD_GRACE_SECONDS when the computers are busy;
//   4. the person's own browser (the extension), which only the dashboard can start: it is
//      offered there when 1-3 are all impossible.
// 1-3 are not decided when the run is queued but when a computer or a cloud runner asks for
// work (jobService.leaseNext), so a computer that goes offline or is busy with a batch does
// not hold a run that something else could take.
// One exception, with an end: a run started inside the desktop app on a computer that is
// still getting ready (its first start downloads the test browser) is held for THAT
// computer for FROM_COMPUTER_READY_SECONDS, because the person is sitting at it and
// expects the run there; after that 1-3 apply as they are. What is fixed at queueing is only what
// MAY take the job: `kindRequired` ('any' = computers first, the cloud after its grace;
// 'local' = computers only; 'hosted' = the cloud only) and `ownOnly`.
//
// Pure: the caller reads the settings and the computers.
import { isPrivateAddress } from './browserstack.js';

const EXTRA_ENGINES = ['firefox', 'webkit'];

// A teammate's computer leaves a run alone this long, so the asker's own computer (which
// checks for work every 2 seconds) gets it when it is free.
export const OWN_COMPUTER_GRACE_SECONDS = 6;
// A run started inside the desktop app on one of the person's computers: their OTHER
// computers leave it alone this long, so the one they are sitting at (which checks for work
// every 2 seconds) gets it when it is online and free.
export const FROM_COMPUTER_GRACE_SECONDS = 4;
// A run started inside the desktop app on a computer that is still getting ready (the app
// says so: its first start downloads the test browser, about a minute): everything else
// leaves the run alone this long, so that the computer the person is sitting at runs it
// when it is ready. After that the usual order applies, so a download that never ends
// does not hold a run that something else can take.
export const FROM_COMPUTER_READY_SECONDS = 90;
// A cloud runner leaves a run alone this long while a computer of the organization that
// may take it is online: an idle one has taken it by then, so what is left means "busy".
export const CLOUD_GRACE_SECONDS = 15;

// What a request that starts runs says about the computer it was started on, inside the
// desktop app: `fromComputer` (the name its test engine registers under) and
// `fromComputerState` (what the app says that engine is doing; only 'starting' means
// anything here). A name is no proof of anything: see jobService.enqueue for what it does.
// → null | { name, state: 'starting' | null }
export function startedOn(body) {
  const name = typeof body?.fromComputer === 'string' ? body.fromComputer.trim().slice(0, 255) : '';
  if (!name) return null;
  return { name, state: body.fromComputerState === 'starting' ? 'starting' : null };
}
// The same, from whatever a caller passes on: the name alone, or startedOn()'s answer.
export function fromComputerOf(from) {
  if (typeof from === 'string') return startedOn({ fromComputer: from });
  if (from && typeof from === 'object') return startedOn({ fromComputer: from.name, fromComputerState: from.state });
  return null;
}

// How long a run is held for the computer it was started on (0 = not at all). Only a
// person's run has such a computer; only a run a computer may take ('any', 'local') can
// wait for one; and a computer that is only now downloading Chromium has no Firefox or
// WebKit, so a run in one of those is not kept waiting for it.
// The caller adds the one thing this cannot know: that the computer is not online yet.
export function fromHoldSeconds({ from = null, requestedBy = null, kindRequired = 'any', engines = [] } = {}) {
  const f = fromComputerOf(from);
  if (!f || f.state !== 'starting' || !requestedBy) return 0;
  if (!['any', 'local'].includes(kindRequired)) return 0;
  if ((engines || []).some(e => EXTRA_ENGINES.includes(e))) return 0;
  return FROM_COMPUTER_READY_SECONDS;
}

// What the first address of a test means for where it can run:
//   'loopback' the machine itself: only the asker's own computer opens the same site;
//   'private'  the asker's network: a computer of the organization may reach it, the cloud never;
//   'public'   anywhere (also: no address, or one that still holds a {{VARIABLE}}).
export function addressScope(raw) {
  let url;
  try { url = new URL(String(raw || '').trim()); } catch { return 'public'; }
  let host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  // Not a name or an address (a {{VARIABLE}} nothing has filled in yet): unknown, so anywhere.
  if (!host || /[^a-z0-9.:_-]/.test(host)) return 'public';
  // An IPv4 address written as IPv6 (::ffff:127.0.0.1, which a URL keeps as ::ffff:7f00:1)
  // is that IPv4 address.
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (mapped) { const a = parseInt(mapped[1], 16), b = parseInt(mapped[2], 16); host = `${a >> 8}.${a & 255}.${b >> 8}.${b & 255}`; }
  if (host === 'localhost' || host.endsWith('.localhost') || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host) || host === '0.0.0.0' || host === '::1' || host === '::') return 'loopback';
  if (isPrivateAddress(`${url.protocol}//${host.includes(':') ? `[${host}]` : host}/`)) return 'private';
  // A name without a dot (http://intranet/) is only known inside somebody's network.
  if (!host.includes('.') && !host.includes(':')) return 'private';
  return 'public';
}

// What a whole test means for where it can run: the strictest of the addresses its steps
// are on (variables filled in and the addresses moved to the environment's by the caller).
// Not only the first: a test that starts on a public page and goes on to a site on the
// person's own machine needs that machine just the same.
const STRICTNESS = { public: 0, private: 1, loopback: 2 };
// The address an `api-call` step calls, when it is written in full ('' otherwise: an
// address on the page's own site is that site's, which the steps before it already count).
export function apiAddressOf(action) {
  if ((action?.action_type ?? action?.actionType) !== 'api-call') return '';
  try { const spec = typeof action.value === 'string' ? JSON.parse(action.value) : action.value; const url = String(spec?.url || '').trim(); return /^https?:\/\//i.test(url) ? url : ''; } catch { return ''; }
}
// Where a `db-query` step's database is, as an address the same rule reads (its host):
// '' while the connection is still a variable's name, or not an address.
export function dbAddressOf(action) {
  if ((action?.action_type ?? action?.actionType) !== 'db-query') return '';
  try {
    const spec = typeof action.value === 'string' ? JSON.parse(action.value) : action.value;
    const u = new URL(String(spec?.connection || '').trim());
    if (!/^(postgres|postgresql|mysql|mariadb):$/.test(u.protocol) || !u.hostname) return '';
    return `http://${u.hostname}/`;
  } catch { return ''; }
}
// Where an `email` step's mail server is, the same way; '' while the mailbox is still a
// variable's name. Read EXACTLY as the engine reads it (runner emailCheck.js `readMailbox`):
// what follows the first ? is not part of it, the LAST @ ends the user and password (a
// user name is usually an email address), then the host up to a / or its port.
export function mailAddressOf(action) {
  if ((action?.action_type ?? action?.actionType) !== 'email') return '';
  try {
    const spec = typeof action.value === 'string' ? JSON.parse(action.value) : action.value;
    const m = String(spec?.mailbox || '').trim().match(/^imaps?:\/\/(.*)$/i);
    if (!m) return '';
    const rest = m[1].split('?')[0];
    const at = rest.lastIndexOf('@');
    if (at < 0) return '';
    const hp = rest.slice(at + 1).split('/')[0].match(/^(\[[0-9a-f:.]+\]|[^:]*)(?::\d{1,5})?$/i);
    return hp && hp[1] ? `http://${hp[1]}/` : '';
  } catch { return ''; }
}
export function testScope(actions = []) {
  let scope = 'public';
  for (const a of actions || []) {
    // An API step's address is in its spec (lib/variables.js substitutes it like a URL).
    const url = apiAddressOf(a) || dbAddressOf(a) || mailAddressOf(a) || openedAddress(a)?.trim() || (typeof a?.url === 'string' ? a.url.trim() : '');
    if (!/^https?:\/\//i.test(url)) continue;
    const s = addressScope(url);
    if (STRICTNESS[s] > STRICTNESS[scope]) scope = s;
    if (scope === 'loopback') break;
  }
  return scope;
}

// The person a run is for: the one signed in, or the one an app (MCP) acts for. null for a
// run started with an organization key, a pipeline or the platform itself.
export function requesterOf(auth) {
  return auth?.userId || auth?.forUserId || null;
}

// What may take a run.
//   execution     what the caller asked for: 'auto' (the default), or 'local' / 'hosted'
//                 named on purpose (the public API, a schedule on one computer, a slowed run)
//   hostedFeature the server's own runners may take runs; cloudAllowed: and nothing holds
//                 them back (both true in this edition; kept so a fork can limit them)
//   trial         a run is placed once, at queueing (unused in this edition)
//   sharing       people's computers take each other's runs (needs screenshots kept on
//                 the server: a picture on a teammate's computer is out of the asker's reach)
//   scope, proxy  testScope() of the steps; a run through a proxy reaches a
//                 private address the proxy reaches, never the proxy's own "localhost"
//                 (a browser does not send loopback addresses through a proxy)
//   requestedBy   the person who asked, null for a run started with an organization key
//   computerOnline  with `trial` only: a computer that may take this run is online now
// → { kindRequired, ownOnly, cloud: null | why the cloud is not in it }
export function routeJob({ execution = 'auto', hostedFeature = false, cloudAllowed = false, trial = false, sharing = false, scope = 'public', proxy = false, requestedBy = null, computerOnline = false } = {}) {
  const loopback = scope === 'loopback';
  const reachable = scope === 'public' || (scope === 'private' && proxy);
  // Only a person has "their own computer". A run nobody in particular asked for (an
  // organization key) goes to any computer that takes shared runs.
  const ownOnly = !!requestedBy && execution !== 'hosted' && (loopback || !sharing);
  if (execution === 'hosted') return { kindRequired: 'hosted', ownOnly: false, cloud: null };
  const cloud = !hostedFeature ? 'plan' : !cloudAllowed ? 'credits' : loopback ? 'localhost' : !reachable ? 'private-address' : null;
  if (execution === 'local') return { kindRequired: 'local', ownOnly, cloud: 'asked-local' };
  if (cloud) return { kindRequired: 'local', ownOnly, cloud };
  if (trial) return { kindRequired: computerOnline ? 'local' : 'hosted', ownOnly, cloud: null };
  return { kindRequired: 'any', ownOnly, cloud: null };
}

// May this computer take a run of `requestedBy`? The same rule as OWN_COMPUTER_SQL in
// jobService (without its grace): nobody's computer in particular, the asker's own, or a
// teammate's that takes shared runs.
// A teammate's computer is a place for a PERSON's run only when its pictures reach that
// person (`uploadsPictures`: it keeps them online, or uploads them for a job that says so,
// the desktop app from 1.1.21); a run nobody in particular asked for is not held to that.
export function mayTake(computer, { requestedBy = null, ownOnly = false } = {}) {
  if (computer.userId == null) return true;
  if (requestedBy && computer.userId === requestedBy) return true;
  if (computer.shared === false || (ownOnly && requestedBy)) return false;
  return !requestedBy || computer.uploadsPictures === true;
}

// Has it the browser the run needs? Chromium is on every computer. Firefox and WebKit:
// installed there, or (for a run only computers may take) fetched there when the run starts.
export function canRunEngine(computer, { engine = null, kindRequired = 'any' } = {}) {
  if (!engine || !EXTRA_ENGINES.includes(engine)) return true;
  if (Array.isArray(computer.engines) && computer.engines.includes(engine)) return true;
  return kindRequired === 'local' && computer.installsEngines === true;
}

// What the dashboard says before the run starts. `computers`: the organization's own,
// each { id, name, userId, ownerName, shared, uploadsPictures, online, busy, engines, installsEngines }.
// `engines`: the built-in engines of the run (a comparison is one run per engine; all of
// them must be able to run where the answer says).
// → { place: 'computer' | 'cloud' | 'none', reason, computer, waiting, cloud, registered, online }
//   reason 'engine-missing': computers are online but none has the browser the run needs.
//   place 'none': nothing can take it now. `registered` > 0 means a computer that could is
//   known but offline (the run may be queued for it); the dashboard may offer the browser.
// `fromComputer`: the person's computer the run would be started from (the desktop app the
// dashboard runs in; its name, or startedOn()'s answer): among their own free computers it
// goes first.
// `hold` in the answer: the seconds a run started now would first wait for THAT computer,
// which is getting ready and not online yet (fromHoldSeconds); `place` is then where the
// run goes if the computer is not ready in that time. 0 = it does not wait.
// `minApp`: the desktop app the steps need (stepVersions.js). A computer with an older one
// is left out; only when just computers may take the run and none is new enough does the
// answer name it, with `outdated`: the run would end there with "update the app".
export function predictRoute({ route, computers = [], requestedBy = null, engines = [], fromComputer = null, minApp = null } = {}) {
  const f = fromComputerOf(fromComputer);
  const answer = placeOf({ route, computers, requestedBy, engines, fromName: f?.name || null, minApp });
  const name = String(f?.name || '').toLowerCase();
  const seen = !!name && computers.some(c => c.online && String(c.name || '').toLowerCase() === name && (c.userId == null || c.userId === requestedBy));
  return { ...answer, hold: seen ? 0 : fromHoldSeconds({ from: f, requestedBy, kindRequired: route.kindRequired, engines }) };
}
function placeOf({ route, computers: all, requestedBy, engines, fromName, minApp = null }) {
  const { kindRequired, ownOnly, cloud } = route;
  const may = all.filter(c => c.online && mayTake(c, { requestedBy, ownOnly }));
  const old = may.filter(c => tooOldFor(c, minApp));
  const onlyOld = old.length > 0 && old.length === may.length;
  const computers = onlyOld && kindRequired === 'local' ? all : all.filter(c => !tooOldFor(c, minApp));
  const answer = placeAmong({ kindRequired, ownOnly, cloud, computers, requestedBy, engines, fromName });
  return onlyOld ? { ...answer, outdated: old[0].name } : answer;
}
function placeAmong({ kindRequired, ownOnly, cloud, computers, requestedBy, engines, fromName }) {
  const able = computers.filter(c => mayTake(c, { requestedBy, ownOnly }) && engines.every(engine => canRunEngine(c, { engine, kindRequired })));
  const online = able.filter(c => c.online);
  // Computers that are online and may take it, but have not the browser it needs: then
  // "no computer is online" would be the wrong thing to say.
  const lackEngine = engines.length > 0 && online.length === 0 && computers.some(c => c.online && mayTake(c, { requestedBy, ownOnly }));
  const nobody = lackEngine ? 'engine-missing' : 'no-computer';
  const describe = (c) => (c ? { id: c.id, name: c.name, mine: !!requestedBy && c.userId === requestedBy, ownerName: c.ownerName || null, busy: !!c.busy } : null);
  const base = { cloud: cloud || null, registered: able.length, online: online.length, ownOnly };
  if (kindRequired === 'hosted') return { ...base, place: 'cloud', reason: online.length ? 'cloud' : nobody, computer: null, waiting: false };
  const mine = online.filter(c => requestedBy && c.userId === requestedBy);
  const from = String(fromName || '').trim().toLowerCase();
  const free = (from && mine.find(c => !c.busy && String(c.name || '').toLowerCase() === from)) || mine.find(c => !c.busy) || online.find(c => !c.busy);
  if (free) return { ...base, place: 'computer', reason: describe(free).mine ? 'own' : free.userId ? 'teammate' : 'shared', computer: describe(free), waiting: false };
  if (online.length) {
    const next = describe(mine[0] || online[0]);
    // Every computer that may take it is running something: the cloud takes it after its grace.
    if (kindRequired === 'any') return { ...base, place: 'cloud', reason: 'computers-busy', computer: next, waiting: false };
    return { ...base, place: 'computer', reason: 'busy', computer: next, waiting: true };
  }
  if (kindRequired === 'any') return { ...base, place: 'cloud', reason: nobody, computer: null, waiting: false };
  return { ...base, place: 'none', reason: lackEngine ? nobody : cloud || 'no-computer', computer: null, waiting: false };
}

// The same answer when the server's own runner is not running (services/runnerPresence.js): what it
// was to take waits for a busy computer, or nothing can take it ('runner-off').
export function withoutServerRunner(answer) {
  if (answer.place !== 'cloud') return answer;
  if (answer.reason === 'computers-busy') return { ...answer, place: 'computer', reason: 'busy', waiting: true };
  return { ...answer, place: 'none', reason: answer.reason === 'engine-missing' ? answer.reason : 'runner-off' };
}
