import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSource, cameFromText, heardText, siteName } from './signupSource.js';

test('cleanSource keeps a host, paths and short campaign words, and nothing else', () => {
  assert.deepEqual(cleanSource({ ref: 'https://www.LinkedIn.com/feed?x=1', land: '/pricing?a=b', page: '/', utm_source: 'news', evil: 'x' }),
    { ref: 'linkedin.com', land: '/pricing', page: '/', utm_source: 'news' });
  assert.equal(cleanSource({ ref: 'localhost', land: 'javascript:alert(1)' }), null);
  assert.equal(cleanSource({ land: '/a b' }), null);
  assert.equal(cleanSource('linkedin.com'), null);
  assert.equal(cleanSource(null), null);
  assert.equal(cleanSource({ ref: 'x'.repeat(130) + '.com' }), null);
});

test('sites by their everyday names; Google pages that are not search keep their own', () => {
  assert.equal(siteName('google.co.in'), 'Google search');
  assert.equal(siteName('com.google.android.googlequicksearchbox'), 'Google search');
  assert.equal(siteName('gemini.google.com'), 'Gemini');
  assert.equal(siteName('chromewebstore.google.com'), 'Chrome Web Store');
  assert.equal(siteName('chatgpt.com'), 'ChatGPT');
  assert.equal(siteName('lnkd.in'), 'LinkedIn');
  assert.equal(siteName('blog.example.org'), 'blog.example.org');
});

test('the Admin page line', () => {
  assert.equal(cameFromText({ ref: 'google.com', land: '/playwright-test-recorder' }), 'Google search; first read /playwright-test-recorder');
  assert.equal(cameFromText({ land: '/' }), 'No link to follow (typed the address, a bookmark, or an app or email); first read the home page');
  assert.equal(cameFromText({ utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'dec', land: '/' }), 'campaign dec, newsletter / email; first read the home page');
  assert.equal(cameFromText(null), null);
  assert.equal(heardText('friend', 'Ravi at work'), 'A friend or colleague: Ravi at work');
  assert.equal(heardText('nonsense', 'x'), null);
});
