import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cloudEgressAddresses } from './auth.js';

test('the cloud addresses shown to customers are addresses only', () => {
  assert.deepEqual(cloudEgressAddresses({}), []);
  assert.deepEqual(cloudEgressAddresses({ CLOUD_EGRESS_ADDRESSES: '32.196.228.65' }), ['32.196.228.65']);
  assert.deepEqual(cloudEgressAddresses({ CLOUD_EGRESS_ADDRESSES: ' 1.2.3.4 , 2001:db8::1 ,<script>, example.com ' }), ['1.2.3.4', '2001:db8::1']);
});
