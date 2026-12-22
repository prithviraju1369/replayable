import test from 'node:test';
import assert from 'node:assert/strict';
import { requestName, requestSentence, answerWords, pathWords, callRuleWords } from './stepWords.js';
import { humanizeStepError } from './stepErrors.js';

test('a request is named by words, not by its address', () => {
  assert.equal(requestName('https://shop.test/api/v2/orders/1041?x=1'), 'orders');
  assert.equal(requestName('*/api/orderItems/*'), 'order items');
  assert.equal(requestName('https://shop.test/api/'), 'shop.test');
  assert.equal(requestSentence('POST', '/api/orders'), 'Sent “orders”');
  assert.deepEqual([200, 301, 401, 404, 418, 503, null].map(answerWords), ['Worked', 'Sent elsewhere', 'Not signed in', 'Not found', 'Refused', 'Server error', 'No answer']);
  assert.equal(pathWords('$.items[0].unitPrice'), 'items, 1st, unit Price');
});
test('a rule about a request is a sentence', () => {
  assert.equal(callRuleWords({ field: 'status', op: 'equals', value: '201' }), 'it works (code 201)');
  assert.equal(callRuleWords({ field: 'responseBody', path: '$.status', op: 'equals', value: 'paid' }), 'in the answer, “status” is “paid”');
  assert.equal(callRuleWords({ field: 'duration', op: 'lt', value: '1000' }), 'the server answers within 1 s');
});
test('a failed request check says what happened; the technical text stays in the details', () => {
  const say = (t: string) => { const h = humanizeStepError(t)!; assert.equal(h.detail, t); return h.summary; };
  assert.equal(say('Expected network:*/api/orders* — no XHR/fetch requests happened since step 2 (click)'), 'The page never contacted the server about “orders”; it sent nothing at all');
  assert.equal(say('Expected network:*/api/orders* — saw 2 request(s) since step 2 (click), none matched URL/method: GET 200 /x'), 'The page never contacted the server about “orders”. It did contact it about other things');
  assert.equal(say('Expected exactly 1 call(s) to network:*/api/orders*, saw 2'), 'The page contacted the server about “orders” 2 times, but it should be exactly once');
  assert.equal(say('Expected network:*/api/pay was NOT called, but it was called — POST 200 /api/pay'), 'The page contacted the server about “pay”, which must never happen here');
  assert.equal(say('Network assertion failed for */api/orders* — 1 matching request(s) found, none passed:\n  candidate 1 (POST 500 https://x/api/orders): status[equals]: expected 201, got 500'), 'The page contacted the server about “orders”, but not as expected. The result was “server error” (code 500), but it should be code 201');
  assert.equal(say('Network assertion failed for */api/orders* — 1 matching request(s) found, none passed:\n  candidate 1 (POST 201 x): responseBody[equals]: expected "paid", got "failed"'), 'The page contacted the server about “orders”, but not as expected. The answer should be “paid”, but it was “failed”');
});

test('a pattern and "one more than it was" are never shown as code', () => {
  assert.equal(humanizeStepError('the number “₹1,299.50”: text should match the pattern ^₹[\\d,]+\\.\\d{2}$ (it reads “₹1.5”)')!.summary, 'the number “₹1,299.50” no longer looks the way it should: it reads “₹1.5”');
  assert.equal(humanizeStepError('badge “4”: text should be the number 3 + 1 (it reads “3”)')!.summary, 'badge “4” should be 1 more than it was: it was 3 earlier in this run, and now it is “3”');
});

test('a field there whatever it holds is said apart from one that is there with a value', () => {
  assert.equal(callRuleWords({ field: 'responseBody', path: '$.profile.bio', op: 'isThere' }), 'in the answer, “profile, bio” is there, also when it holds nothing');
  assert.equal(callRuleWords({ field: 'responseBody', path: '$.profile.bio', op: 'exists' }), 'in the answer, “profile, bio” is there');
  assert.equal(callRuleWords({ field: 'responseBody', op: 'notContains', value: 'quantity[92]' }), 'the answer does not contain “quantity[92]”');
});

test('several messages to one address: the closest is said, and one that was never seen is said to be missing', () => {
  const failed = (...calls: string[]) => humanizeStepError(`Network assertion failed for */v1/interact* — ${calls.length} matching request(s) found, none passed:\n${calls.map((c, i) => `  candidate ${i + 1} (POST 200 https://x/v1/interact): ${c}`).join('\n')}`)!;
  const other = 'requestBody[equals]: expected "Atlanta, GA", got undefined; requestBody[equals]: expected "Results", got "Welcome"';
  const late = failed(other);
  assert.match(late.summary, /^The message this check looks for was not seen while it waited\. The page did contact the server about .+ once, but with other content\. /);
  assert.match(late.next ?? '', /Wait up to \(seconds\)/);
  const near = failed(other, 'requestBody[equals]: expected "Atlanta", got "Miami"');
  assert.match(near.summary, / 2 times, but not as expected\. In the closest one, .+“Atlanta”, but it was “Miami”$/);
  assert.equal(near.next, undefined);
});
