import test from 'node:test';
import assert from 'node:assert/strict';
import { deviceEvidenceHint, isDeviceSrc, screenshotRef, screenshotKeeping } from './screenshots.ts';

test('a screenshot kept on a computer that did not load: nobody is told to upgrade', () => {
  for (const access of ['granted', 'denied', 'prompt', 'unknown'] as const) {
    const text = deviceEvidenceHint({ access }).text;
    assert.ok(!/upgrade|part of Pro|plan/i.test(text), text);
    assert.match(text, /New screenshots are kept online and show everywhere, unless "Keep screenshots only on this computer" is on/);
  }
});

test('the browser asks first, or blocks: said as that, with what to press', () => {
  const ask = deviceEvidenceHint({ access: 'prompt', computer: 'MacBook-Pro' });
  assert.equal(ask.text, 'This screenshot is kept by the Replayable desktop app on MacBook-Pro. If that is this computer, your browser asks before this page may reach the app: press Show screenshot and choose Allow. New screenshots are kept online and show everywhere, unless "Keep screenshots only on this computer" is on for MacBook-Pro (Where tests run) or the storage is used up.');
  assert.equal(ask.retry, 'Show screenshot');
  const blocked = deviceEvidenceHint({ access: 'denied' });
  assert.match(blocked.text, /set "Apps on device" to Allow, then reload this page\. New screenshots/);
  assert.equal(blocked.retry, null);
  const closed = deviceEvidenceHint({ access: 'granted' });
  assert.match(closed.text, /^This screenshot is kept by the Replayable desktop app on the computer that ran the test\. To see it, open the desktop app on that computer/);
  assert.equal(closed.retry, 'Try again');
});

test('inside the desktop app on another computer than the one that ran it: it shows only there, and nothing here can change that', () => {
  const h = deviceEvidenceHint({ access: 'unknown', computer: 'MacBook-Pro', thisComputer: 'CPC-PC' });
  assert.equal(h.text, 'This screenshot is kept on MacBook-Pro, the computer that ran the test, and shows only there. New screenshots are kept online and show everywhere, unless "Keep screenshots only on this computer" is on for MacBook-Pro (Where tests run) or the storage is used up.');
  assert.equal(h.retry, null);
  // The same computer (whatever the case of its name): the app is closed, or it is asked again.
  assert.equal(deviceEvidenceHint({ access: 'unknown', computer: 'MacBook-Pro', thisComputer: 'macbook-pro' }).retry, 'Try again');
});

test('which addresses are on the viewer\'s own computer', () => {
  assert.equal(isDeviceSrc('http://localhost:4711/abc/step-001.png'), true);
  assert.equal(isDeviceSrc('http://127.0.0.1:4711/abc/step-001.png'), true);
  assert.equal(isDeviceSrc('/api/screenshots/abc/step-001.png'), false);
  assert.equal(isDeviceSrc('https://localhost.example.com/x.png'), false);
  assert.equal(isDeviceSrc(null), false);
  assert.deepEqual(screenshotRef({ screenshot_storage: 'device', screenshot_url: 'http://localhost:4711/r/step-001.png' }), { src: 'http://localhost:4711/r/step-001.png', storage: 'device' });
});

test('a picture we keep is shown by the link the server gives with the result, and by nothing else', () => {
  const link = '/api/screenshots/3788002d-15ca-4524-9dc5-e345cfcabaa8/step-001.png?until=1798700400&sig=abc_DEF-123';
  for (const storage of ['cloud', 'runner', undefined]) assert.deepEqual(screenshotRef({ screenshot_storage: storage, screenshot_url: null, screenshot_link: link }), { src: link, storage: storage ?? 'runner' });
  // The bare address opens nothing by itself, so it is not used as a picture.
  assert.equal(screenshotRef({ screenshot_storage: 'cloud', screenshot_url: link.split('?')[0] }), null);
  assert.equal(screenshotRef({ screenshot_storage: 'runner', screenshot_url: null, screenshot_link: null }), null);
  assert.equal(screenshotRef({ screenshot_storage: 'cloud', screenshot_url: null, screenshot_link: 'javascript:alert(1)' }), null);
  // Kept on a computer, no longer kept, never kept: no link of ours is followed.
  assert.equal(screenshotRef({ screenshot_storage: 'device', screenshot_url: '/api/screenshots/x/y.png', screenshot_link: link }), null);
  for (const storage of ['expired', 'full']) assert.equal(screenshotRef({ screenshot_storage: storage, screenshot_url: null, screenshot_link: link }), null);
});

test('where a computer\'s screenshots are kept: online by default, and the switch only where it means something', () => {
  const app = { kind: 'desktop', capabilities: { evidence: 'device', jobEvidence: true } };
  // Online, and the person may keep them on the computer instead.
  assert.deepEqual(screenshotKeeping(app), { local: false, label: 'Kept online', hint: 'While there is storage left; after that they stay on the computer', canSwitch: true });
  const kept = screenshotKeeping({ ...app, keep_screenshots_local: true });
  assert.deepEqual([kept.local, kept.label, kept.canSwitch], [true, 'Only on this computer', true]);
  assert.match(kept.hint || '', /takes no teammate's runs/);
  // Set to keep them, while the runner itself was started to upload: said, because it still uploads.
  assert.match(screenshotKeeping({ kind: 'local', capabilities: { evidence: 'cloud', jobEvidence: true }, keep_screenshots_local: true }).hint || '', /still set to upload them itself/);
  // An app from before 1.1.21 cannot upload per run.
  assert.deepEqual(screenshotKeeping({ kind: 'desktop', capabilities: { evidence: 'device' } }), { local: true, label: 'Stay on the computer', hint: 'Needs desktop app 1.1.21 or later to keep them online', canSwitch: false });
  // Our own runners.
  assert.deepEqual(screenshotKeeping({ kind: 'hosted', capabilities: {} }), { local: false, label: 'Kept online', hint: null, canSwitch: false });
});

