import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicAddressOf } from './jobService.js';

test('only a public address is kept for a worker', () => {
  assert.equal(publicAddressOf('49.37.10.20'), '49.37.10.20');
  assert.equal(publicAddressOf('::ffff:49.37.10.20'), '49.37.10.20');
  assert.equal(publicAddressOf('2401:4900:1c2a::1'), '2401:4900:1c2a::1');
  for (const local of ['127.0.0.1', '10.1.2.3', '192.168.1.68', '172.20.0.5', '100.64.1.1', '169.254.169.254', '::1', 'fd00::1', '', 'not an ip']) assert.equal(publicAddressOf(local), null, local);
});
