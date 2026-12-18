import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteOf, pageOf, nameFor, cleanLocators, looksAlike, fingerprintOf, sameFrame } from './pageElements.js';

const step = (action_type, ...l) => ({ action_type, ...Object.fromEntries(l.map((v, i) => [`locator_value_${i + 1}`, v])) });

test('siteOf: a website is the same on www, staging and production, and never another one', () => {
  for (const u of ['https://www.example.com/default.mi', 'https://staging.example.com/', 'http://EXAMPLE.com?x=1']) assert.equal(siteOf(u), 'example.com');
  assert.equal(siteOf('https://shop.example.co.uk/a'), 'example.co.uk');
  assert.equal(siteOf('https://en.sleepcountry.ca/'), 'sleepcountry.ca');
  assert.notEqual(siteOf('https://one.vercel.app/'), siteOf('https://two.vercel.app/'), 'a host of many customers is not one website');
  assert.equal(siteOf('http://localhost:3000/x'), 'localhost:3000');
  assert.notEqual(siteOf('http://localhost:3000'), siteOf('http://localhost:8099'));
  assert.equal(siteOf('http://10.0.0.4:8080/'), '10.0.0.4:8080');
  for (const none of ['', null, '{{BASE_URL}}/x', 'about:blank', 'file:///etc/passwd']) assert.equal(siteOf(none), '');
  assert.equal(pageOf('https://a.com/search/find.mi?x=1#y'), '/search/find.mi');
});

test('nameFor: what it says and what it is, from the selectors', () => {
  assert.equal(nameFor(step('click', "//form//button[normalize-space(.)='Sign In']")), 'Sign In button');
  assert.equal(nameFor(step('fill', "//input[@aria-label='email or member number']")), 'Email or member number field');
  assert.equal(nameFor(step('click', '[data-testid="add-btn"]', 'div > button')), 'Add button');
  assert.equal(nameFor(step('click', "//div[@aria-label='Thu Dec 24 2026']//span[normalize-space(.)='24']")), 'Thu Dec 24 2026');
  assert.equal(nameFor(step('click', 'div.sc-1')), 'Unnamed element');
  assert.equal(nameFor(step('click', '.x a')), 'Unnamed link');
});

test('cleanLocators: one to seven texts, each once', () => {
  assert.deepEqual(cleanLocators([' #a ', '', null, '#b', '#a']), ['#a', '#b']);
  assert.throws(() => cleanLocators(['', null]), /at least one/);
  assert.throws(() => cleanLocators([{ a: 1 }]), /a text/);
  assert.throws(() => cleanLocators('#a'), /list/);
  assert.throws(() => cleanLocators(Array.from({ length: 8 }, (_, i) => `#a${i}`)), /at most 7/);
});

test('looksAlike: the same first selector or two the same, in one frame, on any website', () => {
  const e = (locators, more = {}) => ({ site: 'a.com', frame_chain: null, locators, ...more });
  assert.ok(looksAlike(e(['#go', '.x']), e(['#go', '.y'])));
  assert.ok(looksAlike(e(['#new', '#go', '.x']), e(['#go', '.x'])));
  assert.ok(looksAlike(e(['#new', '#go']), e(['#go', '.y'])), 'changed since, the old one kept behind');
  assert.ok(!looksAlike(e(['#new', '.x']), e(['#go', '.x'])), 'one backup in common says little');
  assert.ok(looksAlike(e(['#go']), e(['#go'], { site: 'b.com' })));
  assert.ok(!looksAlike(e(['#go']), e(['#go'], { frame_chain: [{ url: 'x' }] })));
  assert.ok(!looksAlike(e(['/html/body/div[2]']), e(['/html/body/div[2]', '.q'])), 'a place in the page is no name');
});

test('a frame reads the same whatever order its keys are in', () => {
  assert.ok(sameFrame([{ a: 1, b: 2 }], [{ b: 2, a: 1 }]));
  assert.equal(fingerprintOf(['#x'], [{ a: 1, b: 2 }]), fingerprintOf(['#x'], [{ b: 2, a: 1 }]));
  assert.notEqual(fingerprintOf(['#x']), fingerprintOf(['#x', '#y']));
});
