import test from 'node:test';
import assert from 'node:assert/strict';
import { PlatformApi } from './platformApi.js';

test('a blocked connection says which host and why, not just "fetch failed"', async () => {
  const saved = PlatformApi.fetch;
  PlatformApi.fetch = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('self-signed certificate in certificate chain'), { code: 'SELF_SIGNED_CERT_IN_CHAIN' }) }); };
  try {
    await assert.rejects(new PlatformApi('http://localhost:5001', null).startHandoff('x'),
      /Could not reach localhost:5001 \(SELF_SIGNED_CERT_IN_CHAIN\)\..*company network/);
  } finally { PlatformApi.fetch = saved; }
});

test('requests go through PlatformApi.fetch (the app sets it to net.fetch)', async () => {
  const saved = PlatformApi.fetch;
  const seen = [];
  PlatformApi.fetch = async (url, opts) => { seen.push([url, opts.method]); return new Response(JSON.stringify({ ok: true, code: 'c' }), { status: 200 }); };
  try {
    const h = await new PlatformApi('http://localhost:5001/', null).startHandoff('x');
    assert.equal(h.code, 'c');
    assert.deepEqual(seen, [['http://localhost:5001/api/auth/handoff/start', 'POST']]);
  } finally { PlatformApi.fetch = saved; }
});
