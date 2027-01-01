import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CLI_BROWSER, CLI_COMMAND, CLI_FILE, onlyOnServer, serverOption } from './commandLine.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'));

test('the command, its file and the browser’s version are the repository’s own', () => {
  const cli = read('cli/package.json');
  assert.ok(cli.bin[CLI_COMMAND]);
  assert.equal(CLI_FILE, `${CLI_COMMAND}-${cli.version}.tgz`);
  assert.ok(CLI_BROWSER.includes(`playwright@${read('runner/package.json').dependencies.playwright} `));
});

test('a command names the server it talks to', () => {
  assert.equal(serverOption('https://qa.example.com/'), '--api-url https://qa.example.com');
  assert.equal(onlyOnServer('http://localhost:3000'), true); assert.equal(onlyOnServer('https://qa.example.com'), false);
});
