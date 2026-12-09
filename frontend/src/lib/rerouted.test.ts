import test from 'node:test';
import assert from 'node:assert/strict';
import { reroutedSaying } from './rerouted.ts';

const note = { from: 'CPC-PC', reason: 'bot-protection', vendor: 'Akamai Bot Manager', at: '2026-11-24T10:00:00.000Z' };

test('a run handed to the cloud after a site refused it on a computer: the page says what happened and that it uses cloud minutes', () => {
  const done = reroutedSaying(note);
  assert.equal(done?.title, 'Run again in the cloud: Akamai Bot Manager refused it on CPC-PC');
  assert.match(done?.detail || '', /what you see here is that run\. It used cloud minutes\.$/);
  // While the cloud run is still waiting or going.
  assert.match(reroutedSaying(note, { running: true })?.detail || '', /is trying once more from its own computers\. This uses cloud minutes\.$/);
  // The cloud was refused as well.
  assert.match(reroutedSaying(note, { blockedAgain: true })?.detail || '', /^The cloud was refused too/);
});

test('an ordinary run says nothing', () => {
  assert.equal(reroutedSaying(null), null);
  assert.equal(reroutedSaying(undefined), null);
  assert.equal(reroutedSaying({ ...note, from: '' }), null);
});
