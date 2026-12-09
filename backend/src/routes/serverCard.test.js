import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverCard } from './oauth.js';

test('the MCP server card names the endpoint, sign-in and every tool', () => {
  const c = serverCard();
  assert.equal(c.name, 'replayable');
  assert.match(c.remotes[0].url, /\/api\/mcp$/);
  assert.equal(c.remotes[0].type, 'streamable-http');
  assert.equal(c.authentication.required, true);
  assert.match(c.authentication.protectedResourceMetadata, /\/\.well-known\/oauth-protected-resource\/api\/mcp$/);
  assert.ok(c.tools.length >= 5);
  for (const t of c.tools) { assert.ok(t.name); assert.ok(t.description); }
  assert.ok(c.tools.some(t => t.name === 'run_test'));
});
