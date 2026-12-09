import test from 'node:test';
import assert from 'node:assert/strict';
import { slackAnswer, slackRefusal } from './slackWords.ts';

test('what Slack answered is said in words, never as a number', () => {
  assert.equal(slackAnswer('Slack returned 404 (webhook removed?)'), 'Slack says this address does not exist. Check that the saved address is the whole one Slack gave you and that it still exists in Slack, then paste it again.');
  assert.match(slackAnswer('Slack returned 403'), /^Slack says this address may no longer be used\./);
  assert.match(slackAnswer('Slack returned 410'), /archived/);
  assert.match(slackAnswer('Slack returned 429'), /too many messages/);
  assert.match(slackAnswer('Slack returned 503'), /^Slack is not answering right now\./);
  assert.match(slackAnswer('Slack returned 400'), /^Slack did not accept the message\./);
  for (const code of [400, 403, 404, 410, 429, 500, 502, 503]) assert.ok(!/\d{3}|its answer was/.test(slackRefusal(code)), slackRefusal(code));
});

test('the other answers of the server keep their plain words', () => {
  assert.equal(slackAnswer('No Slack webhook is saved'), 'No Slack address is saved yet. Paste one and press Save first.');
  assert.equal(slackAnswer('The address starts with https://hooks.slack.com/'), 'This does not look like a Slack address. It starts with https://hooks.slack.com/');
  assert.equal(slackAnswer(undefined), 'That did not work');
  assert.equal(slackAnswer('Something else'), 'Something else');
});
