import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsYouKind, needsYouWords } from './needsYou.ts';

test('waiting for a person: a question and the review, not while they are in control', () => {
  assert.equal(needsYouKind('paused', false), 'question');
  assert.equal(needsYouKind('paused', true), null);
  assert.equal(needsYouKind('review', false), 'review');
  for (const p of ['starting', 'working', 'saving', 'saved', 'discarded', 'error']) assert.equal(needsYouKind(p, false), null);
});

test('the notification says who waits and what it asked, cut to a readable length', () => {
  assert.deepEqual(needsYouWords('question', 'Ask Replayable', '  It cannot show\nthat this is done '), { title: 'Ask Replayable is waiting for you', body: 'It cannot show that this is done' });
  assert.equal(needsYouWords('question', 'Ask Replayable', 'x'.repeat(300)).body.length, 160);
  assert.match(needsYouWords('question', 'Ask Replayable', '').body, /goes on when you answer/);
  assert.match(needsYouWords('review', 'Ask Replayable').title, /done/);
});
