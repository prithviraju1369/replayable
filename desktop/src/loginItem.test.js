import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loginItemSupported, loginItemSettings, loginItemQuery, startedAtLogin, AT_LOGIN_ARG } from './loginItem.js';

test('only an installed app on Mac or Windows may start at sign-in', () => {
  assert.equal(loginItemSupported({ platform: 'darwin', isPackaged: true }), true);
  assert.equal(loginItemSupported({ platform: 'win32', isPackaged: true }), true);
  assert.equal(loginItemSupported({ platform: 'linux', isPackaged: true }), false);
  assert.equal(loginItemSupported({ platform: 'darwin', isPackaged: false }), false);
});

test('Windows saves and looks up the entry with the same marker argument', () => {
  assert.deepEqual(loginItemSettings('win32', true), { openAtLogin: true, args: [AT_LOGIN_ARG] });
  assert.deepEqual(loginItemQuery('win32'), { args: [AT_LOGIN_ARG] });
  assert.deepEqual(loginItemSettings('darwin', false), { openAtLogin: false });
  assert.deepEqual(loginItemQuery('darwin'), {});
});

test('a start at sign-in is recognised, an ordinary start is not', () => {
  assert.equal(startedAtLogin({ platform: 'win32', argv: ['Replayable.exe', AT_LOGIN_ARG] }), true);
  assert.equal(startedAtLogin({ platform: 'win32', argv: ['Replayable.exe'] }), false);
  assert.equal(startedAtLogin({ platform: 'darwin', info: { wasOpenedAtLogin: true } }), true);
  assert.equal(startedAtLogin({ platform: 'darwin', info: { wasOpenedAtLogin: false } }), false);
  assert.equal(startedAtLogin({ platform: 'darwin' }), false);
});
