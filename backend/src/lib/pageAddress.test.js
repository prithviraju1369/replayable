import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pageUrlOf } from '../services/runService.js';
test('the server keeps the engine\'s rule: one text, and judges what any worker sends', () => {
  assert.equal(fs.readFileSync(new URL('./pageAddress.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../../runner/src/engine/pageAddress.js', import.meta.url), 'utf8'));
  assert.equal(pageUrlOf('https://a.test/reset/•••/x…'), 'https://a.test/reset/•••/x…');
  assert.equal(pageUrlOf('https://a.test/reset/Zx9Kq2Lm8Pw4?token=1'), 'https://a.test/reset/•••…');
  for (const no of ['javascript:alert(1)', '', null, {}, 'x'.repeat(5000)]) assert.equal(pageUrlOf(no), null);
});
