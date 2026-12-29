import { test } from 'node:test';
import assert from 'node:assert/strict';
import { siteUrl } from './siteAddress.ts';

test('a site’s address as people type it', () => {
  const want: Record<string, string | null> = {
    'shop.example.com': 'https://shop.example.com/', 'http://shop.example.com/a': 'http://shop.example.com/a', ' HTTPS://x.com ': 'https://x.com/',
    'localhost:4500': 'http://localhost:4500/', localhost: 'http://localhost/', '127.0.0.1:3000': 'http://127.0.0.1:3000/', '192.168.1.20': 'http://192.168.1.20/', 'shop.local:8080/x': 'http://shop.local:8080/x', 'https://localhost:8443': 'https://localhost:8443/',
    'localhost.example.com': 'https://localhost.example.com/', '100.example.com': 'https://100.example.com/', '': null, hello: null, 'ftp://x.com': null, 'my shop': null,
  };
  for (const [typed, url] of Object.entries(want)) assert.equal(siteUrl(typed), url, typed);
});
