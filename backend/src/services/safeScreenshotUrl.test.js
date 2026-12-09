import test from 'node:test';
import assert from 'node:assert/strict';
import { safeScreenshotUrl } from './runService.js';

test('the address of a step picture: web, inline image, or the platform\'s own for an uploaded one', () => {
  const own = '/api/screenshots/3788002d-15ca-4524-9dc5-e345cfcabaa8/step-001.png';
  assert.equal(safeScreenshotUrl(own), own);
  assert.equal(safeScreenshotUrl('/api/screenshots/3788002d-15ca-4524-9dc5-e345cfcabaa8/step-002.jpg'), '/api/screenshots/3788002d-15ca-4524-9dc5-e345cfcabaa8/step-002.jpg');
  assert.equal(safeScreenshotUrl('http://localhost:4711/r/step-001.png'), 'http://localhost:4711/r/step-001.png');
  assert.equal(safeScreenshotUrl('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  for (const bad of ['javascript:alert(1)', '/api/screenshots/../../etc/passwd', '/api/screenshots/not-a-run/step-001.png', '/api/screenshots/3788002d-15ca-4524-9dc5-e345cfcabaa8/x.svg', '/api/users', '//evil.example/x.png', '', null, 5]) {
    assert.equal(safeScreenshotUrl(bad), null, String(bad));
  }
});
