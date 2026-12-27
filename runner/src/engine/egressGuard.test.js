import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachEgressGuard, isBlockedAddress, checkDestination, egressGuardEnabled, ipv6Parts } from './egressGuard.js';

test('private, loopback, link-local and metadata addresses are blocked; public ones are not', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '[::1]']) assert.equal(isBlockedAddress(ip), true, ip);
  for (const ip of ['8.8.8.8', '172.32.0.1', '172.15.0.1', '192.167.1.1', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) assert.equal(isBlockedAddress(ip), false, ip);
});

test('destinations: literal addresses, local names, and names that resolve inside', async () => {
  const lookup = async (host) => ({ 'intranet.example.com': [{ address: '10.0.0.5' }], 'shop.example.com': [{ address: '93.184.216.34' }], 'mixed.example.com': [{ address: '93.184.216.34' }, { address: '169.254.169.254' }] })[host] || [];
  const blocked = async (url) => (await checkDestination(url, { lookup })).blocked;
  assert.equal(await blocked('http://169.254.169.254/latest/meta-data/'), true);
  assert.equal(await blocked('http://localhost:5000/api/health'), true);
  assert.equal(await blocked('http://backend.internal:5000/'), true);
  assert.equal(await blocked('http://[::1]:4000/'), true);
  assert.equal(await blocked('https://intranet.example.com/'), true, 'a public name that resolves to a private address');
  assert.equal(await blocked('https://mixed.example.com/'), true, 'any private address among the answers');
  assert.equal(await blocked('https://shop.example.com/cart'), false);
  assert.equal(await blocked('data:text/html,hi'), false);
  assert.equal(await blocked('wss://169.254.169.254/'), true);
});

test('off unless asked for: a customer\'s own worker must reach localhost', () => {
  assert.equal(egressGuardEnabled({}), false);
  assert.equal(egressGuardEnabled({ EGRESS_GUARD: 'on' }), true);
});

test('an IPv6 address that carries an IPv4 one is judged by the IPv4 it carries, however it is written', () => {
  // What a URL makes of [::ffff:127.0.0.1]: the hex form, not the dotted one.
  assert.equal(new URL('http://[::ffff:127.0.0.1]/').hostname, '[::ffff:7f00:1]');
  for (const local of ['::ffff:7f00:1', '[::ffff:7f00:1]', '::ffff:127.0.0.1', '0:0:0:0:0:ffff:7f00:1', '::ffff:a00:5', '::ffff:169.254.169.254', '::ffff:a9fe:a9fe',
    '::127.0.0.1', '::7f00:1', '64:ff9b::7f00:1', '64:ff9b::10.0.0.5', '64:ff9b:1::1', '2002:7f00:1::', '2002:a00:5::1', '2002:c0a8:101::', '2001:0:4136:e378:8000:63bf:3fff:fdd2',
    '::', '::1', '0:0:0:0:0:0:0:1', 'fd00::1', 'fe80::1', 'fe80::1%eth0', 'ff02::1']) {
    assert.equal(isBlockedAddress(local), true, local);
  }
  for (const open of ['2606:4700:4700::1111', '2001:4860:4860::8888', '::ffff:93.184.216.34', '::ffff:5db8:d822', '64:ff9b::5db8:d822', '2002:5db8:d822::1', '2a00:1450:4001:81b::200e']) {
    assert.equal(isBlockedAddress(open), false, open);
  }
  for (const junk of ['', 'not an address', '1:2:3', '::g', '1::2::3', '12345::']) assert.equal(isBlockedAddress(junk), true, junk);
  assert.deepEqual(ipv6Parts('::ffff:127.0.0.1'), [0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
  assert.deepEqual(ipv6Parts('2001:db8::1'), [0x2001, 0xdb8, 0, 0, 0, 0, 0, 1]);
  assert.equal(ipv6Parts('10.0.0.1'), null);
});

test('a destination written as a URL with such an address is refused', async () => {
  for (const url of ['http://[::ffff:127.0.0.1]:4000/health', 'http://[::ffff:169.254.169.254]/latest/meta-data/', 'https://[64:ff9b::a00:1]/', 'http://[2002:7f00:1::]/']) {
    assert.equal((await checkDestination(url)).blocked, true, url);
  }
  assert.equal((await checkDestination('https://[2606:4700:4700::1111]/')).blocked, false);
});

test('a page that is redirected to a local address is closed; one redirected elsewhere, and a script\'s request, are not', async () => {
  let onRequest; const closed = [];
  await attachEgressGuard({ route: async () => {}, on: (_, fn) => { onRequest = fn; } }, { log: {} });
  const request = (url, { redirected = true, navigation = true } = {}) => ({ url: () => url, redirectedFrom: () => (redirected ? {} : null), isNavigationRequest: () => navigation, frame: () => ({ page: () => ({ close: async () => { closed.push(url); } }) }) });
  await onRequest(request('http://127.0.0.1:4000/inside'));
  await onRequest(request('http://8.8.8.8/'));
  await onRequest(request('http://127.0.0.1:4000/a', { navigation: false }));
  await onRequest(request('http://127.0.0.1:4000/b', { redirected: false }));
  assert.deepEqual(closed, ['http://127.0.0.1:4000/inside']);
});
