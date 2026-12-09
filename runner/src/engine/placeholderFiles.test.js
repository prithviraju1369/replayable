import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseUploadSpec, placeholderFile, placeholderWarning } from './placeholderFiles.js';

test('parseUploadSpec reads the recorded files and rejects an unusable spec', () => {
  assert.deepEqual(parseUploadSpec('{"files":[{"name":"a.pdf","type":"application/pdf","size":1234}]}'), [{ name: 'a.pdf', type: 'application/pdf', size: 1234 }]);
  assert.throws(() => parseUploadSpec('nope'), /The settings of this upload step cannot be read/);
  assert.throws(() => parseUploadSpec('{"files":[]}'), /This upload step names no file/);
});

test('placeholderFile keeps the recorded name and type and has plausible bytes', () => {
  const bytes = (f) => Buffer.from(placeholderFile(f).base64, 'base64');
  assert.equal(bytes({ name: 'a.pdf', type: 'application/pdf' }).subarray(0, 5).toString(), '%PDF-');
  assert.equal(bytes({ name: 'p.png', type: 'image/png' }).subarray(1, 4).toString(), 'PNG');
  assert.deepEqual([...bytes({ name: 'p.jpg', type: '' }).subarray(0, 2)], [0xff, 0xd8]);
  assert.equal(placeholderFile({ name: 'p.jpg', type: '' }).mimeType, 'image/jpeg');
  assert.equal(bytes({ name: 'd.json', type: 'application/json' }).toString(), '{"placeholder":true}\n');
  const other = placeholderFile({ name: 'x.bin', type: '' });
  assert.equal(other.mimeType, 'application/octet-stream'); assert.equal(other.name, 'x.bin'); assert.ok(other.base64.length > 0);
  assert.match(placeholderWarning([{ name: 'a.pdf' }]), /^A placeholder file was uploaded for "a.pdf"/);
  assert.match(placeholderWarning([{ name: 'a' }, { name: 'b' }]), /^Placeholder files were uploaded for "a", "b"/);
});
