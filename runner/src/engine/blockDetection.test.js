import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectBlockPage, probeBlockPage, blockedMessage, notAttemptedMessage } from './blockDetection.js';

const akamai = { title: 'Access Denied', text: "Access Denied\nYou don't have permission to access \"http://www.shop.example/default.mi\" on this server.\nReference #18.c7543f17.1794216244.b07af850\nhttps://errors.edgesuite.net/18.c7543f17.1794216244.b07af850", url: 'https://www.shop.example/default.mi' };

test('detectBlockPage: Akamai access-denied notice with its reference', () => {
  const b = detectBlockPage(akamai);
  assert.equal(b.vendor, 'Akamai Bot Manager');
  assert.equal(b.reference, '18.c7543f17.1794216244.b07af850');
  assert.equal(b.url, akamai.url);
});

test('detectBlockPage: Cloudflare challenge and block pages', () => {
  assert.equal(detectBlockPage({ title: 'Just a moment...', text: 'www.example.com\nChecking if the site connection is secure\nRay ID: 8a1b2c3d4e5f' }).vendor, 'Cloudflare');
  assert.equal(detectBlockPage({ title: 'Attention Required! | Cloudflare', text: 'Sorry, you have been blocked\nCloudflare Ray ID: 7f00' }).reference, '7f00');
});

test('detectBlockPage: PerimeterX, Imperva and DataDome signatures', () => {
  assert.equal(detectBlockPage({ title: 'Access Denied', text: 'Access to this page has been denied because we believe you are using automation tools. Reference ID: abc-123 px-captcha' }).vendor, 'PerimeterX / HUMAN');
  assert.equal(detectBlockPage({ title: '', text: 'Request unsuccessful. Incapsula incident ID: 123-456' }).vendor, 'Imperva / Incapsula');
  assert.equal(detectBlockPage({ title: '', text: 'Please verify you are a human', html: '<script src="https://geo.captcha-delivery.com/captcha/"></script>' }).vendor, 'DataDome');
});

test('detectBlockPage: ordinary pages, bare 403s and long articles mentioning vendors are not blocks', () => {
  assert.equal(detectBlockPage({ title: 'Shop Example Rewards', text: 'Find & Reserve\nSign In\n' + 'x'.repeat(100) }), null);
  assert.equal(detectBlockPage({ title: '403 Forbidden', text: '403 Forbidden\nnginx' }), null, 'no vendor signature, no claim');
  assert.equal(detectBlockPage({ title: 'How Akamai works', text: 'Reference #1.2 errors.edgesuite.net '.padEnd(7000, 'words about bot management ') }), null, 'too long to be a block notice');
});

test('messages name the vendor, the reference, and both ways forward', () => {
  const b = detectBlockPage(akamai);
  const m = blockedMessage(b, { atStep: 1 });
  assert.match(m, /blocked the automated browser at step 1: Akamai Bot Manager \(reference 18\./);
  assert.match(m, /own browser/); assert.match(m, /bypass header/);
  assert.equal(notAttemptedMessage(b, 1), 'Not attempted: the site blocked the automated browser at step 1 (Akamai Bot Manager).');
});

// ---- Signatures captured from live sites on 2026-11-11 ----------------------------------
test('branded Akamai refusal page is recognised by its reference number', () => {
  const hit = detectBlockPage({ title: 'adidas', text: 'adidas Reference Error: 18.547c4117.1794367708.25cc3b70 UNFORTUNATELY WE ARE UNABLE TO GIVE YOU ACCESS TO OUR SITE AT THIS TIME. A security issue was automatically identified, when you tried to access the website.' });
  assert.equal(hit.vendor, 'Akamai Bot Manager');
  assert.equal(hit.reference, '18.547c4117.1794367708.25cc3b70');
});

test('PerimeterX notice with the phrase only in the title, and the press-and-hold overlay on a loaded page', () => {
  const full = detectBlockPage({ title: 'Access to this page has been denied', text: 'Press & Hold to confirm you are a human (and not a bot). Reference ID 02cdd1a4-dd80-11f1-a16a-3bc593a83b69', markers: { pxCaptcha: true } });
  assert.equal(full.vendor, 'PerimeterX / HUMAN');
  assert.equal(full.reference, '02cdd1a4-dd80-11f1-a16a-3bc593a83b69');
  const longPage = 'Departments Services Shop now '.repeat(400);
  assert.equal(detectBlockPage({ title: 'Shop', text: longPage + ' Robot or human? Activate and hold the button to confirm that you\'re human. PRESS & HOLD' }).vendor, 'PerimeterX / HUMAN');
  assert.equal(detectBlockPage({ title: 'Shop', text: longPage, markers: { pxCaptcha: true } }).vendor, 'PerimeterX / HUMAN');
});

test('DataDome captcha frame and a page that is only a Turnstile gate', () => {
  assert.equal(detectBlockPage({ title: 'leboncoin.fr', text: '', markers: { dataDomeFrame: true } }).vendor, 'DataDome');
  assert.equal(detectBlockPage({ title: 'nowsecure.nl', text: 'NOWSECURE BY NODRIVER', markers: { turnstile: true } }).vendor, 'Cloudflare');
});

test('not a block: a Turnstile widget on a real form, a long article naming the vendors, a plain 403 notice', () => {
  const form = 'Sign in to your account. Email Password Remember me Forgot your password? Create an account. '.repeat(4);
  assert.equal(detectBlockPage({ title: 'Sign in', text: form, markers: { turnstile: true } }), null);
  assert.equal(detectBlockPage({ title: 'How bot protection works', text: ('Akamai, Cloudflare Ray ID, Incapsula incident ID and DataDome captcha explained. ').repeat(200) }), null);
  assert.equal(detectBlockPage({ title: 'Forbidden', text: 'You do not have access to this project. Ask an owner to invite you.' }), null);
  assert.equal(detectBlockPage({ title: 'Game', text: 'Press and hold the space bar to charge your jump.' }), null);
});

test('probe reads a near-empty page again after a moment: the captcha frame arrives after load', async () => {
  let reads = 0;
  const page = {
    title: async () => 'leboncoin.fr', url: () => 'https://www.leboncoin.fr/', content: async () => '<html></html>',
    waitForTimeout: async () => {},
    evaluate: async (fn) => { const src = String(fn); if (src.includes('innerText')) return ''; reads++; return { dataDomeFrame: reads > 1 }; },
  };
  assert.equal(await probeBlockPage(page), null);
  reads = 0;
  assert.equal((await probeBlockPage(page, { settle: true })).vendor, 'DataDome');
});
