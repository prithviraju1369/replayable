import test from 'node:test';
import assert from 'node:assert/strict';
import { groupByTriggerStep, isTriggerType, triggerStepOf, siteOf, testedSites, isSiteRequest, type NetworkEntry } from './networkLog.ts';

const TYPES: Record<number, string> = { 1: 'navigate', 2: 'fill', 3: 'click', 4: 'assert-network-request', 5: 'wait-for-url', 6: 'wait', 7: 'click' };
const typeOf = (n: number) => TYPES[n];
const row = (id: string, step: number | null) => ({ id, e: { step } as NetworkEntry });

test('checks, waits, arrivals and dialog answers cannot cause a request', () => {
  for (const t of ['click', 'fill', 'navigate', 'press', 'switch-tab', null]) assert.equal(isTriggerType(t), true, String(t));
  for (const t of ['assert-network-request', 'assert-text-visible', 'visual-check', 'spacing-check', 'wait', 'wait-for-url', 'dialog']) assert.equal(isTriggerType(t), false, t);
});

test('a request during a check or a wait is listed under the interaction before it', () => {
  assert.equal(triggerStepOf(3, typeOf), 3);
  assert.equal(triggerStepOf(4, typeOf), 3);
  assert.equal(triggerStepOf(6, typeOf), 3);
  assert.equal(triggerStepOf(7, typeOf), 7);
  assert.equal(triggerStepOf(null, typeOf), null);
  assert.equal(triggerStepOf(9, typeOf), 9);                // no row for the step: left as it is
  assert.equal(triggerStepOf(1, () => 'wait'), 1);          // never below the first step
});

test('groups are in step order, requests before any step first, rows in their own order', () => {
  const groups = groupByTriggerStep([row('a', null), row('b', 1), row('c', 3), row('d', 5), row('e', 6), row('f', 7), row('g', 4)], typeOf);
  assert.deepEqual(groups.map(g => g.step), [null, 1, 3, 7]);
  assert.deepEqual(groups[2].rows.map(r => r.id), ['c', 'd', 'e', 'g']);
});

test('beside a failed step only a failed request to the tested site itself is named', () => {
  // The step results of a run of 2026-11-24 and three of its failed requests.
  const sites = testedSites([{ url: 'https://en.sleepcountry.ca/' }, { url: null }, { url: 'https://en.sleepcountry.ca/' }, { url: 'about:blank' }]);
  assert.deepEqual(sites, ['sleepcountry.ca']);
  const to = (url: string) => isSiteRequest({ url } as NetworkEntry, sites);
  assert.equal(to('https://www.google.co.in/pagead/1p-user-list/16644217998/?random=1795491987670'), false, 'the ad pixel the page had shown as "a request failed just before it"');
  assert.equal(to('https://a.klaviyo.com/client/sessions/?company_id=RzmJu6'), false);
  assert.equal(to('https://js-cdn.dynatrace.com/jstag/17a2d2e42ea/bf32255miw/7dd11f0c349ed7e7_complete.js'), false);
  assert.equal(to('https://en.sleepcountry.ca/login.php?action=check_login'), true);
  assert.equal(to('https://api.sleepcountry.ca/v1/stores'), true, 'a subdomain is the site');
  assert.equal(to('not an address'), false);
  assert.equal(isSiteRequest({ url: 'https://shop.test/x' } as NetworkEntry, []), false, 'no known site: nothing is called the site');
  // The same answers as the backend's lib/requestParty.js siteOf (its test has these too).
  assert.equal(siteOf('https://www.shop.co.uk/'), 'shop.co.uk');
  assert.equal(siteOf('shop.com.au'), 'shop.com.au');
  assert.equal(siteOf('http://localhost:3000/app'), 'localhost');
  assert.equal(siteOf('http://192.168.1.20:8080/'), '192.168.1.20');
  assert.equal(siteOf('EXAMPLE.com.'), 'example.com');
  assert.equal(siteOf(''), ''); assert.equal(siteOf(null), '');
});

// The usability review of 2026-12-06, B11: messages to other sites are told apart from the test's own.
test('a message to a site the test did not open is "from another site"', async () => {
  const { sitesOfRun, isOtherSite, namesOtherSite, patternSite, OTHER_SITE_LABEL } = await import('./networkLog.ts');
  const results = [
    { url: 'https://www.saucedemo.com/', page_url: 'https://www.saucedemo.com/inventory.html', action_type: 'navigate' },
    { url: 'https://www.saucedemo.com/inventory.html', action_type: 'api-call', value: JSON.stringify({ url: 'https://api.shop.test/orders' }) },
  ];
  const sites = sitesOfRun(results);
  assert.equal(isOtherSite({ url: 'https://www.saucedemo.com/static/app.js' }, sites), false);
  assert.equal(isOtherSite({ url: 'https://events.backtrace.io/api/summed-events/submit' }, sites), true);
  // A site one of the test's own steps names is part of the test.
  assert.equal(isOtherSite({ url: 'https://api.shop.test/orders' }, sites), false);
  // With no page known, nothing is called another site.
  assert.equal(isOtherSite({ url: 'https://events.backtrace.io/x' }, []), false);
  assert.equal(patternSite('*://events.backtrace.io/*'), patternSite('https://events.backtrace.io/api'));
  assert.equal(patternSite('/api/orders*'), '');
  assert.equal(namesOtherSite('https://events.backtrace.io/*', ['saucedemo.com'].concat(sites)), true);
  assert.equal(namesOtherSite('/api/orders*', sites), false);
  assert.equal(OTHER_SITE_LABEL, 'From another site, not part of the test');
});

// Review 2026-12-07, N8: a file is named by what it is and its real name; the heading says the tab's number.
test('a file the page loaded is named by what it is and its own name', async () => {
  const { fileMessageName, messagesLine } = await import('./networkLog.ts');
  assert.equal(fileMessageName({ url: 'https://www.saucedemo.com/assets/index-_YRElQXA.js', type: 'script' }), 'A script: index-_YRElQXA.js');
  assert.equal(fileMessageName({ url: 'https://www.saucedemo.com/assets/sauce-backpack-1200x1500.jpg?v=2', type: 'image' }), 'An image: sauce-backpack-1200x1500.jpg');
  assert.equal(fileMessageName({ url: 'https://www.saucedemo.com/assets/index.css', type: 'other' }), 'A stylesheet: index.css');
  assert.equal(fileMessageName({ url: 'https://www.saucedemo.com/inventory.html', type: 'document' }), 'A page: inventory.html');
  assert.equal(fileMessageName({ url: 'https://www.saucedemo.com/', type: 'document' }), 'A page: the site’s first page');
  // A call is named by what it asked for (stepWords), not here.
  assert.equal(fileMessageName({ url: 'https://shop.test/api/orders', type: 'fetch' }), null);
  assert.equal(fileMessageName({ url: 'https://shop.test/api/orders', type: 'other' }), null);
  assert.equal(messagesLine(18, 8), '18 messages: 10 with the site under test, 8 to other sites');
  assert.equal(messagesLine(10, 0), '10 messages with the site under test');
  assert.equal(messagesLine(1, 0), '1 message with the site under test');
});
