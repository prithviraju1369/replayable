import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCameFrom } from './cameFrom.ts';

test('from a site of your own: the carried site, first page, link page and campaign', () => {
  assert.deepEqual(readCameFrom('?came_ref=linkedin.com&came_land=%2Fplaywright-test-recorder&came_page=%2Fpricing&utm_source=newsletter&utm_campaign=dec', 'http://localhost:3000/pricing', '/signup'),
    { ref: 'linkedin.com', land: '/playwright-test-recorder', page: '/pricing', utm_source: 'newsletter', utm_campaign: 'dec' });
});
test('a link straight to the dashboard: its referrer and the page it opened', () => {
  assert.deepEqual(readCameFrom('', 'https://www.producthunt.com/posts/replayable', '/signup'), { ref: 'www.producthunt.com', land: '/signup' });
});
test('our own pages and no trace give nothing', () => {
  assert.equal(readCameFrom('', 'http://localhost:3000/', '/signup'), null);
  assert.equal(readCameFrom('', '', '/'), null);
  assert.equal(readCameFrom('?code=abc', 'not an address', '/'), null);
});
test('a typed visit to the site still carries its first page', () => {
  assert.deepEqual(readCameFrom('?came_land=%2F&came_page=%2F', '', '/signup'), { land: '/', page: '/' });
});
