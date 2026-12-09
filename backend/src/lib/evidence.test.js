import { test } from 'node:test';
import assert from 'node:assert/strict';
import { screenshotsFor, uploadsScreenshots } from './evidence.js';

test('a plan without online screenshots: the computer keeps them, whoever asked', () => {
  assert.equal(screenshotsFor({ cloudEvidence: false }), null);
  assert.equal(screenshotsFor({ cloudEvidence: false, askerElsewhere: true }), null);
  assert.equal(screenshotsFor({}), null);
});

test('a plan with online screenshots: kept online by default, while there is storage or credit for another picture', () => {
  assert.equal(screenshotsFor({ cloudEvidence: true }), 'cloud');
  assert.equal(screenshotsFor({ cloudEvidence: true, storageFull: true }), null, 'no room and nothing pays for more: at least they are on the computer');
});

test('a run for somebody who is not at the computer is uploaded even when storage is used up (the step then says so in its place)', () => {
  assert.equal(screenshotsFor({ cloudEvidence: true, askerElsewhere: true }), 'cloud');
  assert.equal(screenshotsFor({ cloudEvidence: true, askerElsewhere: true, storageFull: true }), 'cloud');
});

test('a computer set to keep its screenshots to itself: nothing leaves it, whoever asked', () => {
  assert.equal(screenshotsFor({ cloudEvidence: true, keepLocal: true }), 'device');
  assert.equal(screenshotsFor({ cloudEvidence: true, keepLocal: true, askerElsewhere: true }), 'device');
});

test('whose screenshots reach a teammate: a computer that uploads them and is not set to keep them', () => {
  assert.equal(uploadsScreenshots({ capabilities: { jobEvidence: true } }), true);
  assert.equal(uploadsScreenshots({ capabilities: { evidence: 'cloud' } }), true);
  assert.equal(uploadsScreenshots({ capabilities: { evidence: 'device' } }), false, 'an app from before 1.1.21');
  assert.equal(uploadsScreenshots({ capabilities: { jobEvidence: true }, keepLocal: true }), false);
  assert.equal(uploadsScreenshots({}), false);
});
