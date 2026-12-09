import test from 'node:test';
import assert from 'node:assert/strict';
import { otherSiteHost, otherSiteNote, notSeen, withOtherSiteNote } from './otherSite.js';

const SPEC = { urlPattern: '*://events.backtrace.io/api/*', background: { kind: 'other-site', host: 'events.backtrace.io', other: true } };
const LINE = 'This message goes to another site (events.backtrace.io) in the background: it may not be sent on the computer that ran the test.';
const err = (message, details) => Object.assign(new Error(message), { details });

test('a check of a message to another site says which site; one of the tested site says nothing', () => {
  assert.equal(otherSiteHost(SPEC), 'events.backtrace.io');
  assert.equal(otherSiteNote(SPEC), LINE);
  assert.equal(otherSiteNote({ background: { kind: 'tracking', host: 'www.Google-Analytics.com', other: true } }), LINE.replace('events.backtrace.io', 'google-analytics.com'));
  for (const spec of [null, {}, { background: null }, { background: { kind: 'tracking', host: 'shop.example', other: false } }, { background: { kind: 'other-site', host: '' , other: true } }]) assert.equal(otherSiteNote(spec), '');
});

test('the line is added once, and only when the message was not seen', () => {
  const none = withOtherSiteNote(err('Expected network:*://events.backtrace.io/api/* to be called, but no matching request was found', { kind: 'network', candidates: [] }), SPEC);
  assert.equal(none.message, `Expected network:*://events.backtrace.io/api/* to be called, but no matching request was found\n${LINE}`);
  assert.equal(withOtherSiteNote(none, SPEC).message.split(LINE).length, 2, 'not twice');
  // Fewer than asked for is "not seen" too; more than allowed is not.
  assert.equal(notSeen(err('x', { expectedCalls: { op: 'eq', value: 2 }, callCount: 1 })), true);
  assert.equal(notSeen(err('x', { expectedCalls: { op: 'eq', value: 1 }, callCount: 3 })), false);
  // It came and held something else (a wrong status): the site answered, so the line would mislead.
  const wrong = withOtherSiteNote(err('Network assertion failed for network:*: status should be 200 (it is 500)', { kind: 'network', candidates: [{ status: 500 }] }), SPEC);
  assert.doesNotMatch(wrong.message, /another site/);
  // "It never happens" that failed means it WAS sent.
  assert.doesNotMatch(withOtherSiteNote(err('It was called', { notCalled: true, candidates: [] }), SPEC).message, /another site/);
  // The tested site's own message: nothing added.
  assert.doesNotMatch(withOtherSiteNote(err('no matching request', { candidates: [] }), { urlPattern: '*/api/cart' }).message, /another site/);
});
