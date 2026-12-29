import test from 'node:test';
import assert from 'node:assert/strict';
import { signedScreenshot, screenshotLinkOpens, ownPictureKey, withScreenshotLink, CARD_TTL, DASHBOARD_TTL } from './screenshotLinks.js';

const run = '3788002d-15ca-4524-9dc5-e345cfcabaa8', other = '11111111-2222-4333-8444-555555555555', file = 'step-001.png';
const secret = 'x'.repeat(40), now = Date.parse('2026-12-30T10:20:00Z');
const parts = (link) => Object.fromEntries(new URL(link, 'https://x').searchParams);

test('a signed link opens its one picture until it ends, and nothing else', () => {
  const q = parts(signedScreenshot(`${run}/${file}`, { ttl: CARD_TTL, now, secret }));
  assert.equal(screenshotLinkOpens(run, file, q, { now, secret }), true);
  assert.equal(screenshotLinkOpens(run, file, q, { now: now + 3 * 3600e3, secret }), false, 'ended');
  assert.equal(screenshotLinkOpens(run, 'step-002.png', q, { now, secret }), false, 'another step');
  assert.equal(screenshotLinkOpens(other, file, q, { now, secret }), false, 'another run');
  assert.equal(screenshotLinkOpens(run, file, { ...q, until: String(Number(q.until) + 3600) }, { now, secret }), false, 'a later end');
  assert.equal(screenshotLinkOpens(run, file, q, { now, secret: 'y'.repeat(40) }), false, 'another server');
  for (const bad of [{}, { until: q.until }, { sig: q.sig }, { until: [q.until], sig: [q.sig] }, { until: q.until, sig: '' }, { until: 'soon', sig: q.sig }]) assert.equal(screenshotLinkOpens(run, file, bad, { now, secret }), false);
});

test('how long: at least the time asked for, at most an hour more, and the same address while a page keeps asking', () => {
  for (const ttl of [CARD_TTL, DASHBOARD_TTL]) {
    const left = Number(parts(signedScreenshot(`${run}/${file}`, { ttl, now, secret })).until) - now / 1000;
    assert.ok(left >= ttl && left <= ttl + 3600, String(left));
  }
  assert.equal(signedScreenshot(`${run}/${file}`, { now, secret }), signedScreenshot(`${run}/${file}`, { now: now + 2000, secret }));
});

test('a link is only made for a picture we keep, of the run the result belongs to', () => {
  const key = `${run}/${file}`;
  assert.equal(ownPictureKey({ run_id: run, screenshot_path: key }), key);
  assert.equal(ownPictureKey({ run_id: run, screenshot_storage: 'cloud', screenshot_url: `/api/screenshots/${key}`, screenshot_path: key }), key);
  assert.equal(ownPictureKey({ run_id: run, screenshot_path: `/tmp/qa-screenshots/${key}` }), key, 'an old row with the whole path');
  assert.equal(ownPictureKey({ run_id: run, screenshot_path: `${other}/${file}` }), null, 'reported under another run');
  assert.equal(ownPictureKey({ run_id: run, screenshot_storage: 'cloud', screenshot_url: `https://elsewhere.example/${key}` }), null, 'another server');
  for (const s of ['device', 'expired', 'full']) assert.equal(ownPictureKey({ run_id: run, screenshot_storage: s, screenshot_path: key }), null);
  for (const p of [null, '', `${run}/../x.png`, `${run}/x.html`]) assert.equal(ownPictureKey({ run_id: run, screenshot_path: p }), null);
});

test('a result carries the link; an address of ours in screenshot_url becomes it, any other stays', () => {
  const key = `${run}/${file}`;
  const ours = withScreenshotLink({ run_id: run, screenshot_storage: 'cloud', screenshot_url: `/api/screenshots/${key}`, screenshot_path: key }, { now, secret });
  assert.match(ours.screenshot_link, /\?until=\d{10}&sig=/); assert.equal(ours.screenshot_url, ours.screenshot_link); assert.equal(ours.screenshot_path, key);
  const hosted = withScreenshotLink({ run_id: run, screenshot_storage: 'runner', screenshot_url: null, screenshot_path: key }, { now, secret });
  assert.ok(hosted.screenshot_link); assert.equal(hosted.screenshot_url, null);
  const device = { run_id: run, screenshot_storage: 'device', screenshot_url: 'http://localhost:4711/x.png', screenshot_path: key };
  assert.deepEqual(withScreenshotLink(device, { now, secret }), device);
});
