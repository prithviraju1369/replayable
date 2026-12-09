import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preview } from './codeImportService.js';

// No organization and no project: what an upload would do, read from the file alone (no database).
test('a password an API call sends wrong on purpose is shown before the upload, also in a piece no test uses', async () => {
  const call = (newPassword) => ({ call: { method: 'POST', url: 'https://x.test/api/users/change-password', body: { currentPassword: '{{PASSWORD}}', newPassword } }, status: 400, wrongOnPurpose: true });
  const file = { format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [{ name: 'PASSWORD', secret: true }], notConverted: [],
    pieces: [{ id: 'change', title: 'Change it', steps: [call('abc')] }],
    tests: [{ id: 'one', title: 'One', from: [{ file: 'a.spec.ts', test: 'one' }], steps: [call('123')] }] };
  const out = await preview({ file: JSON.stringify(file), orgId: null });
  assert.equal(out.ok, true, JSON.stringify(out.problems));
  assert.deepEqual(out.wrongOnPurpose, [{ at: 'One', text: '123' }, { at: 'steps “Change it”', text: 'abc' }]);
});
