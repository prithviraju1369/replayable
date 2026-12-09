import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressScope, testScope, routeJob, predictRoute, mayTake, canRunEngine, requesterOf, startedOn, fromComputerOf, fromHoldSeconds, OWN_COMPUTER_GRACE_SECONDS, CLOUD_GRACE_SECONDS, FROM_COMPUTER_READY_SECONDS , apiAddressOf, dbAddressOf, mailAddressOf } from './runRoute.js';

const PRO = { hostedFeature: true, cloudAllowed: true, sharing: true };
const FREE = { hostedFeature: false, cloudAllowed: false, sharing: false };
const ME = '11111111-1111-4111-8111-111111111111', MATE = '22222222-2222-4222-8222-222222222222';
const pc = (over = {}) => ({ id: 'c1', name: 'MacBook', userId: null, ownerName: null, shared: true, uploadsPictures: true, online: true, busy: false, engines: ['chromium'], installsEngines: false, ...over });

test('addressScope: the machine itself, the network, or anywhere', () => {
  for (const u of ['http://localhost:3000/', 'http://127.0.0.1/x', 'http://app.localhost/', 'http://[::1]:8080/', 'http://0.0.0.0:5173']) assert.equal(addressScope(u), 'loopback', u);
  for (const u of ['http://10.0.0.5/', 'http://192.168.1.20:8080', 'https://intranet.local/', 'http://build.internal/', 'http://172.20.1.1/']) assert.equal(addressScope(u), 'private', u);
  for (const u of ['https://example.com', 'https://{{BASE_URL}}/login', '', null, 'not a url', 'http://127.example.com/', 'https://localhost.example.com/']) assert.equal(addressScope(u), 'public', String(u));
  // Written so as not to look like what they are.
  assert.equal(addressScope('http://[::ffff:127.0.0.1]:8080/'), 'loopback');
  assert.equal(addressScope('http://[::ffff:10.0.0.1]/'), 'private');
  assert.equal(addressScope('http://intranet/wiki'), 'private', 'a name without a dot is inside a network');
  assert.equal(addressScope('http://[2606:4700::1111]/'), 'public');
});

test('testScope: the strictest of every address the test visits, not only the first', () => {
  const step = (url, action_type = 'click') => ({ action_type, url });
  assert.equal(testScope([step('https://example.com/', 'navigate'), step('https://example.com/cart')]), 'public');
  assert.equal(testScope([step('https://example.com/', 'navigate'), step('http://10.1.2.3/admin')]), 'private');
  assert.equal(testScope([step('https://example.com/', 'navigate'), step('http://10.1.2.3/admin'), step('http://localhost:5173/', 'navigate')]), 'loopback');
  assert.equal(testScope([step(null), step('about:blank'), step('{{BASE_URL}}/x'), {}]), 'public');
  assert.equal(testScope([]), 'public'); assert.equal(testScope(null), 'public');
});

test('requesterOf: the person signed in, or the person an app acts for; nobody for a key', () => {
  assert.equal(requesterOf({ type: 'user', userId: ME }), ME);
  assert.equal(requesterOf({ type: 'apikey', kind: 'mcp', forUserId: ME }), ME);
  assert.equal(requesterOf({ type: 'apikey', kind: 'ci' }), null);
  assert.equal(requesterOf(null), null);
});

test('routeJob: with the cloud available an automatic run may go to either side, computers first', () => {
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME }), { kindRequired: 'any', ownOnly: false, cloud: null });
});

test('routeJob: without the cloud (plan, or minutes used up) a run waits for a computer', () => {
  assert.deepEqual(routeJob({ ...FREE, requestedBy: ME }), { kindRequired: 'local', ownOnly: true, cloud: 'plan' });
  assert.deepEqual(routeJob({ ...PRO, cloudAllowed: false, requestedBy: ME }), { kindRequired: 'local', ownOnly: false, cloud: 'credits' });
});

test('routeJob: a plan without shared computers keeps a person\'s run on their own; a key\'s run has no "own"', () => {
  assert.equal(routeJob({ ...FREE, requestedBy: ME }).ownOnly, true);
  assert.equal(routeJob({ ...FREE, requestedBy: null }).ownOnly, false);
  assert.equal(routeJob({ ...PRO, requestedBy: ME }).ownOnly, false);
});

test('routeJob: a site on the person\'s own machine runs only on their own computer, never in the cloud', () => {
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME, scope: 'loopback' }), { kindRequired: 'local', ownOnly: true, cloud: 'localhost' });
  // A site on their network: any computer of the organization, never the cloud.
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME, scope: 'private' }), { kindRequired: 'local', ownOnly: false, cloud: 'private-address' });
  // Through a proxy the run reaches what the proxy reaches.
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME, scope: 'private', proxy: true }), { kindRequired: 'any', ownOnly: false, cloud: null });
  // The machine itself stays the machine itself: a browser does not proxy loopback addresses.
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME, scope: 'loopback', proxy: true }), { kindRequired: 'local', ownOnly: true, cloud: 'localhost' });
});

test('routeJob: a place named on purpose is kept (the public API, a schedule, a slowed run)', () => {
  assert.equal(routeJob({ ...PRO, requestedBy: ME, execution: 'local' }).kindRequired, 'local');
  assert.deepEqual(routeJob({ ...PRO, requestedBy: ME, execution: 'hosted', scope: 'loopback' }), { kindRequired: 'hosted', ownOnly: false, cloud: null });
  assert.equal(routeJob({ ...FREE, requestedBy: ME, execution: 'local' }).ownOnly, true);
});

test('routeJob: on the one-time free cloud minutes a run is placed once', () => {
  const trial = { hostedFeature: true, cloudAllowed: true, sharing: false, trial: true, requestedBy: ME };
  assert.equal(routeJob({ ...trial, computerOnline: true }).kindRequired, 'local');
  assert.equal(routeJob({ ...trial, computerOnline: false }).kindRequired, 'hosted');
});

test('mayTake: nobody\'s computer, the asker\'s own, or a teammate\'s that shares', () => {
  assert.equal(mayTake(pc(), { requestedBy: ME }), true);
  assert.equal(mayTake(pc({ userId: ME, shared: false }), { requestedBy: ME }), true);
  assert.equal(mayTake(pc({ userId: MATE }), { requestedBy: ME }), true);
  assert.equal(mayTake(pc({ userId: MATE, shared: false }), { requestedBy: ME }), false);
  assert.equal(mayTake(pc({ userId: MATE }), { requestedBy: ME, ownOnly: true }), false);
  assert.equal(mayTake(pc({ userId: MATE, shared: false }), { requestedBy: null }), false);
  assert.equal(mayTake(pc({ userId: MATE }), { requestedBy: null }), true);
  // A teammate's older app keeps its pictures on its own disk: not a place for MY run,
  // still one for a run nobody in particular asked for, and always one for its own person.
  const old = pc({ userId: MATE, uploadsPictures: false });
  assert.equal(mayTake(old, { requestedBy: ME }), false);
  assert.equal(mayTake(old, { requestedBy: null }), true);
  assert.equal(mayTake(old, { requestedBy: MATE }), true);
  assert.equal(mayTake(pc({ userId: null, uploadsPictures: false }), { requestedBy: ME }), true, 'nobody\'s computer: as it always was');
});

test('canRunEngine: Firefox on a computer needs it installed, or fetched there for a run only computers may take', () => {
  assert.equal(canRunEngine(pc(), { engine: null }), true);
  assert.equal(canRunEngine(pc(), { engine: 'firefox', kindRequired: 'any' }), false);
  assert.equal(canRunEngine(pc({ engines: ['chromium', 'firefox'] }), { engine: 'firefox', kindRequired: 'any' }), true);
  assert.equal(canRunEngine(pc({ installsEngines: true }), { engine: 'firefox', kindRequired: 'any' }), false);
  assert.equal(canRunEngine(pc({ installsEngines: true }), { engine: 'firefox', kindRequired: 'local' }), true);
});

test('predictRoute: the asker\'s own idle computer first, then an idle teammate\'s', () => {
  const route = routeJob({ ...PRO, requestedBy: ME });
  const mine = pc({ id: 'mine', userId: ME }), mates = pc({ id: 'mates', userId: MATE, ownerName: 'Asha' });
  let r = predictRoute({ route, computers: [mates, mine], requestedBy: ME });
  assert.equal(r.place, 'computer'); assert.equal(r.computer.id, 'mine'); assert.equal(r.reason, 'own'); assert.equal(r.computer.mine, true);
  r = predictRoute({ route, computers: [mates, { ...mine, busy: true }], requestedBy: ME });
  assert.equal(r.computer.id, 'mates'); assert.equal(r.reason, 'teammate'); assert.equal(r.computer.ownerName, 'Asha');
  r = predictRoute({ route, computers: [pc({ id: 'cli' })], requestedBy: ME });
  assert.equal(r.reason, 'shared');
});

test('predictRoute: every computer busy → the cloud when the run may go there, otherwise it waits its turn', () => {
  const busy = [pc({ userId: ME, busy: true })];
  let r = predictRoute({ route: routeJob({ ...PRO, requestedBy: ME }), computers: busy, requestedBy: ME });
  assert.equal(r.place, 'cloud'); assert.equal(r.reason, 'computers-busy');
  r = predictRoute({ route: routeJob({ ...FREE, requestedBy: ME }), computers: busy, requestedBy: ME });
  assert.equal(r.place, 'computer'); assert.equal(r.waiting, true); assert.equal(r.reason, 'busy');
});

test('predictRoute: no computer online → the cloud, or nowhere (with what is known of offline computers)', () => {
  const off = [pc({ userId: ME, online: false })];
  let r = predictRoute({ route: routeJob({ ...PRO, requestedBy: ME }), computers: off, requestedBy: ME });
  assert.equal(r.place, 'cloud'); assert.equal(r.reason, 'no-computer');
  r = predictRoute({ route: routeJob({ ...FREE, requestedBy: ME }), computers: off, requestedBy: ME });
  assert.equal(r.place, 'none'); assert.equal(r.reason, 'plan'); assert.equal(r.registered, 1); assert.equal(r.online, 0);
  r = predictRoute({ route: routeJob({ ...FREE, requestedBy: ME }), computers: [], requestedBy: ME });
  assert.equal(r.place, 'none'); assert.equal(r.registered, 0);
});

test('predictRoute: on a plan without shared computers a teammate\'s computer is not a place for my run', () => {
  const r = predictRoute({ route: routeJob({ ...FREE, requestedBy: ME }), computers: [pc({ userId: MATE })], requestedBy: ME });
  assert.equal(r.place, 'none'); assert.equal(r.registered, 0);
});

test('predictRoute: a localhost test names my computer and never the cloud', () => {
  const route = routeJob({ ...PRO, requestedBy: ME, scope: 'loopback' });
  let r = predictRoute({ route, computers: [pc({ id: 'mates', userId: MATE }), pc({ id: 'mine', userId: ME })], requestedBy: ME });
  assert.equal(r.computer.id, 'mine');
  r = predictRoute({ route, computers: [pc({ id: 'mates', userId: MATE })], requestedBy: ME });
  assert.equal(r.place, 'none'); assert.equal(r.reason, 'localhost');
});

test('predictRoute: Firefox goes to a computer that has it, otherwise the cloud; an explicit cloud run says cloud', () => {
  const route = routeJob({ ...PRO, requestedBy: ME });
  let r = predictRoute({ route, computers: [pc({ userId: ME })], requestedBy: ME, engines: ['firefox'] });
  assert.equal(r.place, 'cloud'); assert.equal(r.reason, 'engine-missing', 'the computer is online: what is missing is the browser');
  r = predictRoute({ route, computers: [pc({ userId: ME, online: false })], requestedBy: ME, engines: ['firefox'] });
  assert.equal(r.reason, 'no-computer');
  // Without the cloud, and no computer that has it or fetches it: nowhere, and why.
  r = predictRoute({ route: routeJob({ ...PRO, cloudAllowed: false, requestedBy: ME }), computers: [pc({ userId: ME })], requestedBy: ME, engines: ['webkit'] });
  assert.equal(r.place, 'none'); assert.equal(r.reason, 'engine-missing');
  r = predictRoute({ route, computers: [pc({ userId: ME, engines: ['chromium', 'firefox'] })], requestedBy: ME, engines: ['firefox'] });
  assert.equal(r.place, 'computer');
  r = predictRoute({ route: routeJob({ ...PRO, execution: 'hosted' }), computers: [pc()], requestedBy: ME });
  assert.equal(r.place, 'cloud'); assert.equal(r.reason, 'cloud');
});

test('the computer a run is started on: its name, and "starting" only when the app says so', () => {
  assert.deepEqual(startedOn({ fromComputer: ' CPC-PC ', fromComputerState: 'starting' }), { name: 'CPC-PC', state: 'starting' });
  assert.deepEqual(startedOn({ fromComputer: 'CPC-PC', fromComputerState: 'running' }), { name: 'CPC-PC', state: null });
  assert.deepEqual(startedOn({ fromComputer: 'CPC-PC' }), { name: 'CPC-PC', state: null });
  for (const body of [null, {}, { fromComputer: '   ' }, { fromComputer: { not: 'a name' } }, { fromComputerState: 'starting' }]) assert.equal(startedOn(body), null, JSON.stringify(body));
  assert.equal(startedOn({ fromComputer: 'x'.repeat(400) }).name.length, 255);
  // What callers pass on: the name alone (as before), or the answer above.
  assert.deepEqual(fromComputerOf('CPC-PC'), { name: 'CPC-PC', state: null });
  assert.deepEqual(fromComputerOf({ name: 'CPC-PC', state: 'starting' }), { name: 'CPC-PC', state: 'starting' });
  assert.equal(fromComputerOf(null), null); assert.equal(fromComputerOf(7), null);
});

test('a run is held for the computer it was started on only while that computer is getting ready, for a person, and when a computer may take it', () => {
  const from = { name: 'CPC-PC', state: 'starting' };
  assert.equal(fromHoldSeconds({ from, requestedBy: ME }), FROM_COMPUTER_READY_SECONDS);
  assert.equal(fromHoldSeconds({ from, requestedBy: ME, kindRequired: 'local' }), FROM_COMPUTER_READY_SECONDS);
  assert.equal(fromHoldSeconds({ from, requestedBy: ME, kindRequired: 'hosted' }), 0, 'only the cloud may take it');
  assert.equal(fromHoldSeconds({ from, requestedBy: null }), 0, 'an organization key has no computer of its own');
  assert.equal(fromHoldSeconds({ from: 'CPC-PC', requestedBy: ME }), 0, 'the app did not say it is getting ready');
  assert.equal(fromHoldSeconds({ from: { name: 'CPC-PC', state: 'running' }, requestedBy: ME }), 0);
  assert.equal(fromHoldSeconds({ from, requestedBy: ME, engines: ['firefox'] }), 0, 'a computer that is downloading Chromium has no Firefox');
  assert.equal(fromHoldSeconds({ requestedBy: ME }), 0);
  assert.ok(FROM_COMPUTER_READY_SECONDS > CLOUD_GRACE_SECONDS && FROM_COMPUTER_READY_SECONDS <= 120);
});

test('predictRoute: the answer says how long a run would wait for the computer it is started on, and where it goes after that', () => {
  const route = routeJob({ ...PRO, requestedBy: ME });
  const mac = pc({ id: 'mac', name: 'MacBook', userId: ME });
  const from = { name: 'CPC-PC', state: 'starting' };
  // Another computer of mine is online: it is where the run goes if this one is not ready in time.
  const other = predictRoute({ route, computers: [mac], requestedBy: ME, fromComputer: from });
  assert.deepEqual([other.place, other.computer.name, other.hold], ['computer', 'MacBook', FROM_COMPUTER_READY_SECONDS]);
  // Nothing else is online: the cloud is.
  const cloud = predictRoute({ route, computers: [], requestedBy: ME, fromComputer: from });
  assert.deepEqual([cloud.place, cloud.hold], ['cloud', FROM_COMPUTER_READY_SECONDS]);
  // The computer is online already (the app's word is older than the platform's): nothing to wait for.
  const seen = predictRoute({ route, computers: [mac, pc({ id: 'pc', name: 'cpc-pc', userId: ME })], requestedBy: ME, fromComputer: from });
  assert.deepEqual([seen.computer.name, seen.hold], ['cpc-pc', 0]);
  // A computer of that name which is somebody else's is not it.
  assert.equal(predictRoute({ route, computers: [mac, pc({ id: 'pc', name: 'CPC-PC', userId: MATE })], requestedBy: ME, fromComputer: from }).hold, FROM_COMPUTER_READY_SECONDS);
  // No word from the app, the web, a run only the cloud takes, Firefox: no hold.
  assert.equal(predictRoute({ route, computers: [mac], requestedBy: ME, fromComputer: 'CPC-PC' }).hold, 0);
  assert.equal(predictRoute({ route, computers: [mac], requestedBy: ME }).hold, 0);
  assert.equal(predictRoute({ route: routeJob({ ...PRO, execution: 'hosted', requestedBy: ME }), computers: [mac], requestedBy: ME, fromComputer: from }).hold, 0);
  assert.equal(predictRoute({ route, computers: [mac], requestedBy: ME, engines: ['firefox'], fromComputer: from }).hold, 0);
});

test('the graces: a teammate waits less than the cloud does', () => {
  assert.ok(OWN_COMPUTER_GRACE_SECONDS >= 4 && OWN_COMPUTER_GRACE_SECONDS < CLOUD_GRACE_SECONDS);
});

test('the address an API step calls counts for where a test may run, like a page it opens', () => {
  const api = (url) => ({ action_type: 'api-call', url: null, value: JSON.stringify({ method: 'GET', url }) });
  const page = { action_type: 'navigate', url: 'https://shop.example.com/' };
  assert.equal(testScope([page, api('https://api.shop.example.com/v1')]), 'public');
  assert.equal(testScope([page, api('http://localhost:8080/api/seed')]), 'loopback', 'an API on this computer keeps the whole test on it');
  assert.notEqual(testScope([page, api('http://10.0.4.12/internal')]), 'public', 'an API on a private network is not the cloud\'s to call');
  assert.equal(testScope([page, api('/api/orders')]), 'public', 'an address on the page\'s own site is that site\'s');
  assert.equal(apiAddressOf({ action_type: 'api-call', value: '{not json' }), '');
  assert.equal(apiAddressOf({ action_type: 'fill', value: JSON.stringify({ url: 'http://localhost/' }) }), '', 'only an API step\'s value is read as one');
});

test('a mailbox the test reads counts for where it may run, read as the engine reads its address', () => {
  const mail = (mailbox) => ({ action_type: 'email', url: null, value: JSON.stringify({ mailbox, to: '{{UNIQUE_EMAIL}}' }) });
  const page = { action_type: 'navigate', url: 'https://shop.example.com/' };
  assert.equal(testScope([page, mail('imaps://qa@shop.com:app pass@imap.gmail.com')]), 'public');
  assert.equal(testScope([page, mail('imap://qa@shop.test:pw@127.0.0.1:3143?tls=off')]), 'loopback');
  assert.equal(testScope([page, mail('imap://qa:pw@localhost:3143/Tests')]), 'loopback');
  assert.notEqual(testScope([page, mail('imaps://qa:pw@10.0.4.12')]), 'public');
  assert.equal(testScope([page, mail('{{MAILBOX}}')]), 'public', 'still a variable\'s name: nothing to go by yet');
  assert.equal(mailAddressOf(mail('imaps://qa@shop.com:s3cret@imap.shop.com:993/INBOX')), 'http://imap.shop.com/', 'only the host: the password is not carried along');
  // The LAST @ before the ? ends the user and password, as in the engine: an @ after the ? does not move the host.
  assert.equal(mailAddressOf(mail('imaps://u:p@10.0.0.5?x=@imap.public.com')), 'http://10.0.0.5/');
  assert.equal(mailAddressOf(mail('imaps://u:p@imap.public.com/folder@10.0.0.5')), 'http://10.0.0.5/');
  assert.equal(mailAddressOf(mail('imaps://u:p@[::1]:993')), 'http://[::1]/');
  assert.equal(mailAddressOf(mail('pop3://u:p@mail.shop.com')), '');
  assert.equal(mailAddressOf({ action_type: 'fill', value: JSON.stringify({ mailbox: 'imaps://u:p@localhost' }) }), '', 'only an email step\'s value is read as one');
});

test('a database the test asks counts for where it may run: one on this computer keeps the test on it', () => {
  const db = (connection) => ({ action_type: 'db-query', url: null, value: JSON.stringify({ connection, query: 'select 1' }) });
  const page = { action_type: 'navigate', url: 'https://shop.example.com/' };
  assert.equal(testScope([page, db('postgres://app:pw@db.shop.example.com:5432/orders')]), 'public');
  assert.equal(testScope([page, db('postgres://app:pw@localhost:5432/orders')]), 'loopback');
  assert.notEqual(testScope([page, db('mysql://app:pw@10.0.4.12/orders')]), 'public');
  assert.equal(testScope([page, db('{{DATABASE_URL}}')]), 'public', 'still a variable\'s name: nothing to go by yet');
  assert.equal(dbAddressOf(db('postgres://app:s3cret@db.example.com/x')), 'http://db.example.com/', 'only the host: the password is not carried along');
  assert.equal(dbAddressOf(db('mongodb://h/d')), '');
});

test('predictRoute: a computer with a too-old app is passed over, and named when it is the only one', () => {
  const old = pc({ id: 'o', name: 'Old', userId: ME, kind: 'desktop', version: '1.0.0' }), fresh = pc({ id: 'n', name: 'New', userId: ME, kind: 'desktop', version: '1.1.40' });
  const any = routeJob({ ...PRO, requestedBy: ME }), local = routeJob({ ...FREE, requestedBy: ME }), minApp = '1.1.33';
  assert.equal(predictRoute({ route: any, computers: [old, fresh], requestedBy: ME, minApp }).computer.name, 'New');
  const cloud = predictRoute({ route: any, computers: [old], requestedBy: ME, minApp });
  assert.deepEqual([cloud.place, cloud.outdated], ['cloud', 'Old']);
  const here = predictRoute({ route: local, computers: [old], requestedBy: ME, minApp });
  assert.deepEqual([here.place, here.outdated], ['computer', 'Old']);
  assert.equal(predictRoute({ route: any, computers: [old], requestedBy: ME }).outdated, undefined);
});

test('a new tab counts as an address the test visits', () => {
  assert.equal(testScope([{ action_type: 'navigate', url: 'https://a.test/' }, { action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: 'http://localhost:3000/x' }) }]), 'loopback');
});

test('an address that is no text counts as the engine would read it', () => {
  assert.equal(testScope([{ action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: ['http://localhost:3000/x'] }) }]), 'loopback');
});
