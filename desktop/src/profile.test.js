import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { chooseUserData } from './profile.js';

const appData = '/Users/someone/Library/Application Support';
const installedDir = path.join(appData, 'Replayable');
const legacySettings = path.join(appData, '@replayable', 'desktop', 'settings.json');
const choose = (over) => chooseUserData({ isPackaged: false, installedDir, appData, override: undefined, exists: () => false, ...over });

test('an installed app uses its own folder even when a development profile exists', () => {
  assert.equal(choose({ isPackaged: true, exists: (p) => p === legacySettings }), installedDir);
});

test('a development run keeps a profile from before the rename', () => {
  assert.equal(choose({ exists: (p) => p === legacySettings }), path.join(appData, '@replayable', 'desktop'));
});

test('a development run without an old profile gets its own folder, not the installed one', () => {
  const dir = choose({});
  assert.equal(dir, path.join(appData, 'Replayable Dev'));
  assert.notEqual(dir, installedDir);
});

test('an explicit profile wins for installed and development runs', () => {
  assert.equal(choose({ override: '/tmp/p' }), '/tmp/p');
  assert.equal(choose({ override: '/tmp/p', isPackaged: true, exists: () => true }), '/tmp/p');
});
