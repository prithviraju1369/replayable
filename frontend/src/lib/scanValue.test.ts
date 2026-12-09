// What the scan's editor saves, and the run page's line about frames (the engine's own words).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scanValue, framesWords } from './scanValue.ts';
import { accessibilitySentence } from './stepWords.js';
// @ts-expect-error the engine's file has no types of its own
import { framesWords as engineWords } from '../../../runner/src/engine/a11yCheck.js';

const choice = { standard: 'wcag21aa', failOn: 'serious', known: [] as string[], bestPractice: false };

test('"Also inside frames" is written only when ticked, and a scan saved for another reason keeps what it had', () => {
  assert.deepEqual(scanValue({}, choice), { standard: 'wcag21aa', failOn: 'serious', known: [] }, 'a scan of before reads as it always did');
  assert.deepEqual(scanValue({}, { ...choice, frames: true }), { standard: 'wcag21aa', failOn: 'serious', known: [], frames: true });
  assert.equal('frames' in scanValue({ frames: true }, { ...choice, frames: false }), false, 'the tick taken off');
  assert.equal(scanValue({ frames: true, target: 'the form' }, choice).frames, true, 'a caller that says nothing of it changes nothing');
  assert.deepEqual(scanValue({ frames: true, ignore: ['.ad'], partNames: { '.ad': 'the ad' } }, { ...choice, frames: true, bestPractice: true }), { frames: true, ignore: ['.ad'], partNames: { '.ad': 'the ad' }, standard: 'wcag21aa', failOn: 'serious', known: [], bestPractice: true });
});

test('the run page says of the frames what the engine says', () => {
  for (const d of [null, {}, { framesNotScanned: 0 }, { framesNotScanned: 1 }, { framesNotScanned: 2 }, { frames: true, framesNotScanned: 1 }, { frames: true, framesNotScanned: 4 }, { frames: true }]) {
    assert.equal(framesWords(d), engineWords(d), JSON.stringify(d));
  }
  assert.equal(framesWords({ framesNotScanned: 2 }), 'This scan did not look inside 2 frames of the page. To scan them too, tick “Also inside frames” on the step.');
});

test('the step says on the test page that its scan looks inside frames', () => {
  assert.equal(accessibilitySentence({}), 'of the page (WCAG 2.1 AA)');
  assert.equal(accessibilitySentence({ frames: true }), 'of the page and its frames (WCAG 2.1 AA)');
  assert.equal(accessibilitySentence({ frames: true, target: 'dialog “Checkout”', standard: 'wcag22aa', bestPractice: true, ignore: ['.ad'] }), 'of dialog “Checkout” and its frames (WCAG 2.2 AA and best practices), 1 part left out');
});
