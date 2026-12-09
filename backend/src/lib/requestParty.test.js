import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hostOf, siteOf, isTracker, partyOf, testedSites, couldAffectPage } from './requestParty.js';

test('the site a host belongs to', () => {
  assert.equal(siteOf('https://en.sleepcountry.ca/cart?x=1'), 'sleepcountry.ca');
  assert.equal(siteOf('api.sleepcountry.ca'), 'sleepcountry.ca');
  assert.equal(siteOf('https://www.shop.co.uk/'), 'shop.co.uk', 'a two-part ending is not the site');
  assert.equal(siteOf('https://www.google.co.in/pagead/x'), 'google.co.in');
  assert.equal(siteOf('shop.com.au'), 'shop.com.au');
  assert.equal(siteOf('http://localhost:3000/app'), 'localhost');
  assert.equal(siteOf('http://192.168.1.20:8080/'), '192.168.1.20', 'an address in numbers is its own site');
  assert.equal(siteOf('EXAMPLE.com.'), 'example.com');
  assert.equal(siteOf(''), ''); assert.equal(siteOf(null), ''); assert.equal(siteOf('not a url ://'), '');
  assert.equal(hostOf('https://User@Shop.Example:8443/x'), 'shop.example');
});

test('whose server: the tested site, a service that only watches or advertises, or another company', () => {
  const site = 'https://en.sleepcountry.ca/';
  assert.equal(partyOf('https://en.sleepcountry.ca/api/storefront/carts', site), 'site');
  assert.equal(partyOf('https://api.sleepcountry.ca/v1/stores', site), 'site', 'a subdomain is the site');
  assert.equal(partyOf('https://metrics.sleepcountry.ca/b/ss/x', site), 'site');
  // The eight requests that failed in the run this was written from.
  assert.equal(partyOf('https://a.klaviyo.com/client/sessions/?company_id=RzmJu6', site), 'tracker');
  assert.equal(partyOf('https://a.klaviyo.com/onsite/track-analytics?company_id=RzmJu6', site), 'tracker');
  assert.equal(partyOf('https://js-cdn.dynatrace.com/jstag/17a2d2e42ea/bf32255miw/7dd11f0c349ed7e7_complete.js', site), 'tracker');
  assert.equal(partyOf('https://www.google.co.in/pagead/1p-user-list/16644217998/?random=1795491987670', site), 'tracker');
  // Others seen on the same page.
  for (const u of ['https://q.clarity.ms/collect', 'https://15457430.fls.doubleclick.net/activityi', 'https://analytics.tiktok.com/api/v2/pixel', 'https://ct.pinterest.com/v3/', 'https://bat.bing.com/action/0', 'https://match.adsrvr.org/track/cmf/generic', 'https://c.amazon-adsystem.com/aax2/apstag.js', 'https://connect.facebook.net/en_US/fbevents.js', 'https://www.facebook.com/tr/?id=1', 'https://www.googletagmanager.com/gtm.js?id=GTM-X', 'https://sleepcountrycanada.pxf.io/c/1/2/3', 'https://o123.ingest.sentry.io/api/1/envelope/']) {
    assert.equal(partyOf(u, site), 'tracker', u);
  }
  // Companies that also do real work for a page: only their watching addresses are on the list.
  for (const u of ['https://www.google.com/recaptcha/api.js', 'https://accounts.google.com/gsi/client', 'https://maps.googleapis.com/maps/api/js', 'https://connect.facebook.net/en_US/sdk.js', 'https://www.bing.com/maps/sdk', 'https://fonts.gstatic.com/s/inter.woff2', 'https://cdn11.bigcommerce.com/s-x/stencil/theme-bundle.main.js', 'https://js.stripe.com/v3/', 'https://cdn.cookielaw.org/scripttemplates/otSDKStub.js', 'https://cdn.optimizely.com/js/1.js', 'https://apps.bazaarvoice.com/deployments/x/bv.js']) {
    assert.equal(partyOf(u, site), 'other', u);
  }
  assert.equal(isTracker('https://a.klaviyo.com/x'), true);
  assert.equal(isTracker('https://example.com/x'), false);
  assert.equal(isTracker(null), false);
});

test('the tested site wins over the list, and a test can have more than one site', () => {
  assert.equal(partyOf('https://a.klaviyo.com/api/v1/x', 'https://www.klaviyo.com/login'), 'site', 'a test of the tracker\'s own product');
  const sites = testedSites([{ url: 'https://shop.test/' }, { url: 'https://shop.test/cart', executed_url: 'https://login.sso.example/authorize' }, { url: null }, { url: 'about:blank' }, {}]);
  assert.deepEqual(sites, ['shop.test', 'sso.example']);
  assert.equal(partyOf('https://login.sso.example/token', sites), 'site');
  assert.equal(partyOf('https://shop.test/x', []), 'other', 'no known site: nothing is called the site');
  assert.equal(partyOf('https://shop.test/x', null), 'other');
  assert.deepEqual(testedSites(null), []);
});

test('could a failed request be why a step failed: the site\'s always, a tracker\'s never, another company\'s when it carries code or data', () => {
  const site = ['shop.test'];
  assert.equal(couldAffectPage({ type: 'image', url: 'https://shop.test/logo.png' }, site), true);
  assert.equal(couldAffectPage({ type: 'fetch', url: 'https://a.klaviyo.com/client/sessions/' }, site), false);
  assert.equal(couldAffectPage({ type: 'script', url: 'https://js-cdn.dynatrace.com/jstag/x_complete.js' }, site), false);
  for (const type of ['document', 'script', 'stylesheet', 'xhr', 'fetch', 'websocket', 'eventsource']) assert.equal(couldAffectPage({ type, url: 'https://cdn.platform.example/x' }, site), true, type);
  for (const type of ['image', 'font', 'media', 'ping', 'other', undefined]) assert.equal(couldAffectPage({ type, url: 'https://cdn.platform.example/x' }, site), false, String(type));
  assert.equal(couldAffectPage(null, site), false);
});
