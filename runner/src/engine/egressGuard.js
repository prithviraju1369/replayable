// Hosted runs browse URLs that customers choose, from inside our network. Without a guard
// a test can point the browser at the cloud metadata service (169.254.169.254), at the
// backend or database on the private network, or at localhost on the runner, and read the
// answer back through screenshots and network capture. This refuses every request whose
// destination is a private, loopback or link-local address.
//
// On for the hosted pool in production (EGRESS_GUARD=on, see runner/src/index.js); never
// for a customer's own worker (CLI, desktop app), whose whole point is to reach their
// localhost and intranet. It is a second line: the first is the network the runner hosts
// sit in (no route to private ranges, metadata hop limit 1, no instance role), because a
// DNS answer can change between this check and the browser's own lookup.
import dns from 'dns/promises';
import net from 'net';

const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
];
const v4ToInt = (ip) => ip.split('.').reduce((n, o) => (n << 8) + Number(o), 0) >>> 0;
const inV4 = (ip, [base, bits]) => { const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0; return (v4ToInt(ip) & mask) === (v4ToInt(base) & mask); };

// An IPv6 address as its eight 16-bit parts, however it is written (`::` for a run of
// zeros, a dotted IPv4 at the end), or null when it is not one.
export function ipv6Parts(address) {
  let ip = String(address || '').replace(/^\[|\]$/g, '').toLowerCase().replace(/%.*$/, '');   // a zone (%eth0) is not part of the address
  if (!net.isIPv6(ip)) return null;
  const dotted = ip.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) ip = `${dotted[1]}${((Number(dotted[2]) << 8) | Number(dotted[3])).toString(16)}:${((Number(dotted[4]) << 8) | Number(dotted[5])).toString(16)}`;
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  if (fill < 0 || (halves.length === 1 && head.length !== 8)) return null;
  const parts = [...head, ...Array(fill).fill('0'), ...tail].map(h => parseInt(h, 16));
  return parts.length === 8 && parts.every(n => Number.isInteger(n) && n >= 0 && n <= 0xffff) ? parts : null;
}
const v4Of = (hi, lo) => `${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`;

// Pure. true when the address must not be reached from a hosted run.
// An IPv6 address that CARRIES an IPv4 one is judged by the IPv4 it carries, in every way
// of writing it: a URL turns [::ffff:127.0.0.1] into ::ffff:7f00:1, and that is still this
// computer. The forms: IPv4-mapped (::ffff:a.b.c.d), IPv4-compatible (::a.b.c.d), the
// translation prefixes (64:ff9b::/96, 64:ff9b:1::/48), 6to4 (2002:a.b:c.d::/16) and
// Teredo (2001:0::/32, which reaches IPv4 hosts through a relay: never needed here).
export function isBlockedAddress(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '').toLowerCase();
  if (net.isIPv4(ip)) return V4_BLOCKED.some(r => inV4(ip, r));
  const p = ipv6Parts(ip);
  if (!p) return true;                                     // not an address at all
  const zeros = (from, to) => p.slice(from, to).every(n => n === 0);
  if (zeros(0, 8)) return true;                            // :: unspecified
  if (zeros(0, 7) && p[7] === 1) return true;              // ::1 loopback
  if (zeros(0, 5) && p[5] === 0xffff) return isBlockedAddress(v4Of(p[6], p[7]));          // ::ffff:0:0/96 IPv4-mapped
  if (zeros(0, 6)) return isBlockedAddress(v4Of(p[6], p[7]));                              // ::/96 IPv4-compatible
  if (p[0] === 0x64 && p[1] === 0xff9b && zeros(2, 6)) return isBlockedAddress(v4Of(p[6], p[7]));   // 64:ff9b::/96 NAT64
  if (p[0] === 0x64 && p[1] === 0xff9b && p[2] === 1) return true;                         // 64:ff9b:1::/48 local-use NAT64
  if (p[0] === 0x2002) return isBlockedAddress(v4Of(p[1], p[2]));                          // 6to4
  if (p[0] === 0x2001 && p[1] === 0) return true;                                          // Teredo
  return (p[0] & 0xfe00) === 0xfc00      // fc00::/7 unique local
    || (p[0] & 0xffc0) === 0xfe80        // fe80::/10 link-local
    || (p[0] & 0xff00) === 0xff00;       // multicast
}
const BLOCKED_NAMES = /^(localhost|.*\.localhost|.*\.local|.*\.internal|metadata|metadata\.google\.internal|instance-data)$/i;

// Addresses that are in the browser itself and reach nothing.
const NEVER_LEAVES = new Set(['data:', 'blob:', 'about:', 'chrome-error:']);

// { blocked, reason } for a URL. `lookup` resolves a host name to its addresses.
export async function checkDestination(url, { lookup = (host) => dns.lookup(host, { all: true }), cache = null } = {}) {
  let u;
  try { u = new URL(String(url)); } catch { return { blocked: true, reason: 'not a URL' }; }
  if (NEVER_LEAVES.has(u.protocol)) return { blocked: false };
  // file: above all: the computer a cloud run is on holds other people's runs.
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return { blocked: true, reason: `a run opens web pages, not ${u.protocol} addresses` };
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) return isBlockedAddress(host) ? { blocked: true, reason: `${host} is a private or local address` } : { blocked: false };
  if (BLOCKED_NAMES.test(host)) return { blocked: true, reason: `${host} is a local name` };
  const hit = cache?.get(host);
  if (hit && hit.until > Date.now()) return hit.verdict;
  let verdict;
  try {
    const addrs = await lookup(host);
    const bad = (addrs || []).map(a => a.address || a).find(isBlockedAddress);
    verdict = bad ? { blocked: true, reason: `${host} resolves to ${bad}, a private or local address` } : { blocked: false };
  } catch { verdict = { blocked: false }; } // does not resolve: the browser fails the request by itself
  cache?.set(host, { verdict, until: Date.now() + 60_000 });
  return verdict;
}

export const egressGuardEnabled = (env = process.env) => env.EGRESS_GUARD === 'on';

// Every request of every page of the context goes through the check.
export async function attachEgressGuard(context, { log = console, runId = '' } = {}) {
  const cache = new Map();
  await context.route('**/*', async (route) => {
    const url = route.request().url();
    const verdict = await checkDestination(url, { cache }).catch(() => ({ blocked: false }));
    if (!verdict.blocked) return route.continue().catch(() => {});
    log.warn?.(`[run ${runId}] blocked request to ${url.slice(0, 120)}: ${verdict.reason}`);
    return route.abort('blockedbyclient').catch(() => {});
  });
  // A redirect is followed by the browser itself and never comes to a route. A page (or a frame) that was
  // sent on to such an address is closed, so nothing of it is seen, stored or handed on; the run then
  // fails at that step. Only navigations: what a script fetches across origins it cannot read anyway.
  context.on?.('request', async (request) => {
    if (!request.redirectedFrom?.() || !request.isNavigationRequest?.()) return;
    const url = request.url();
    const verdict = await checkDestination(url, { cache }).catch(() => ({ blocked: false }));
    if (!verdict.blocked) return;
    log.warn?.(`[run ${runId}] closed a page that was redirected to ${url.slice(0, 120)}: ${verdict.reason}`);
    let page = null;
    try { page = request.frame().page(); } catch { /* the page is not there yet, or gone */ }
    await page?.close().catch(() => {});
  });
}
export const EGRESS_BLOCK_HINT = 'Hosted runs cannot reach private, local or internal addresses. Run this test on your own machine (desktop app or CLI worker) to test sites on your network.';
